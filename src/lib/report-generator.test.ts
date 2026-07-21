import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createJob } from "@/lib/job-store";
import { deriveMetrics, generateReadinessReport } from "@/lib/report-generator";
import { sampleRepositoryPath } from "@/lib/sample";
import { JobSchema, type Evidence, type Job, type TimelineEvent } from "@/lib/schemas";

const runEvidence: Evidence[] = [
  { id: "run-documented-start", source: "command", reference: "npm run dev", detail: "Startup blocked: DATABASE_URL is required." },
  { id: "run-env-copy", source: "file", reference: ".env.example → .env", detail: "Copied the repository-provided example." },
  { id: "run-compose-up", source: "command", reference: "docker compose up", detail: "Container healthy." },
  { id: "run-migration", source: "command", reference: "npm run migrate", detail: "Migration complete." },
  { id: "run-port-documented", source: "network", reference: "GET :3000/health", detail: "no successful response: fetch failed" },
  { id: "run-health", source: "network", reference: "GET :3001/health", detail: 'HTTP 200: {"status":"ok","database":"connected"} (run token matched)' },
  { id: "run-optional-credentials", source: "network", reference: "GET /health", detail: "The core health check succeeds while the optional AI feature reports optional-key-missing." },
];

const events: Array<Omit<TimelineEvent, "id" | "sequence">> = [
  { elapsedMs: 500, action: "Prepare isolated sample workspace", status: "passed", output: "copied", evidenceIds: [], kind: "action" },
  { elapsedMs: 1_000, action: "npm ci", status: "passed", output: "installed", exitCode: 0, evidenceIds: ["run-install"], kind: "command" },
  { elapsedMs: 2_000, action: "npm run dev", status: "blocked", output: "missing env", exitCode: 1, classification: "documentation-gap", evidenceIds: ["run-documented-start"], kind: "command" },
  { elapsedMs: 3_000, action: "Copy .env.example to .env", status: "recovered", output: "copied", classification: "documentation-gap", evidenceIds: ["run-env-copy"], kind: "action", intervention: true },
  { elapsedMs: 4_000, action: "docker compose up -d --wait postgres", status: "recovered", output: "healthy", exitCode: 0, classification: "documentation-gap", evidenceIds: ["run-compose-up"], kind: "command", intervention: true, serviceVerified: true },
  { elapsedMs: 5_000, action: "npm run migrate", status: "recovered", output: "migrated", exitCode: 0, classification: "documentation-gap", evidenceIds: ["run-migration"], kind: "command", intervention: true },
  { elapsedMs: 6_000, action: "npm run dev (retry)", status: "passed", output: "listening", evidenceIds: [], kind: "command" },
  { elapsedMs: 8_000, action: "GET /health on detected port 3001", status: "passed", output: "HTTP 200", classification: "documentation-gap", evidenceIds: ["run-health"], kind: "probe", checkPassed: true },
  { elapsedMs: 8_100, action: "Probe documented port 3000", status: "failed", output: "no response", classification: "documentation-gap", evidenceIds: ["run-port-documented"], kind: "probe" },
  { elapsedMs: 8_200, action: "Evaluate optional credentials", status: "info", output: "optional", classification: "expected-prerequisite", evidenceIds: ["run-optional-credentials"], kind: "probe" },
];

async function completedSampleJob(): Promise<Job> {
  const created = await createJob({ kind: "sample" });
  return JobSchema.parse({
    ...created,
    status: "completed",
    evidence: [...created.evidence, ...runEvidence],
    timeline: events.map((event, sequence) => ({ ...event, id: `event-${sequence + 1}`, sequence })),
  });
}

async function sampleReadme() {
  return { path: "README.md", content: await readFile(path.join(sampleRepositoryPath(), "README.md"), "utf8") };
}

describe("readiness report generation", () => {
  it("produces an evidence-backed verified report for the sample", async () => {
    const job = await completedSampleJob();
    const report = await generateReadinessReport({ job, verificationMode: "executed", readme: await sampleReadme(), healthVerified: true });

    expect(report.status).toBe("Documentation gap");
    expect(report.verificationMode).toBe("executed");
    expect(report.generatedBy).toBe("deterministic");
    expect(report.conclusion).toMatch(/verified after \d+ onboarding correction/i);
    expect(report.findings.length).toBeGreaterThanOrEqual(5);
    expect(report.findings.every((finding) => finding.evidence.length > 0)).toBe(true);
    expect(report.readmePatch).toContain("docker compose up -d postgres");
  });

  it("derives metrics from event kinds rather than action names", async () => {
    const job = await completedSampleJob();
    const report = await generateReadinessReport({ job, verificationMode: "executed", readme: await sampleReadme(), healthVerified: true });
    expect(report.metrics).toMatchObject({
      timeToVerifiedStartupMs: 8_000,
      commandsAttempted: 5,
      failedCommands: 1,
      undocumentedInterventions: 3,
      expectedExternalPrerequisites: 1,
      verifiedServices: 1,
      verificationChecksPassed: 1,
    });
    expect(report.metrics.manualDecisions).toBeGreaterThan(0);
  });

  it("still reports when the run stopped on an environment limitation", async () => {
    const job = await completedSampleJob();
    const stopped: Job = JobSchema.parse({
      ...job,
      timeline: [
        job.timeline[0],
        {
          id: "event-2",
          sequence: 1,
          elapsedMs: 900,
          action: "Execution stopped",
          status: "failed",
          output: "Docker is not available on this machine.",
          classification: "environment-incompatible",
          evidenceIds: ["run-failure-2"],
          kind: "action",
        },
      ],
      evidence: [...job.evidence, { id: "run-failure-2", source: "command", reference: "controlled runner", detail: "Cannot connect to the Docker daemon" }],
    });

    const report = await generateReadinessReport({
      job: stopped,
      verificationMode: "executed",
      readme: await sampleReadme(),
      failureCategory: "environment-incompatible",
      healthVerified: false,
    });

    expect(report.status).toBe("Environment incompatible");
    expect(report.conclusion).toMatch(/not a repository defect/i);
    expect(report.metrics.verificationChecksPassed).toBe(0);
    expect(report.findings.some((finding) => finding.id === "finding-execution-stopped")).toBe(true);
    // The documentation review survives even though nothing could be executed.
    expect(report.findings.some((finding) => finding.id === "finding-port")).toBe(true);
  });

  it("never claims verification for an analysis-only review", async () => {
    const created = await createJob({ kind: "sample" });
    const report = await generateReadinessReport({
      job: JobSchema.parse({ ...created, status: "completed" }),
      verificationMode: "analysis-only",
      readme: await sampleReadme(),
      healthVerified: false,
    });

    expect(report.verificationMode).toBe("analysis-only");
    expect(report.status).toBe("Documentation gap");
    expect(report.conclusion).not.toMatch(/verified/i);
    expect(report.qualification).toMatch(/did not execute/i);
    expect(report.metrics.commandsAttempted).toBe(0);
    expect(report.metrics.verificationChecksPassed).toBe(0);
  });

  it("refuses to claim success without a passing check", async () => {
    const job = await completedSampleJob();
    await expect(generateReadinessReport({ job, verificationMode: "executed", healthVerified: false })).rejects.toThrow(/passing configured success check/i);
  });

  it("counts metrics as zero for an empty timeline", async () => {
    const created = await createJob({ kind: "sample" });
    expect(deriveMetrics(created, [])).toMatchObject({ commandsAttempted: 0, verifiedServices: 0, verificationChecksPassed: 0, timeToVerifiedStartupMs: 0 });
  });
});

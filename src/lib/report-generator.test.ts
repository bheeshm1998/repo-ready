import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createJob } from "@/lib/job-store";
import { deriveMetrics, generateReadinessReport, generateReadmePatch } from "@/lib/report-generator";
import { FindingSchema, JobSchema, type Evidence, type TimelineEvent } from "@/lib/schemas";

async function completedSampleJob() {
  const created = await createJob({ kind: "sample" });
  const runEvidence: Evidence[] = [
    { id: "run-missing-database-url", source: "command", reference: "npm run dev", detail: "Startup blocked: DATABASE_URL is required." },
    { id: "run-env-copy", source: "file", reference: ".env.example → .env", detail: "Copied repository example." },
    { id: "run-compose-up", source: "command", reference: "docker compose up", detail: "PostgreSQL healthy." },
    { id: "run-migration", source: "command", reference: "npm run migrate", detail: "Migration complete." },
    { id: "run-port-3000", source: "network", reference: "GET :3000/health", detail: "Connection failed." },
    { id: "run-health-3001", source: "network", reference: "GET :3001/health", detail: "HTTP 200 database connected optional-key-missing." },
    { id: "run-optional-openai-key", source: "network", reference: "GET /health", detail: "Core health passes without the optional key." },
  ];
  const events: Array<Omit<TimelineEvent, "id" | "sequence">> = [
    { elapsedMs: 1_000, action: "npm ci", status: "passed", output: "installed", exitCode: 0, evidenceIds: [] },
    { elapsedMs: 2_000, action: "npm run dev", status: "blocked", output: "missing env", exitCode: 1, classification: "documentation-gap", evidenceIds: ["run-missing-database-url"] },
    { elapsedMs: 3_000, action: "Copy .env.example to .env", status: "recovered", output: "copied", classification: "documentation-gap", evidenceIds: ["run-env-copy"] },
    { elapsedMs: 4_000, action: "docker compose up -d --wait postgres", status: "recovered", output: "healthy", exitCode: 0, classification: "documentation-gap", evidenceIds: ["run-compose-up"] },
    { elapsedMs: 5_000, action: "npm run migrate", status: "recovered", output: "migrated", exitCode: 0, classification: "documentation-gap", evidenceIds: ["run-migration"] },
    { elapsedMs: 6_000, action: "npm run dev (retry)", status: "passed", output: "listening", evidenceIds: [] },
    { elapsedMs: 7_000, action: "Probe documented port 3000", status: "failed", output: "failed", classification: "documentation-gap", evidenceIds: ["run-port-3000"] },
    { elapsedMs: 8_000, action: "GET /health on inferred port 3001", status: "passed", output: "HTTP 200", classification: "documentation-gap", evidenceIds: ["run-health-3001"] },
    { elapsedMs: 8_100, action: "Evaluate optional OPENAI_API_KEY", status: "info", output: "optional", classification: "expected-prerequisite", evidenceIds: ["run-optional-openai-key"] },
  ];
  return JobSchema.parse({
    ...created,
    status: "completed",
    evidence: [...created.evidence, ...runEvidence],
    timeline: events.map((event, sequence) => ({ ...event, id: `event-${sequence + 1}`, sequence })),
  });
}

describe("readiness report generation", () => {
  it("generates the canonical evidence-backed conclusions", async () => {
    const report = await generateReadinessReport(await completedSampleJob());
    expect(report.status).toBe("Documentation gap");
    expect(report.conclusion).toBe("Core application verified after onboarding corrections.");
    expect(report.findings).toHaveLength(6);
    expect(report.findings.every((finding) => finding.evidence.length > 0)).toBe(true);
    expect(report.findings.find((finding) => finding.id === "finding-optional-ai-key")).toMatchObject({ category: "expected-prerequisite", severity: "info" });
  });

  it("derives metrics from observed timeline events", async () => {
    const metrics = deriveMetrics(await completedSampleJob());
    expect(metrics).toEqual({
      timeToVerifiedStartupMs: 8_000,
      commandsAttempted: 5,
      failedCommands: 1,
      undocumentedInterventions: 4,
      expectedExternalPrerequisites: 1,
      manualDecisions: 0,
      verifiedServices: 2,
      verificationChecksPassed: 1,
    });
  });

  it("generates a patch with every evidence-backed correction", () => {
    const patch = generateReadmePatch();
    for (const expected of ["Node.js 20", "cp .env.example .env", "docker compose up -d postgres", "npm run migrate", "localhost:3001", "curl http://localhost:3001/health", "credential is optional"]) {
      expect(patch).toContain(expected);
    }
    const check = spawnSync("git", ["apply", "--check", "--directory=fixtures/sample-repository", "-"], {
      cwd: process.cwd(),
      encoding: "utf8",
      input: patch,
      shell: false,
    });
    expect(check.status, check.stderr).toBe(0);
  });

  it("rejects findings without evidence", () => {
    expect(() => FindingSchema.parse({
      id: "unsupported-claim",
      title: "Unsupported claim",
      category: "setup-defect",
      severity: "blocking",
      observedFailure: "Something failed.",
      rootCause: "Unknown.",
      evidence: [],
      immediateAction: "Guess.",
      verificationStep: "Retry.",
    })).toThrow();
  });
});

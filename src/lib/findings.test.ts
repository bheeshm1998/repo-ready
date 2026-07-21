import { describe, expect, it } from "vitest";
import { analyzeRepository } from "@/lib/analyzer";
import { deriveFindings } from "@/lib/findings";
import { sampleRepositoryPath } from "@/lib/sample";
import { FindingSchema, type Evidence, type RepositoryAnalysis, type TimelineEvent } from "@/lib/schemas";

async function sampleContext(overrides: { timeline?: TimelineEvent[]; extraEvidence?: Evidence[]; executed?: boolean; stopped?: boolean } = {}) {
  const analysis: RepositoryAnalysis = await analyzeRepository(sampleRepositoryPath(), { executionSupport: "executed" });
  return {
    analysis,
    timeline: overrides.timeline ?? [],
    evidence: [...analysis.evidence, ...(overrides.extraEvidence ?? [])],
    executed: overrides.executed ?? false,
    stopped: overrides.stopped ?? false,
  };
}

const runEvidence: Evidence[] = [
  { id: "run-documented-start", source: "command", reference: "npm run dev", detail: "Startup blocked: DATABASE_URL is required." },
  { id: "run-compose-up", source: "command", reference: "docker compose up", detail: "Container rr_x-postgres-1 Healthy" },
  { id: "run-migration", source: "command", reference: "npm run migrate", detail: "Migration complete: onboarding_checks is ready." },
  { id: "run-port-documented", source: "network", reference: "GET :3000/health", detail: "no successful response: fetch failed" },
  { id: "run-health", source: "network", reference: "GET :3001/health", detail: 'HTTP 200: {"status":"ok"} (run token matched...)' },
  { id: "run-optional-credentials", source: "network", reference: "GET /health", detail: "The core health check succeeds while the optional AI feature reports optional-key-missing." },
];

describe("derived findings", () => {
  it("produces the canonical sample findings from repository signals", async () => {
    const findings = deriveFindings(await sampleContext({ extraEvidence: runEvidence, executed: true }));
    const ids = findings.map((finding) => finding.id);
    expect(ids).toContain("finding-node-version");
    expect(ids).toContain("finding-environment-setup");
    expect(ids).toContain("finding-services");
    expect(ids).toContain("finding-migration");
    expect(ids).toContain("finding-port");
    expect(ids).toContain("finding-optional-credentials");
    expect(findings.every((finding) => FindingSchema.safeParse(finding).success)).toBe(true);
  });

  it("orders blocking findings before warnings and information", async () => {
    const findings = deriveFindings(await sampleContext({ extraEvidence: runEvidence, executed: true }));
    const severities = findings.map((finding) => finding.severity);
    const rank = { blocking: 0, warning: 1, info: 2 } as const;
    expect(severities.map((severity) => rank[severity])).toEqual([...severities.map((severity) => rank[severity])].sort((a, b) => a - b));
  });

  it("classifies the optional credential as an expected prerequisite, never a defect", async () => {
    const findings = deriveFindings(await sampleContext({ extraEvidence: runEvidence, executed: true }));
    const optional = findings.find((finding) => finding.id === "finding-optional-credentials");
    expect(optional).toMatchObject({ category: "expected-prerequisite", severity: "info" });
    expect(optional?.title).toContain("OPENAI_API_KEY");
  });

  it("quotes real command output when the run observed a failure", async () => {
    const findings = deriveFindings(await sampleContext({ extraEvidence: runEvidence, executed: true }));
    expect(findings.find((finding) => finding.id === "finding-environment-setup")?.observedFailure).toContain("DATABASE_URL is required");
  });

  it("falls back to file evidence when nothing was executed", async () => {
    const findings = deriveFindings(await sampleContext({ executed: false }));
    const environment = findings.find((finding) => finding.id === "finding-environment-setup");
    expect(environment?.observedFailure).toContain("DATABASE_URL");
    expect(environment?.evidence.some((item) => item.id === "run-documented-start")).toBe(false);
    expect(environment?.evidence.length).toBeGreaterThan(0);
  });

  it("never emits a finding without at least one resolvable evidence record", async () => {
    const context = await sampleContext({ executed: true });
    const findings = deriveFindings({ ...context, evidence: [] });
    expect(findings).toEqual([]);
  });

  it("explains a stopped run as an environment limitation rather than a repository defect", async () => {
    const failureEvidence: Evidence = { id: "run-failure-2", source: "command", reference: "controlled runner", detail: "Cannot connect to the Docker daemon" };
    const timeline: TimelineEvent[] = [
      {
        id: "event-1",
        sequence: 0,
        elapsedMs: 10,
        action: "Execution stopped",
        status: "failed",
        output: "Docker is not available on this machine.",
        classification: "environment-incompatible",
        evidenceIds: ["run-failure-2"],
        kind: "action",
      },
    ];
    const findings = deriveFindings(await sampleContext({ timeline, extraEvidence: [failureEvidence], executed: true, stopped: true }));
    const stopped = findings.find((finding) => finding.id === "finding-execution-stopped");
    expect(stopped).toMatchObject({ category: "environment-incompatible", severity: "blocking" });
    expect(stopped?.rootCause).toMatch(/not evidence of a repository defect/i);
  });

  it("does not treat an expected failed probe in a successful run as a stop", async () => {
    const timeline: TimelineEvent[] = [
      {
        id: "event-1",
        sequence: 0,
        elapsedMs: 10,
        action: "Probe documented port 3000",
        status: "failed",
        output: "no successful response: fetch failed",
        classification: "documentation-gap",
        evidenceIds: ["run-port-documented"],
        kind: "probe",
      },
    ];
    const findings = deriveFindings(await sampleContext({ timeline, extraEvidence: runEvidence, executed: true, stopped: false }));
    expect(findings.some((finding) => finding.id === "finding-execution-stopped")).toBe(false);
  });
});

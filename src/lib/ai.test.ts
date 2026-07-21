import { describe, expect, it, vi } from "vitest";
import { applyEnhancement, enhanceReportWithGpt, isGroundedNarrative, reconcilePlan, selectRecoveryPlan } from "@/lib/ai";
import { ReadinessReportSchema, RepositorySignalsSchema, type ReadinessReport } from "@/lib/schemas";

const credentials = { apiKey: "test-key" };

function reportWith(overrides: Partial<ReadinessReport> = {}): ReadinessReport {
  return ReadinessReportSchema.parse({
    status: "Documentation gap",
    conclusion: "Deterministic conclusion.",
    qualification: "Deterministic qualification.",
    findings: [
      {
        id: "finding-one",
        title: "Original title",
        category: "documentation-gap",
        severity: "warning",
        observedFailure: "OPENAI_API_KEY=sk-secret1234567890123456 was not actually logged.",
        rootCause: "README omission.",
        evidence: [{ id: "evidence-one", source: "command", reference: "npm run dev", detail: "postgresql://user:password@localhost/db" }],
        immediateAction: "Copy the example.",
        verificationStep: "Retry.",
        permanentFix: "Update README.",
      },
    ],
    metrics: { timeToVerifiedStartupMs: 1, commandsAttempted: 1, failedCommands: 1, undocumentedInterventions: 1, expectedExternalPrerequisites: 0, manualDecisions: 1, verifiedServices: 1, verificationChecksPassed: 1 },
    readmePatch: "diff --git a/README.md b/README.md",
    verificationMode: "executed",
    ...overrides,
  });
}

const validEnhancement = {
  conclusion: "Clearer conclusion.",
  qualification: "Clearer qualification.",
  findingWording: [
    { findingId: "finding-one", title: "Clear title", rootCause: "The README omits the step.", immediateAction: "Copy the example file.", verificationStep: "Start it again.", permanentFix: "Document the step." },
  ],
};

function respondWith(payload: unknown) {
  return vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    void init;
    return new Response(JSON.stringify({ output: [{ content: [{ type: "output_text", text: JSON.stringify(payload) }] }] }), { status: 200 });
  });
}

describe("GPT-5.6 report refinement", () => {
  it("keeps the deterministic report when no credential is configured", async () => {
    const fetchImpl = vi.fn();
    const report = reportWith();
    expect(await enhanceReportWithGpt(report, { fetchImpl })).toEqual(report);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back on invalid AI JSON", async () => {
    const report = reportWith();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ output_text: "not json" }), { status: 200 }));
    expect(await enhanceReportWithGpt(report, { credentials, fetchImpl })).toEqual(report);
  });

  it("falls back on an API error", async () => {
    const report = reportWith();
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    expect(await enhanceReportWithGpt(report, { credentials, fetchImpl })).toEqual(report);
  });

  it("falls back when the API times out", async () => {
    const report = reportWith();
    const fetchImpl = vi.fn((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")));
      }),
    );
    expect(await enhanceReportWithGpt(report, { credentials, fetchImpl, timeoutMs: 5 })).toEqual(report);
  });

  it("sends a strict GPT-5.6 request that contains no secret values", async () => {
    let requestBody = "";
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      requestBody = String(init?.body);
      return new Response(JSON.stringify({ output: [{ content: [{ type: "output_text", text: JSON.stringify(validEnhancement) }] }] }), { status: 200 });
    });
    const enhanced = await enhanceReportWithGpt(reportWith(), { credentials, fetchImpl });
    const parsed = JSON.parse(requestBody) as { model: string; store: boolean; reasoning: { effort: string }; text: { format: { strict: boolean; type: string } } };

    expect(parsed).toMatchObject({ model: "gpt-5.6", store: false, reasoning: { effort: "low" }, text: { format: { strict: true, type: "json_schema" } } });
    expect(requestBody).not.toContain("sk-secret1234567890123456");
    expect(requestBody).not.toContain(":password@");
    expect(enhanced.conclusion).toBe("Clearer conclusion.");
    expect(enhanced.generatedBy).toBe("gpt-5.6");
    expect(enhanced.baseline).toEqual({ conclusion: "Deterministic conclusion.", qualification: "Deterministic qualification." });
  });

  it("preserves evidence, metrics, categories, severity, and the patch", async () => {
    const report = reportWith();
    const enhanced = await enhanceReportWithGpt(report, { credentials, fetchImpl: respondWith(validEnhancement) });
    expect(enhanced.findings[0].evidence).toEqual(report.findings[0].evidence);
    expect(enhanced.findings[0].category).toBe(report.findings[0].category);
    expect(enhanced.findings[0].severity).toBe(report.findings[0].severity);
    expect(enhanced.metrics).toEqual(report.metrics);
    expect(enhanced.readmePatch).toBe(report.readmePatch);
    expect(enhanced.status).toBe(report.status);
  });

  it("rejects wording that references an unknown finding", async () => {
    const report = reportWith();
    const enhanced = await enhanceReportWithGpt(report, {
      credentials,
      fetchImpl: respondWith({ ...validEnhancement, findingWording: [{ ...validEnhancement.findingWording[0], findingId: "finding-invented" }] }),
    });
    expect(enhanced).toEqual(report);
  });

  it("rejects a conclusion that contradicts the deterministic verdict", async () => {
    const report = reportWith();
    const enhanced = await enhanceReportWithGpt(report, {
      credentials,
      fetchImpl: respondWith({ ...validEnhancement, conclusion: "This repository is fully ready with no issues." }),
    });
    expect(enhanced).toEqual(report);
    expect(enhanced.generatedBy).toBe("deterministic");
  });

  it("rejects a verification claim for an analysis-only review", () => {
    const report = reportWith({ verificationMode: "analysis-only" });
    expect(isGroundedNarrative(report, "The application was verified on port 3001.", "All good.")).toBe(false);
    expect(isGroundedNarrative(report, "Static review found three documentation gaps.", "Nothing was executed.")).toBe(true);
  });

  it("keeps the deterministic wording when grounding fails, via applyEnhancement directly", () => {
    const report = reportWith();
    expect(applyEnhancement(report, { ...validEnhancement, qualification: "Nothing to fix." })).toEqual(report);
  });
});

describe("GPT-5.6 bounded recovery planning", () => {
  const signals = RepositorySignalsSchema.parse({
    hasEnvExample: true,
    requiredEnvVariables: ["DATABASE_URL"],
    services: [{ name: "postgres", image: "postgres:16-alpine" }],
    migrationCommand: "npm run migrate",
    documentedPort: 3000,
    detectedPort: 3001,
  });

  it("re-inserts any evidence-required action the model omitted", () => {
    const { actions, enforced } = reconcilePlan(["install-dependencies", "restart-application"], signals);
    expect(enforced).toContain("run-migration");
    expect(enforced).toContain("start-declared-services");
    expect(actions).toContain("verify-health-endpoint");
  });

  it("discards anything outside the allowlist and normalises dependency order", () => {
    const { actions } = reconcilePlan(["verify-health-endpoint", "install-dependencies"] as never, signals);
    expect(actions.indexOf("install-dependencies")).toBeLessThan(actions.indexOf("verify-health-endpoint"));
    expect(actions.every((action) => typeof action === "string")).toBe(true);
  });

  it("uses the deterministic plan when no credential is configured", async () => {
    const plan = await selectRecoveryPlan(signals, { credentials: null });
    expect(plan.source).toBe("deterministic");
    expect(plan.actions).toContain("run-migration");
  });

  it("uses the deterministic plan when the model is unavailable", async () => {
    const plan = await selectRecoveryPlan(signals, { credentials, fetchImpl: vi.fn(async () => new Response("boom", { status: 503 })) });
    expect(plan.source).toBe("deterministic");
    expect(plan.actions).toContain("verify-health-endpoint");
  });

  it("accepts a valid model plan and records its rationale", async () => {
    const plan = await selectRecoveryPlan(signals, {
      credentials,
      fetchImpl: respondWith({
        actions: ["install-dependencies", "attempt-documented-start", "create-env-file", "start-declared-services", "run-migration", "restart-application", "probe-documented-port", "verify-health-endpoint"],
        rationale: "The repository declares a database service and a migration script.",
      }),
    });
    expect(plan.source).toBe("gpt-5.6");
    expect(plan.rationale).toContain("migration script");
    expect(plan.enforced).toEqual([]);
  });
});

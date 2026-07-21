import { describe, expect, it, vi } from "vitest";
import { enhanceReportWithGpt } from "@/lib/ai-enhancement";
import { ReadinessReportSchema } from "@/lib/schemas";

const report = ReadinessReportSchema.parse({
  status: "Documentation gap",
  conclusion: "Deterministic conclusion.",
  qualification: "Deterministic qualification.",
  findings: [{
    id: "finding-one",
    title: "Original title",
    category: "documentation-gap",
    severity: "warning",
    observedFailure: "OPENAI_API_KEY=sk-secret123456789 was not actually logged.",
    rootCause: "README omission.",
    evidence: [{ id: "evidence-one", source: "command", reference: "npm run dev", detail: "postgresql://user:password@localhost/db" }],
    immediateAction: "Copy the example.",
    verificationStep: "Retry.",
    permanentFix: "Update README.",
  }],
  metrics: { timeToVerifiedStartupMs: 1, commandsAttempted: 1, failedCommands: 1, undocumentedInterventions: 1, expectedExternalPrerequisites: 0, manualDecisions: 0, verifiedServices: 1, verificationChecksPassed: 1 },
  readmePatch: "diff --git a/README.md b/README.md",
});

describe("optional GPT-5.6 enhancement", () => {
  it("uses the deterministic report when no key is configured", async () => {
    const fetchImpl = vi.fn();
    expect(await enhanceReportWithGpt(report, { fetchImpl })).toEqual(report);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back on invalid AI JSON", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ output_text: "not json" }), { status: 200 }));
    expect(await enhanceReportWithGpt(report, { apiKey: "test-key", fetchImpl })).toEqual(report);
  });

  it("falls back when the API times out", async () => {
    const fetchImpl = vi.fn((_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")));
    }));
    expect(await enhanceReportWithGpt(report, { apiKey: "test-key", fetchImpl, timeoutMs: 5 })).toEqual(report);
  });

  it("sends a structured GPT-5.6 request without secret values", async () => {
    let requestBody = "";
    const enhancement = {
      conclusion: "Clearer conclusion.",
      qualification: "Clearer qualification.",
      findingWording: [{ findingId: "finding-one", title: "Clear title", rootCause: "The README omits the step.", immediateAction: "Copy the example file.", permanentFix: "Document the step." }],
    };
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      requestBody = String(init?.body);
      return new Response(JSON.stringify({ output: [{ content: [{ type: "output_text", text: JSON.stringify(enhancement) }] }] }), { status: 200 });
    });
    const enhanced = await enhanceReportWithGpt(report, { apiKey: "test-key", fetchImpl });
    const parsedBody = JSON.parse(requestBody) as { model: string; reasoning: { effort: string }; text: { format: { strict: boolean } } };
    expect(parsedBody).toMatchObject({ model: "gpt-5.6", reasoning: { effort: "low" }, text: { format: { strict: true } } });
    expect(requestBody).not.toContain("sk-secret123456789");
    expect(requestBody).not.toContain(":password@");
    expect(enhanced.conclusion).toBe("Clearer conclusion.");
    expect(enhanced.findings[0].evidence).toEqual(report.findings[0].evidence);
    expect(enhanced.metrics).toEqual(report.metrics);
  });
});

import { z } from "zod";
import { redactCommandOutput } from "@/lib/command-runner";
import { ReadinessReportSchema, type ReadinessReport } from "@/lib/schemas";

const AI_TIMEOUT_MS = 6_000;

export const AiEnhancementSchema = z
  .object({
    conclusion: z.string().min(1).max(240),
    qualification: z.string().min(1).max(240),
    findingWording: z
      .array(
        z
          .object({
            findingId: z.string().min(1),
            title: z.string().min(1).max(140),
            rootCause: z.string().min(1).max(400),
            immediateAction: z.string().min(1).max(400),
            permanentFix: z.string().max(400).nullable(),
          })
          .strict(),
      )
      .max(12),
  })
  .strict();

const enhancementJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["conclusion", "qualification", "findingWording"],
  properties: {
    conclusion: { type: "string", minLength: 1, maxLength: 240 },
    qualification: { type: "string", minLength: 1, maxLength: 240 },
    findingWording: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["findingId", "title", "rootCause", "immediateAction", "permanentFix"],
        properties: {
          findingId: { type: "string", minLength: 1 },
          title: { type: "string", minLength: 1, maxLength: 140 },
          rootCause: { type: "string", minLength: 1, maxLength: 400 },
          immediateAction: { type: "string", minLength: 1, maxLength: 400 },
          permanentFix: { anyOf: [{ type: "string", maxLength: 400 }, { type: "null" }] },
        },
      },
    },
  },
} as const;

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function safeReportInput(report: ReadinessReport) {
  return {
    status: report.status,
    conclusion: report.conclusion,
    qualification: report.qualification,
    findings: report.findings.map((finding) => ({
      id: finding.id,
      category: finding.category,
      severity: finding.severity,
      title: finding.title,
      observedFailure: redactCommandOutput(finding.observedFailure),
      rootCause: redactCommandOutput(finding.rootCause),
      immediateAction: redactCommandOutput(finding.immediateAction),
      evidence: finding.evidence.map((item) => ({ id: item.id, source: item.source, reference: item.reference, detail: redactCommandOutput(item.detail) })),
    })),
  };
}

function extractOutputText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  if ("output_text" in payload && typeof payload.output_text === "string") return payload.output_text;
  if (!("output" in payload) || !Array.isArray(payload.output)) return null;
  for (const item of payload.output) {
    if (!item || typeof item !== "object" || !("content" in item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (content && typeof content === "object" && "type" in content && content.type === "output_text" && "text" in content && typeof content.text === "string") return content.text;
    }
  }
  return null;
}

function applyEnhancement(report: ReadinessReport, enhancement: z.infer<typeof AiEnhancementSchema>): ReadinessReport {
  const knownIds = new Set(report.findings.map((finding) => finding.id));
  const proposedIds = enhancement.findingWording.map((item) => item.findingId);
  if (new Set(proposedIds).size !== proposedIds.length || proposedIds.some((id) => !knownIds.has(id))) return report;
  const wording = new Map(enhancement.findingWording.map((item) => [item.findingId, item]));

  return ReadinessReportSchema.parse({
    ...report,
    conclusion: enhancement.conclusion,
    qualification: enhancement.qualification,
    findings: report.findings.map((finding) => {
      const update = wording.get(finding.id);
      if (!update) return finding;
      return {
        ...finding,
        title: update.title,
        rootCause: update.rootCause,
        immediateAction: update.immediateAction,
        permanentFix: update.permanentFix ?? finding.permanentFix,
      };
    }),
  });
}

export async function enhanceReportWithGpt(
  report: ReadinessReport,
  options: { apiKey?: string; fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<ReadinessReport> {
  const apiKey = options.apiKey;
  if (!apiKey) return report;
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? AI_TIMEOUT_MS),
      body: JSON.stringify({
        model: "gpt-5.6",
        store: false,
        reasoning: { effort: "low" },
        text: {
          verbosity: "low",
          format: {
            type: "json_schema",
            name: "repoready_report_enhancement",
            strict: true,
            schema: enhancementJsonSchema,
          },
        },
        input: [
          {
            role: "developer",
            content: "Improve clarity only. Preserve every category, severity, finding ID, evidence record, status, metric, and remediation meaning. Do not add facts. Reference only finding IDs supplied in the input.",
          },
          { role: "user", content: JSON.stringify(safeReportInput(report)) },
        ],
      }),
    });
    if (!response.ok) return report;
    const output = extractOutputText(await response.json());
    if (!output) return report;
    return applyEnhancement(report, AiEnhancementSchema.parse(JSON.parse(output)));
  } catch {
    return report;
  }
}

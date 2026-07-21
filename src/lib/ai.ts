import { z } from "zod";
import { redactCommandOutput } from "@/lib/command-runner";
import { ReadinessReportSchema, type ReadinessReport, type RepositorySignals } from "@/lib/schemas";

const RESPONSES_ENDPOINT = "https://api.openai.com/v1/responses";
const MODEL = "gpt-5.6";
const ENHANCEMENT_TIMEOUT_MS = 30_000;
const PLAN_TIMEOUT_MS = 9_000;

export type GptCredentials = { apiKey: string };
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * GPT is opt-out rather than opt-in once a credential exists, but an explicit `false` always wins so
 * the deterministic demo path can be forced.
 */
export function gptCredentials(): GptCredentials | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  if (process.env.REPOREADY_ENABLE_AI?.trim().toLowerCase() === "false") return null;
  return { apiKey };
}

export const RECOVERY_ACTIONS = [
  "install-dependencies",
  "attempt-documented-start",
  "create-env-file",
  "start-declared-services",
  "run-migration",
  "restart-application",
  "probe-documented-port",
  "verify-health-endpoint",
] as const;

export type RecoveryAction = (typeof RECOVERY_ACTIONS)[number];

const PlanSchema = z
  .object({
    actions: z.array(z.enum(RECOVERY_ACTIONS)).min(1).max(RECOVERY_ACTIONS.length),
    rationale: z.string().min(1).max(400),
  })
  .strict();

const EnhancementSchema = z
  .object({
    conclusion: z.string().min(1).max(240),
    qualification: z.string().min(1).max(280),
    findingWording: z
      .array(
        z
          .object({
            findingId: z.string().min(1),
            title: z.string().min(1).max(140),
            rootCause: z.string().min(1).max(400),
            immediateAction: z.string().min(1).max(400),
            verificationStep: z.string().min(1).max(300),
            permanentFix: z.string().max(400).nullable(),
          })
          .strict(),
      )
      .max(16),
  })
  .strict();

const planJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["actions", "rationale"],
  properties: {
    actions: { type: "array", minItems: 1, maxItems: RECOVERY_ACTIONS.length, items: { type: "string", enum: [...RECOVERY_ACTIONS] } },
    rationale: { type: "string", minLength: 1, maxLength: 400 },
  },
} as const;

const enhancementJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["conclusion", "qualification", "findingWording"],
  properties: {
    conclusion: { type: "string", minLength: 1, maxLength: 240 },
    qualification: { type: "string", minLength: 1, maxLength: 280 },
    findingWording: {
      type: "array",
      maxItems: 16,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["findingId", "title", "rootCause", "immediateAction", "verificationStep", "permanentFix"],
        properties: {
          findingId: { type: "string", minLength: 1 },
          title: { type: "string", minLength: 1, maxLength: 140 },
          rootCause: { type: "string", minLength: 1, maxLength: 400 },
          immediateAction: { type: "string", minLength: 1, maxLength: 400 },
          verificationStep: { type: "string", minLength: 1, maxLength: 300 },
          permanentFix: { anyOf: [{ type: "string", maxLength: 400 }, { type: "null" }] },
        },
      },
    },
  },
} as const;

function extractOutputText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  if ("output_text" in payload && typeof payload.output_text === "string") return payload.output_text;
  if (!("output" in payload) || !Array.isArray(payload.output)) return null;
  for (const item of payload.output) {
    if (!item || typeof item !== "object" || !("content" in item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (content && typeof content === "object" && "type" in content && content.type === "output_text" && "text" in content && typeof content.text === "string") {
        return content.text;
      }
    }
  }
  return null;
}

async function callResponses(
  options: {
    credentials: GptCredentials;
    fetchImpl?: FetchLike;
    timeoutMs: number;
    schemaName: string;
    schema: unknown;
    developer: string;
    user: unknown;
  },
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(RESPONSES_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${options.credentials.apiKey}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(options.timeoutMs),
    body: JSON.stringify({
      model: MODEL,
      store: false,
      reasoning: { effort: "low" },
      text: {
        verbosity: "low",
        format: { type: "json_schema", name: options.schemaName, strict: true, schema: options.schema },
      },
      input: [
        { role: "developer", content: options.developer },
        { role: "user", content: JSON.stringify(options.user) },
      ],
    }),
  });
  if (!response.ok) throw new Error(`OpenAI responded with HTTP ${response.status}.`);
  const text = extractOutputText(await response.json());
  if (!text) throw new Error("OpenAI returned no structured output.");
  return JSON.parse(text);
}

export type GptAvailability = { ok: true } | { ok: false; status?: number; message: string };

/**
 * Reports whether GPT-5.6 is reachable right now, so an unusable integration can be told apart
 * from a temporarily rate-limited one. Never called on the demo path.
 */
export async function checkGptAvailability(
  credentials: GptCredentials,
  options: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<GptAvailability> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(RESPONSES_ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${credentials.apiKey}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      body: JSON.stringify({
        model: MODEL,
        store: false,
        reasoning: { effort: "low" },
        text: { verbosity: "low" },
        input: [{ role: "user", content: "Reply with the single word: ready" }],
      }),
    });
    if (response.ok) return { ok: true };
    // The status alone cannot distinguish a burst rate limit from an exhausted quota.
    let detail = "";
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } };
      detail = [body.error?.code, body.error?.message].filter(Boolean).join(": ");
    } catch {
      detail = "";
    }
    return { ok: false, status: response.status, message: `OpenAI responded with HTTP ${response.status}${detail ? ` — ${detail}` : "."}` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "OpenAI request failed." };
  }
}

/* ------------------------------------------------------------------ *
 * 1. Bounded planning: the model selects actions, never shell strings.
 * ------------------------------------------------------------------ */

export type RecoveryPlan = {
  actions: RecoveryAction[];
  source: "gpt-5.6" | "deterministic";
  rationale: string;
  /** Actions RepoReady re-inserted because repository evidence proves they are needed. */
  enforced: RecoveryAction[];
};

const CANONICAL_ORDER: RecoveryAction[] = [...RECOVERY_ACTIONS];

export function requiredActionsFor(signals: RepositorySignals): RecoveryAction[] {
  const required: RecoveryAction[] = ["install-dependencies", "attempt-documented-start", "restart-application", "verify-health-endpoint"];
  if (signals.hasEnvExample && signals.requiredEnvVariables.length > 0) required.push("create-env-file");
  if (signals.services.length > 0) required.push("start-declared-services");
  if (signals.migrationCommand) required.push("run-migration");
  if (signals.documentedPort !== null && signals.detectedPort !== null && signals.documentedPort !== signals.detectedPort) {
    required.push("probe-documented-port");
  }
  return required;
}

/**
 * Reconciles a proposed plan with repository evidence. The model can order and select, but it can
 * never drop an action the repository proves is necessary, and it can never invent a new one.
 */
export function reconcilePlan(proposed: RecoveryAction[], signals: RepositorySignals): { actions: RecoveryAction[]; enforced: RecoveryAction[] } {
  const required = requiredActionsFor(signals);
  const selected = new Set(proposed.filter((action) => RECOVERY_ACTIONS.includes(action)));
  const enforced = required.filter((action) => !selected.has(action));
  for (const action of required) selected.add(action);
  return { actions: CANONICAL_ORDER.filter((action) => selected.has(action)), enforced };
}

export async function selectRecoveryPlan(
  signals: RepositorySignals,
  options: { credentials?: GptCredentials | null; fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<RecoveryPlan> {
  const deterministic = reconcilePlan(requiredActionsFor(signals), signals);
  if (!options.credentials) {
    return {
      actions: deterministic.actions,
      source: "deterministic",
      rationale: "No OpenAI credential is configured, so RepoReady used the evidence-derived recovery plan.",
      enforced: [],
    };
  }

  try {
    const payload = await callResponses({
      credentials: options.credentials,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs ?? PLAN_TIMEOUT_MS,
      schemaName: "repoready_recovery_plan",
      schema: planJsonSchema,
      developer:
        "You are planning a bounded onboarding verification. Choose only actions from the supplied enumeration and order them so dependencies come first. Never invent commands or shell strings. Include an action only when the repository evidence justifies it. Explain the selection in one sentence.",
      user: {
        availableActions: RECOVERY_ACTIONS,
        repository: {
          packageManager: signals.packageManager,
          declaredRuntime: signals.declaredRuntime,
          hasEnvExample: signals.hasEnvExample,
          requiredEnvVariables: signals.requiredEnvVariables,
          optionalEnvVariables: signals.optionalEnvVariables,
          services: signals.services,
          migrationCommand: signals.migrationCommand,
          documentedPort: signals.documentedPort,
          detectedPort: signals.detectedPort,
          healthPath: signals.healthPath,
        },
      },
    });
    const plan = PlanSchema.parse(payload);
    const reconciled = reconcilePlan(plan.actions, signals);
    return { actions: reconciled.actions, source: "gpt-5.6", rationale: plan.rationale, enforced: reconciled.enforced };
  } catch {
    return {
      actions: deterministic.actions,
      source: "deterministic",
      rationale: "GPT-5.6 planning was unavailable, so RepoReady used the evidence-derived recovery plan.",
      enforced: [],
    };
  }
}

/* ------------------------------------------------------------------ *
 * 2. Diagnosis wording, constrained by the deterministic report.
 * ------------------------------------------------------------------ */

/** Evidence details can hold kilobytes of command output; the model only needs the gist. */
const EVIDENCE_DETAIL_LIMIT = 600;

function safeReportInput(report: ReadinessReport) {
  return {
    status: report.status,
    verificationMode: report.verificationMode,
    conclusion: report.conclusion,
    qualification: report.qualification,
    metrics: report.metrics,
    findings: report.findings.map((finding) => ({
      id: finding.id,
      category: finding.category,
      severity: finding.severity,
      title: finding.title,
      observedFailure: redactCommandOutput(finding.observedFailure).slice(0, EVIDENCE_DETAIL_LIMIT),
      rootCause: redactCommandOutput(finding.rootCause).slice(0, EVIDENCE_DETAIL_LIMIT),
      immediateAction: redactCommandOutput(finding.immediateAction).slice(0, EVIDENCE_DETAIL_LIMIT),
      evidence: finding.evidence.map((item) => ({
        id: item.id,
        source: item.source,
        reference: item.reference,
        detail: redactCommandOutput(item.detail).slice(0, EVIDENCE_DETAIL_LIMIT),
      })),
    })),
  };
}

const OVERCLAIM_PATTERNS = [
  /\b(?:fully|completely|entirely)\s+ready\b/i,
  /\bno\s+(?:issues|problems|gaps|blockers)\b/i,
  /\bnothing\s+to\s+fix\b/i,
  /\bworks?\s+out\s+of\s+the\s+box\b/i,
  /\bproduction[-\s]ready\b/i,
];

const VERIFICATION_CLAIM_PATTERNS = [/\bverified\b/i, /\bhealth\s+check\s+passed\b/i, /\bconfirmed\s+working\b/i, /\bsuccessfully\s+started\b/i];

/**
 * The headline sentences are the part a human actually reads, so they are checked against the
 * deterministic verdict before they are allowed to replace it.
 */
export function isGroundedNarrative(report: ReadinessReport, conclusion: string, qualification: string): boolean {
  const text = `${conclusion} ${qualification}`;
  const claimsSuccess = report.status === "Ready" || report.status === "Ready with prerequisites";
  if (!claimsSuccess && OVERCLAIM_PATTERNS.some((pattern) => pattern.test(text))) return false;
  if (report.verificationMode === "analysis-only" && VERIFICATION_CLAIM_PATTERNS.some((pattern) => pattern.test(text))) return false;
  if (report.metrics.verificationChecksPassed === 0 && /\bhealth\s+(?:check|endpoint)\s+(?:passed|succeeded)\b/i.test(text)) return false;
  return true;
}

export function applyEnhancement(report: ReadinessReport, enhancement: z.infer<typeof EnhancementSchema>): ReadinessReport {
  const knownIds = new Set(report.findings.map((finding) => finding.id));
  const proposedIds = enhancement.findingWording.map((item) => item.findingId);
  if (new Set(proposedIds).size !== proposedIds.length || proposedIds.some((id) => !knownIds.has(id))) return report;
  if (!isGroundedNarrative(report, enhancement.conclusion, enhancement.qualification)) return report;

  const wording = new Map(enhancement.findingWording.map((item) => [item.findingId, item]));
  return ReadinessReportSchema.parse({
    ...report,
    conclusion: enhancement.conclusion,
    qualification: enhancement.qualification,
    generatedBy: "gpt-5.6",
    baseline: { conclusion: report.conclusion, qualification: report.qualification },
    findings: report.findings.map((finding) => {
      const update = wording.get(finding.id);
      if (!update) return finding;
      return {
        ...finding,
        title: update.title,
        rootCause: update.rootCause,
        immediateAction: update.immediateAction,
        verificationStep: update.verificationStep,
        permanentFix: update.permanentFix ?? finding.permanentFix,
      };
    }),
  });
}

export async function enhanceReportWithGpt(
  report: ReadinessReport,
  options: { credentials?: GptCredentials | null; fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<ReadinessReport> {
  if (!options.credentials) return report;
  try {
    const payload = await callResponses({
      credentials: options.credentials,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs ?? ENHANCEMENT_TIMEOUT_MS,
      schemaName: "repoready_report_enhancement",
      schema: enhancementJsonSchema,
      developer:
        "You are refining an onboarding readiness report for developers. Improve clarity and specificity only. Preserve every category, severity, finding ID, evidence record, status, and metric. Never add a fact that is not present in the supplied evidence. Never claim the repository was verified if verificationMode is analysis-only. Reference only the finding IDs supplied.",
      user: safeReportInput(report),
    });
    const enhanced = applyEnhancement(report, EnhancementSchema.parse(payload));
    if (enhanced.generatedBy !== "gpt-5.6") {
      console.warn("RepoReady: GPT-5.6 wording was rejected by the grounding check; the deterministic report is unchanged.");
    }
    return enhanced;
  } catch (error) {
    // Never fatal, but never silent either: an unusable integration must be diagnosable.
    console.warn(`RepoReady: GPT-5.6 refinement unavailable (${error instanceof Error ? error.message : "unknown error"}). Using the deterministic report.`);
    return report;
  }
}

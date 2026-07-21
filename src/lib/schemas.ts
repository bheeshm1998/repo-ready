import { z } from "zod";

const RESERVED_GITHUB_OWNERS = new Set([
  "features",
  "settings",
  "marketplace",
  "sponsors",
  "explore",
  "topics",
  "collections",
  "notifications",
  "orgs",
  "apps",
  "login",
  "join",
  "pricing",
  "about",
]);

export function parseGitHubRepositoryUrl(value: string): { owner: string; repository: string; cloneUrl: string } | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const segments = url.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
  if (segments.length !== 2) return null;
  const [owner, repository] = segments;
  const namePattern = /^[A-Za-z0-9._-]+$/;
  if (!namePattern.test(owner) || !namePattern.test(repository)) return null;
  if (owner.startsWith(".") || repository.startsWith(".")) return null;
  if (RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())) return null;
  return { owner, repository, cloneUrl: `https://github.com/${owner}/${repository}.git` };
}

const GitHubUrlSchema = z
  .string()
  .min(1, "Enter a public GitHub repository URL.")
  .refine((value) => parseGitHubRepositoryUrl(value) !== null, "Use a public URL in the form https://github.com/owner/repository.");

export const RepositorySourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sample") }),
  z.object({ kind: z.literal("github"), url: GitHubUrlSchema }),
]);

export const CreateJobRequestSchema = z.object({
  source: RepositorySourceSchema,
});

export const ProvenanceSchema = z.enum(["documented", "inferred", "missing"]);

export const EvidenceSchema = z.object({
  id: z.string().min(1),
  source: z.enum(["command", "file", "process", "network"]),
  reference: z.string().min(1),
  detail: z.string().min(1),
});

export const AnalysisFactSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  provenance: ProvenanceSchema,
  evidenceIds: z.array(z.string()).default([]),
});

/**
 * Machine-readable conclusions from static analysis. Findings are derived from these rather than
 * from human-readable fact strings, so a wording change can never alter a diagnosis.
 */
export const RepositorySignalsSchema = z.object({
  ecosystem: z.enum(["node", "unknown"]).default("unknown"),
  packageManager: z.enum(["npm", "pnpm", "yarn", "bun", "unknown"]).default("unknown"),
  hasReadme: z.boolean().default(false),
  declaredRuntime: z.string().nullable().default(null),
  runtimeDocumented: z.boolean().default(false),
  installCommand: z.string().nullable().default(null),
  installDocumented: z.boolean().default(false),
  devCommand: z.string().nullable().default(null),
  devDocumented: z.boolean().default(false),
  buildCommand: z.string().nullable().default(null),
  testCommand: z.string().nullable().default(null),
  migrationCommand: z.string().nullable().default(null),
  migrationDocumented: z.boolean().default(false),
  services: z.array(z.object({ name: z.string(), image: z.string() })).default([]),
  servicesDocumented: z.boolean().default(false),
  requiredEnvVariables: z.array(z.string()).default([]),
  optionalEnvVariables: z.array(z.string()).default([]),
  hasEnvExample: z.boolean().default(false),
  envExampleFile: z.string().nullable().default(null),
  envSetupDocumented: z.boolean().default(false),
  documentedPort: z.number().int().nullable().default(null),
  detectedPort: z.number().int().nullable().default(null),
  healthPath: z.string().nullable().default(null),
  healthDocumented: z.boolean().default(false),
  hasDockerfile: z.boolean().default(false),
});

export const RepositoryAnalysisSchema = z.object({
  repositoryName: z.string().min(1),
  facts: z.array(AnalysisFactSchema),
  evidence: z.array(EvidenceSchema),
  analyzedFiles: z.array(z.string()),
  supportNote: z.string().min(1).optional(),
  /** Whether the controlled runner can execute this repository, or only review it statically. */
  executionSupport: z.enum(["executed", "analysis-only"]).default("analysis-only"),
  signals: RepositorySignalsSchema.default(() => RepositorySignalsSchema.parse({})),
});

export const TimelineEventSchema = z.object({
  id: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  elapsedMs: z.number().int().nonnegative(),
  action: z.string().min(1),
  status: z.enum(["pending", "running", "passed", "failed", "blocked", "recovered", "info"]),
  output: z.string(),
  exitCode: z.number().int().nullable().optional(),
  classification: z
    .enum([
      "expected-prerequisite",
      "documentation-gap",
      "environment-incompatible",
      "permission-required",
      "setup-defect",
      "application-defect",
      "unsupported",
    ])
    .optional(),
  evidenceIds: z.array(z.string()),
  /** Drives metric derivation without matching on human-readable action strings. */
  kind: z.enum(["command", "probe", "action"]).default("action"),
  /** A bounded recovery action RepoReady had to perform because onboarding docs omitted it. */
  intervention: z.boolean().optional(),
  /** A dependency service that reached a verified healthy state. */
  serviceVerified: z.boolean().optional(),
  /** A configured success check that actually passed. */
  checkPassed: z.boolean().optional(),
});

export const FindingCategorySchema = z.enum([
  "expected-prerequisite",
  "documentation-gap",
  "environment-incompatible",
  "permission-required",
  "setup-defect",
  "application-defect",
  "unsupported",
]);

export const FindingSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    category: FindingCategorySchema,
    severity: z.enum(["info", "warning", "blocking"]),
    observedFailure: z.string().min(1),
    rootCause: z.string().min(1),
    evidence: z.array(EvidenceSchema).min(1),
    immediateAction: z.string().min(1),
    verificationStep: z.string().min(1),
    permanentFix: z.string().min(1).optional(),
  })
  .strict();

export const ReportMetricsSchema = z.object({
  timeToVerifiedStartupMs: z.number().int().nonnegative(),
  commandsAttempted: z.number().int().nonnegative(),
  failedCommands: z.number().int().nonnegative(),
  undocumentedInterventions: z.number().int().nonnegative(),
  expectedExternalPrerequisites: z.number().int().nonnegative(),
  manualDecisions: z.number().int().nonnegative(),
  verifiedServices: z.number().int().nonnegative(),
  verificationChecksPassed: z.number().int().nonnegative(),
});

export const ReadinessStatusSchema = z.enum([
  "Ready",
  "Ready with prerequisites",
  "Action required",
  "Documentation gap",
  "Environment incompatible",
  "Setup defect",
  "Application defect",
  "Execution unsupported",
]);

export const ReadinessReportSchema = z.object({
  status: ReadinessStatusSchema,
  conclusion: z.string().min(1),
  qualification: z.string().min(1),
  findings: z.array(FindingSchema),
  metrics: ReportMetricsSchema,
  readmePatch: z.string().min(1).optional(),
  /** Whether the repository was actually executed or only statically reviewed. */
  verificationMode: z.enum(["executed", "analysis-only"]).default("analysis-only"),
  /** Which pipeline produced the finding wording that is displayed. */
  generatedBy: z.enum(["deterministic", "gpt-5.6"]).default("deterministic"),
  /** Deterministic wording retained so an AI-refined report stays auditable. */
  baseline: z
    .object({
      conclusion: z.string().min(1),
      qualification: z.string().min(1),
    })
    .optional(),
});

export const JobStatusSchema = z.enum([
  "created",
  "analyzed",
  "running",
  "completed",
  "failed",
  "unsupported",
]);

export const JobSchema = z.object({
  id: z.uuid(),
  source: RepositorySourceSchema,
  status: JobStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  analysis: RepositoryAnalysisSchema.optional(),
  timeline: z.array(TimelineEventSchema),
  evidence: z.array(EvidenceSchema),
  report: ReadinessReportSchema.optional(),
  error: z.string().min(1).optional(),
});

export type RepositorySource = z.infer<typeof RepositorySourceSchema>;
export type RepositoryAnalysis = z.infer<typeof RepositoryAnalysisSchema>;
export type RepositorySignals = z.infer<typeof RepositorySignalsSchema>;
export type AnalysisFact = z.infer<typeof AnalysisFactSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type FindingCategory = z.infer<typeof FindingCategorySchema>;
export type ReadinessStatus = z.infer<typeof ReadinessStatusSchema>;
export type ReadinessReport = z.infer<typeof ReadinessReportSchema>;
export type ReportMetrics = z.infer<typeof ReportMetricsSchema>;
export type Job = z.infer<typeof JobSchema>;

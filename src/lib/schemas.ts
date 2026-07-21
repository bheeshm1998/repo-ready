import { z } from "zod";

const GitHubUrlSchema = z
  .url("Enter a valid public GitHub repository URL.")
  .refine((value) => {
    try {
      const url = new URL(value);
      const segments = url.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
      return url.protocol === "https:" && url.hostname === "github.com" && segments.length === 2;
    } catch {
      return false;
    }
  }, "Use a public URL in the form https://github.com/owner/repository.");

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

export const RepositoryAnalysisSchema = z.object({
  repositoryName: z.string().min(1),
  facts: z.array(AnalysisFactSchema),
  evidence: z.array(EvidenceSchema),
  analyzedFiles: z.array(z.string()),
  supportNote: z.string().min(1).optional(),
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
});

export const FindingSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    category: z.enum([
      "expected-prerequisite",
      "documentation-gap",
      "environment-incompatible",
      "permission-required",
      "setup-defect",
      "application-defect",
      "unsupported",
    ]),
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

export const ReadinessReportSchema = z.object({
  status: z.enum([
    "Ready",
    "Ready with prerequisites",
    "Action required",
    "Documentation gap",
    "Environment incompatible",
    "Setup defect",
    "Application defect",
    "Execution unsupported",
  ]),
  conclusion: z.string().min(1),
  qualification: z.string().min(1),
  findings: z.array(FindingSchema),
  metrics: ReportMetricsSchema,
  readmePatch: z.string().min(1),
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
  id: z.string().uuid(),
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
export type Evidence = z.infer<typeof EvidenceSchema>;
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type ReadinessReport = z.infer<typeof ReadinessReportSchema>;
export type Job = z.infer<typeof JobSchema>;

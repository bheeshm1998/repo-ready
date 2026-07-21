import { enhanceReportWithGpt, gptCredentials } from "@/lib/ai";
import { statusForFailure } from "@/lib/classification";
import { credentialVariables, listNames } from "@/lib/credentials";
import { deriveFindings } from "@/lib/findings";
import { buildReadmePatch } from "@/lib/patch";
import {
  ReadinessReportSchema,
  type Finding,
  type FindingCategory,
  type Job,
  type ReadinessReport,
  type ReadinessStatus,
  type ReportMetrics,
  type RepositorySignals,
} from "@/lib/schemas";

export type ReportInput = {
  job: Job;
  verificationMode: "executed" | "analysis-only";
  /** Documentation captured from the workspace, used to build a real unified diff. */
  readme?: { path: string; content: string } | null;
  /** Set when the run stopped early, so the report explains the stop instead of disappearing. */
  failureCategory?: FindingCategory | null;
  healthVerified?: boolean;
};

export function deriveMetrics(job: Job, findings: Finding[]): ReportMetrics {
  const commands = job.timeline.filter((event) => event.kind === "command");
  const checksPassed = job.timeline.filter((event) => event.checkPassed === true);
  const lastCheck = checksPassed.at(-1);

  return {
    timeToVerifiedStartupMs: lastCheck?.elapsedMs ?? 0,
    commandsAttempted: commands.length,
    failedCommands: commands.filter((event) => event.status === "failed" || event.status === "blocked").length,
    undocumentedInterventions: job.timeline.filter((event) => event.intervention === true).length,
    expectedExternalPrerequisites: findings.filter((finding) => finding.category === "expected-prerequisite").length,
    manualDecisions: findings.filter((finding) => finding.severity === "blocking").length,
    verifiedServices: job.timeline.filter((event) => event.serviceVerified === true).length,
    verificationChecksPassed: checksPassed.length,
  };
}

function deriveStatus(findings: Finding[], input: ReportInput): ReadinessStatus {
  if (input.failureCategory) return statusForFailure(input.failureCategory);

  const blocking = findings.filter((finding) => finding.severity === "blocking");
  const blockingDocumentation = blocking.filter((finding) => finding.category === "documentation-gap");
  const prerequisites = findings.filter((finding) => finding.category === "expected-prerequisite");

  if (input.verificationMode === "executed" && input.healthVerified) {
    if (blockingDocumentation.length > 0) return "Documentation gap";
    if (blocking.length > 0) return "Action required";
    if (prerequisites.length > 0) return "Ready with prerequisites";
    return "Ready";
  }

  if (blocking.length > 0) return blockingDocumentation.length === blocking.length ? "Documentation gap" : "Action required";
  if (findings.some((finding) => finding.category === "unsupported")) return "Execution unsupported";
  if (findings.some((finding) => finding.severity === "warning")) return "Action required";
  // Nothing needed fixing, but nothing was executed either, so success is never claimed.
  return "Execution unsupported";
}

function describe(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function buildNarrative(
  status: ReadinessStatus,
  findings: Finding[],
  signals: RepositorySignals,
  input: ReportInput,
): { conclusion: string; qualification: string } {
  const blocking = findings.filter((finding) => finding.severity === "blocking" && finding.id !== "finding-execution-stopped");
  const optional = credentialVariables(signals.optionalEnvVariables);
  const verified = input.verificationMode === "executed" && input.healthVerified;
  const prerequisiteNote =
    optional.length === 0
      ? verified
        ? "No external credential was required by the verified path."
        : "No optional external credential was detected."
      : verified
        ? `${listNames(optional)} ${optional.length === 1 ? "is" : "are"} required only for optional features: the verified success check passed without ${optional.length === 1 ? "it" : "them"}.`
        : `${listNames(optional)} ${optional.length === 1 ? "appears" : "appear"} to be optional because the source reads ${optional.length === 1 ? "it" : "them"} through a fallback, not because RepoReady verified startup without ${optional.length === 1 ? "it" : "them"}.`;

  if (input.failureCategory) {
    const environmental = input.failureCategory === "environment-incompatible" || input.failureCategory === "permission-required";
    return {
      conclusion: environmental
        ? "Verification stopped on an environment limitation, not a repository defect."
        : "Verification stopped before the configured success check passed.",
      qualification: environmental
        ? `RepoReady still reviewed the committed onboarding documentation and reports ${describe(blocking.length, "blocking gap")}. Resolve the environment limitation to attempt execution again.`
        : `RepoReady reports what it observed and does not claim the repository works. ${describe(blocking.length, "blocking gap")} ${blocking.length === 1 ? "was" : "were"} identified from committed files.`,
    };
  }

  if (input.verificationMode === "analysis-only") {
    const actionable = findings.filter((finding) => finding.severity === "blocking" || finding.severity === "warning");
    return {
      conclusion:
        blocking.length > 0
          ? `Onboarding review found ${describe(blocking.length, "blocking documentation gap")} in the committed instructions.`
          : actionable.length > 0
            ? `Onboarding review found ${describe(actionable.length, "onboarding gap")} but nothing that blocks a determined newcomer.`
            : "Onboarding review found no documentation gaps in the committed instructions.",
      qualification: `RepoReady did not execute this repository, so no success check was verified. ${prerequisiteNote}`,
    };
  }

  if (status === "Ready") {
    return {
      conclusion: "Core application verified directly from the documented instructions.",
      qualification: `No undocumented intervention was required. ${prerequisiteNote}`,
    };
  }

  return {
    conclusion: `Core application verified after ${describe(blocking.length, "onboarding correction")}.`,
    qualification: prerequisiteNote,
  };
}

export async function generateReadinessReport(input: ReportInput): Promise<ReadinessReport> {
  const { job } = input;
  if (!job.analysis) throw new Error("A readiness report requires a completed repository analysis.");
  if (input.verificationMode === "executed" && !input.failureCategory && !input.healthVerified) {
    throw new Error("A verified report requires a passing configured success check.");
  }

  const findings = deriveFindings({
    analysis: job.analysis,
    timeline: job.timeline,
    evidence: job.evidence,
    executed: input.verificationMode === "executed",
    stopped: Boolean(input.failureCategory),
  });

  const status = deriveStatus(findings, input);
  const narrative = buildNarrative(status, findings, job.analysis.signals, input);
  const findingIds = new Set(findings.map((finding) => finding.id));
  const readmePatch = input.readme
    ? buildReadmePatch({
        readmePath: input.readme.path,
        readme: input.readme.content,
        signals: job.analysis.signals,
        findingIds,
      })
    : null;

  const deterministic = ReadinessReportSchema.parse({
    status,
    conclusion: narrative.conclusion,
    qualification: narrative.qualification,
    findings,
    metrics: deriveMetrics(job, findings),
    readmePatch: readmePatch ?? undefined,
    verificationMode: input.verificationMode,
    generatedBy: "deterministic",
  });

  return enhanceReportWithGpt(deterministic, { credentials: gptCredentials() });
}

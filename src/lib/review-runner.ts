import { readFile } from "node:fs/promises";
import path from "node:path";
import { analyzeRepository } from "@/lib/analyzer";
import { classifyRunnerFailure } from "@/lib/classification";
import { MissingExecutableError, redactCommandOutput, runAllowedCommand } from "@/lib/command-runner";
import { saveJob } from "@/lib/job-store";
import { generateReadinessReport } from "@/lib/report-generator";
import { createWorkspace, removeWorkspace } from "@/lib/workspace";
import { parseGitHubRepositoryUrl, type Evidence, type FindingCategory, type Job, type TimelineEvent } from "@/lib/schemas";

const CLONE_DIRECTORY = "repository";
const CLONE_TIMEOUT_MS = 120_000;
const README_CANDIDATES = ["README.md", "readme.md", "README.MD", "docs/README.md"];

class ReviewFailure extends Error {
  constructor(
    message: string,
    readonly category: FindingCategory,
    readonly output = message,
  ) {
    super(message);
  }
}

async function readReadme(repositoryRoot: string): Promise<{ path: string; content: string } | null> {
  for (const candidate of README_CANDIDATES) {
    try {
      const content = await readFile(path.join(repositoryRoot, candidate), "utf8");
      if (content.trim()) return { path: candidate, content };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Reviews an arbitrary public repository: shallow clone, bounded static analysis, and an
 * evidence-grounded diagnosis. Nothing from the cloned repository is ever executed.
 */
export async function runRepositoryReview(initialJob: Job): Promise<Job> {
  if (initialJob.source.kind !== "github") throw new Error("Only a public GitHub job can enter the review runner.");
  const parsed = parseGitHubRepositoryUrl(initialJob.source.url);
  if (!parsed) throw new Error("The repository URL is not a supported public GitHub URL.");

  const startedAt = Date.now();
  let job = await saveJob({ ...initialJob, status: "running", updatedAt: new Date().toISOString(), error: undefined, timeline: [], evidence: [] });
  let workspace: string | null = null;
  let failure: ReviewFailure | null = null;

  const begin = async (draft: Omit<TimelineEvent, "id" | "sequence" | "elapsedMs">, newEvidence: Evidence[] = []): Promise<string> => {
    const event: TimelineEvent = { ...draft, id: `event-${job.timeline.length + 1}`, sequence: job.timeline.length, elapsedMs: Date.now() - startedAt };
    job = await saveJob({
      ...job,
      timeline: [...job.timeline, event],
      evidence: [...job.evidence, ...newEvidence.filter((item) => !job.evidence.some((existing) => existing.id === item.id))],
      updatedAt: new Date().toISOString(),
    });
    return event.id;
  };

  const finish = async (id: string, update: Partial<TimelineEvent>, newEvidence: Evidence[] = []) => {
    job = await saveJob({
      ...job,
      timeline: job.timeline.map((event) => (event.id === id ? { ...event, ...update } : event)),
      evidence: [...job.evidence, ...newEvidence.filter((item) => !job.evidence.some((existing) => existing.id === item.id))],
      updatedAt: new Date().toISOString(),
    });
  };

  let readme: { path: string; content: string } | null = null;

  try {
    try {
      workspace = await createWorkspace(job.id);

      const cloning = await begin({
        action: `git clone --depth 1 ${parsed.owner}/${parsed.repository}`,
        status: "running",
        output: "Cloning a single shallow branch. RepoReady never executes code from a cloned repository.",
        evidenceIds: [],
        kind: "command",
      });
      const clone = await runAllowedCommand("clone-repository", {
        cwd: workspace,
        repositoryUrl: initialJob.source.url,
        targetDirectory: CLONE_DIRECTORY,
        timeoutMs: CLONE_TIMEOUT_MS,
      });
      const cloneEvidence: Evidence = {
        id: "run-clone",
        source: "command",
        reference: `git clone --depth 1 https://github.com/${parsed.owner}/${parsed.repository}.git`,
        detail: clone.output || `Exited with code ${clone.exitCode}.`,
      };
      await finish(
        cloning,
        {
          status: clone.exitCode === 0 ? "passed" : "failed",
          output: clone.output || `Exited with code ${clone.exitCode}.`,
          exitCode: clone.exitCode,
          classification: clone.exitCode === 0 ? undefined : classifyRunnerFailure(new Error(clone.output), { stage: "clone", output: clone.output }),
          evidenceIds: [cloneEvidence.id],
        },
        [cloneEvidence],
      );
      if (clone.exitCode !== 0 || clone.timedOut) {
        const category = classifyRunnerFailure(new Error(clone.output), { stage: "clone", output: clone.output });
        throw new ReviewFailure(
          category === "permission-required"
            ? "The repository could not be cloned without credentials. RepoReady only reviews public repositories."
            : "The repository could not be cloned in the time available.",
          category,
          clone.output,
        );
      }

      const repositoryRoot = path.join(workspace, CLONE_DIRECTORY);
      const analyzing = await begin({ action: "Analyze committed onboarding files", status: "running", output: "Reading documentation, manifests, configuration, and source references.", evidenceIds: [], kind: "action" });
      const analysis = await analyzeRepository(repositoryRoot, {
        executionSupport: "analysis-only",
        // The GitHub repository name is what the user typed and recognises, so it wins over an
        // internal package name such as "@api/source".
        nameOverride: parsed.repository,
      });
      readme = await readReadme(repositoryRoot);
      job = await saveJob({
        ...job,
        analysis,
        evidence: [...job.evidence, ...analysis.evidence.filter((item) => !job.evidence.some((existing) => existing.id === item.id))],
        updatedAt: new Date().toISOString(),
      });
      await finish(analyzing, {
        status: "passed",
        output: `Inspected ${analysis.analyzedFiles.length} files and extracted ${analysis.facts.length} onboarding facts.`,
        evidenceIds: ["analysis-package-name", "analysis-runtime"],
      });

      const diagnosing = await begin({
        action: "Diagnose onboarding obstacles",
        status: "running",
        output: "Correlating documented instructions with committed configuration and source evidence.",
        evidenceIds: [],
        kind: "action",
      });
      await finish(diagnosing, {
        status: "passed",
        output: "Every reported obstacle is derived from a committed file. No command was executed against this repository.",
      });
    } catch (error) {
      failure =
        error instanceof ReviewFailure
          ? error
          : error instanceof MissingExecutableError
            ? new ReviewFailure(error.message, "environment-incompatible", error.message)
            : new ReviewFailure(
                error instanceof Error ? error.message : "The onboarding review failed.",
                classifyRunnerFailure(error, { stage: "clone" }),
              );
      const failureEvidence: Evidence = {
        id: `run-failure-${job.timeline.length + 1}`,
        source: "command",
        reference: "repository review",
        detail: redactCommandOutput(failure.output) || failure.message,
      };
      await begin({ action: "Review stopped", status: "failed", output: failure.message, classification: failure.category, evidenceIds: [failureEvidence.id], kind: "action" }, [failureEvidence]);
    }

    if (job.analysis) {
      const report = await generateReadinessReport({
        job,
        verificationMode: "analysis-only",
        readme,
        failureCategory: failure?.category ?? null,
        healthVerified: false,
      });
      job = await saveJob({ ...job, status: failure ? "failed" : "completed", report, error: failure?.message, updatedAt: new Date().toISOString() });
    } else {
      job = await saveJob({
        ...job,
        status: "failed",
        error: failure?.message ?? "The repository could not be reviewed.",
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (fatal) {
    job = await saveJob({
      ...job,
      status: "failed",
      error: fatal instanceof Error ? fatal.message : "The onboarding review stopped unexpectedly.",
      updatedAt: new Date().toISOString(),
    });
  } finally {
    await removeWorkspace(workspace);
  }

  return job;
}

import { errorResponse } from "@/lib/api-response";
import { getJob, saveJob } from "@/lib/job-store";
import { runRepositoryReview } from "@/lib/review-runner";
import { acquireRunLock, activeRun } from "@/lib/run-lock";
import { runSampleJob } from "@/lib/sample-runner";
import type { Job } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 600;

/** A persisted `running` job older than this lost its process (for example a dev-server restart). */
const STALE_RUN_MS = 90_000;

type RouteContext = { params: Promise<{ path: string[] }> };

function startableStatus(job: Job): "analyzed" | "created" {
  return job.source.kind === "sample" ? "analyzed" : "created";
}

function isStale(job: Job): boolean {
  return job.status === "running" && Date.now() - Date.parse(job.updatedAt) > STALE_RUN_MS && activeRun()?.jobId !== job.id;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { path } = await context.params;
    if (path.length !== 1) return Response.json({ error: "Job route not found." }, { status: 404 });
    const job = await getJob(path[0]);
    if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
    return Response.json({ job, stale: isStale(job) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  if (path.length !== 2 || path[1] !== "run") return Response.json({ error: "Job route not found." }, { status: 404 });
  const id = path[0];

  let lock: ReturnType<typeof acquireRunLock> = null;
  try {
    const job = await getJob(id);
    if (!job) return Response.json({ error: "Job not found." }, { status: 404 });

    const startable = startableStatus(job);
    const retryable = job.status === "failed" || isStale(job);
    if (job.status !== startable && !retryable) {
      return Response.json(
        {
          error:
            job.status === "running"
              ? "This verification is already running."
              : `A ${job.status} job cannot be started. Create a new onboarding check to run it again.`,
        },
        { status: 409 },
      );
    }

    lock = acquireRunLock(id);
    if (!lock) {
      const current = activeRun();
      return Response.json(
        {
          error:
            current?.jobId === id
              ? "This verification is already running."
              : "Another verification is already running. RepoReady binds fixed local ports, so it runs one check at a time.",
        },
        { status: 409 },
      );
    }

    const prepared = retryable
      ? await saveJob({
          ...job,
          status: startable,
          error: undefined,
          report: undefined,
          timeline: [],
          evidence: job.source.kind === "sample" ? (job.analysis?.evidence ?? []) : [],
          updatedAt: new Date().toISOString(),
        })
      : job;

    const completedJob = prepared.source.kind === "sample" ? await runSampleJob(prepared) : await runRepositoryReview(prepared);
    // A stopped run still returns a readiness report, so this is a successful response either way.
    return Response.json({ job: completedJob });
  } catch (error) {
    return errorResponse(error);
  } finally {
    lock?.release();
  }
}

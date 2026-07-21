import { errorResponse } from "@/lib/api-response";
import { getJob } from "@/lib/job-store";
import { runSampleJob } from "@/lib/sample-runner";

export const runtime = "nodejs";
export const maxDuration = 300;

type RouteContext = { params: Promise<{ path: string[] }> };

const globalRuns = globalThis as typeof globalThis & { repoReadyActiveRuns?: Set<string> };
const activeRuns = globalRuns.repoReadyActiveRuns ?? new Set<string>();
globalRuns.repoReadyActiveRuns = activeRuns;

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { path } = await context.params;
    if (path.length !== 1) return Response.json({ error: "Job route not found." }, { status: 404 });
    const job = await getJob(path[0]);
    if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
    return Response.json({ job });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(_request: Request, context: RouteContext): Promise<Response> {
  try {
    const { path } = await context.params;
    if (path.length !== 2 || path[1] !== "run") return Response.json({ error: "Job route not found." }, { status: 404 });
    const id = path[0];
    if (activeRuns.has(id)) return Response.json({ error: "This job is already running." }, { status: 409 });
    const job = await getJob(id);
    if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
    if (job.source.kind !== "sample") return Response.json({ error: "Execution is supported only for the bundled sample." }, { status: 422 });
    if (job.status !== "analyzed") return Response.json({ error: `A ${job.status} job cannot be started.` }, { status: 409 });

    activeRuns.add(id);
    try {
      const completedJob = await runSampleJob(job);
      return Response.json({ job: completedJob }, { status: completedJob.status === "completed" ? 200 : 500 });
    } finally {
      activeRuns.delete(id);
    }
  } catch (error) {
    return errorResponse(error);
  }
}

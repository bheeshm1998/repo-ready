import { notFound } from "next/navigation";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { ExecutionPanel } from "@/components/execution-panel";
import { getJob } from "@/lib/job-store";
import { parseGitHubRepositoryUrl } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const STATUS_COPY = {
  created: { className: "analysis", label: "Review queued" },
  analyzed: { className: "analysis", label: "Analysis ready" },
  running: { className: "running", label: "Verification running" },
  completed: { className: "complete", label: "Report ready" },
  failed: { className: "failed", label: "Verification stopped" },
  unsupported: { className: "unsupported", label: "Execution unsupported" },
} as const;

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id).catch(() => null);
  if (!job) notFound();

  const parsed = job.source.kind === "github" ? parseGitHubRepositoryUrl(job.source.url) : null;
  const title = job.analysis?.repositoryName ?? parsed?.repository ?? "Onboarding check";
  const statusCopy = STATUS_COPY[job.status];

  const summary =
    job.status === "unsupported"
      ? "RepoReady validated this repository but cannot review it with the capabilities of this MVP."
      : job.source.kind === "sample"
        ? job.status === "completed"
          ? "RepoReady executed the documented onboarding path in a controlled runner and verified the result."
          : "RepoReady inspected the committed onboarding instructions and configuration before running any commands."
        : job.status === "completed"
          ? "RepoReady cloned this public repository read-only and reviewed its committed onboarding path. No code from it was executed."
          : "RepoReady clones this public repository read-only, reads its onboarding files, and reports evidence-backed obstacles.";

  return (
    <main className="app-shell">
      <nav className="site-nav">
        <Brand />
        <span className="job-id">
          {parsed ? `${parsed.owner}/${parsed.repository}` : "Bundled sample"} · Job {job.id.slice(0, 8)}
        </span>
      </nav>
      <section className="job-heading">
        <div>
          <span className={`status-label ${statusCopy.className}`}>{statusCopy.label}</span>
          <h1>{title}</h1>
          <p>{summary}</p>
        </div>
      </section>

      {job.status === "unsupported" ? (
        <section className="state-panel unsupported-panel">
          <span className="state-kicker">Honest capability boundary</span>
          <h2>No commands were executed</h2>
          <p>{job.error}</p>
          <p className="muted">Use the sample repository to see the complete analysis, recovery, and health-verification flow.</p>
          <Link className="primary-button" href="/">Try the sample</Link>
        </section>
      ) : (
        <ExecutionPanel initialJob={job} autoStart={job.source.kind === "github" && job.status === "created"} />
      )}
    </main>
  );
}

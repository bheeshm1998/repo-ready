import { notFound } from "next/navigation";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { AnalysisView } from "@/components/analysis-view";
import { ExecutionPanel } from "@/components/execution-panel";
import { getJob } from "@/lib/job-store";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();

  const unsupported = job.status === "unsupported";
  const statusCopy = unsupported
    ? { className: "unsupported", label: "Execution unsupported" }
    : job.status === "completed"
      ? { className: "complete", label: "Verification complete" }
      : job.status === "running"
        ? { className: "running", label: "Verification running" }
        : job.status === "failed"
          ? { className: "failed", label: "Verification stopped" }
          : { className: "analysis", label: "Analysis ready" };

  return (
    <main className="app-shell">
      <nav className="site-nav"><Brand /><span className="job-id">Job {job.id.slice(0, 8)}</span></nav>
      <section className="job-heading">
        <div>
          <span className={`status-label ${statusCopy.className}`}>
            {statusCopy.label}
          </span>
          <h1>{job.analysis?.repositoryName}</h1>
          <p>
            {unsupported
              ? "RepoReady validated this GitHub URL, but the controlled MVP executes only its bundled sample."
              : job.status === "completed"
                ? "RepoReady verified the core application after applying the documented onboarding corrections."
                : "RepoReady inspected the committed onboarding instructions and configuration before running any commands."}
          </p>
        </div>
      </section>

      {unsupported ? (
        <section className="state-panel unsupported-panel">
          <span className="state-kicker">Honest capability boundary</span>
          <h2>No commands were executed</h2>
          <p>{job.error}</p>
          <p className="muted">Use the sample repository to see the complete analysis, recovery, and health-verification flow.</p>
          <Link className="primary-button" href="/">Try the sample</Link>
        </section>
      ) : job.analysis ? <><AnalysisView analysis={job.analysis} /><ExecutionPanel initialJob={job} /></> : (
        <section className="state-panel empty-panel"><span className="loading-mark" aria-hidden="true" /><p>No analysis is available for this job.</p></section>
      )}
    </main>
  );
}

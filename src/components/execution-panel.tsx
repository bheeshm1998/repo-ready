"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowIcon } from "@/components/icons";
import { JobSchema, type Job } from "@/lib/schemas";
import { ReportView } from "@/components/report-view";
import { CopyButton } from "@/components/copy-button";

function elapsed(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1_000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function ExecutionPanel({ initialJob }: { initialJob: Job }) {
  const [job, setJob] = useState(initialJob);
  const [requestError, setRequestError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function refresh() {
    const response = await fetch(`/api/jobs/${job.id}`, { cache: "no-store" });
    if (!response.ok) return;
    const payload = (await response.json()) as { job: unknown };
    setJob(JobSchema.parse(payload.job));
  }

  function startPolling() {
    if (pollRef.current) return;
    pollRef.current = setInterval(() => void refresh(), 700);
  }

  function stopPolling() {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }

  useEffect(() => {
    if (job.status === "running") startPolling();
    else stopPolling();
    return stopPolling;
    // The polling lifecycle intentionally follows persisted status transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.status]);

  async function run() {
    setRequestError(null);
    setJob((current) => ({ ...current, status: "running" }));
    startPolling();
    try {
      const response = await fetch(`/api/jobs/${job.id}/run`, { method: "POST" });
      const payload = (await response.json()) as { job?: unknown; error?: string };
      if (!response.ok && !payload.job) throw new Error(payload.error ?? "The controlled run failed.");
      if (payload.job) setJob(JobSchema.parse(payload.job));
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "The controlled run failed.");
      await refresh();
    } finally {
      stopPolling();
    }
  }

  return (
    <section className="execution-section" aria-live="polite">
      <div className="section-heading execution-heading">
        <div><span className="state-kicker">Controlled execution</span><h2>Verify the onboarding path</h2></div>
        {job.status === "analyzed" ? (
          <button className="primary-button" data-testid="start-verification" type="button" onClick={() => void run()}>
            Start verification <ArrowIcon className="button-icon" />
          </button>
        ) : <span className={`run-status ${job.status}`}>{job.status === "running" ? "Verification running" : job.status}</span>}
      </div>

      {requestError ? <p className="form-error" role="alert">{requestError}</p> : null}
      {job.timeline.length === 0 ? (
        <div className="execution-empty"><span className="sample-signal"><span /></span><div><strong>No commands executed yet</strong><p>RepoReady will use only the fixture&apos;s fixed, audited recovery actions.</p></div></div>
      ) : (
        <ol className="timeline-list" data-testid="timeline">
          {job.timeline.map((event) => (
            <li key={event.id} className={`timeline-event ${event.status}`} data-testid="timeline-event" data-sequence={event.sequence} data-status={event.status}>
              <span className="timeline-marker" aria-hidden="true" />
              <time>{elapsed(event.elapsedMs)}</time>
              <div className="timeline-content">
                <div><strong>{event.action}</strong><span className={`event-status ${event.status}`}>{event.status}</span></div>
                <p>{event.output.split(/\r?\n/)[0] || "No command output."}</p>
                <div className="timeline-meta">
                  {event.classification ? <span className="classification-label">{event.classification.replaceAll("-", " ")}</span> : null}
                  <CopyButton value={event.action} label="Copy action" />
                </div>
                {event.output ? <details className="timeline-log"><summary>View bounded output</summary><pre>{event.output}</pre></details> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      {job.status === "failed" ? <div className="runner-failure"><strong>Verification stopped</strong><p>{job.error}</p><span>Review the last evidence entry, resolve the environment issue, and create a fresh sample job to retry.</span></div> : null}
      {job.report ? <ReportView report={job.report} /> : null}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnalysisView } from "@/components/analysis-view";
import { CopyButton } from "@/components/copy-button";
import { ArrowIcon } from "@/components/icons";
import { ReportView } from "@/components/report-view";
import { JobSchema, type Job } from "@/lib/schemas";

function elapsed(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1_000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const START_LABEL: Record<"sample" | "github", string> = {
  sample: "Start verification",
  github: "Start onboarding review",
};

export function ExecutionPanel({ initialJob, autoStart = false }: { initialJob: Job; autoStart?: boolean }) {
  const [job, setJob] = useState(initialJob);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [running, setRunning] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedRef = useRef(false);
  const kind = job.source.kind;

  const stopPolling = useCallback(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const refresh = useCallback(async (): Promise<Job | null> => {
    try {
      const response = await fetch(`/api/jobs/${initialJob.id}`, { cache: "no-store" });
      if (!response.ok) return null;
      const payload = (await response.json()) as { job: unknown; stale?: boolean };
      const parsed = JobSchema.parse(payload.job);
      setJob(parsed);
      setStale(Boolean(payload.stale));
      return parsed;
    } catch {
      return null;
    }
  }, [initialJob.id]);

  const startPolling = useCallback(() => {
    if (pollRef.current) return;
    pollRef.current = setInterval(() => void refresh(), 700);
  }, [refresh]);

  useEffect(() => {
    if (job.status === "running") startPolling();
    else stopPolling();
    return stopPolling;
  }, [job.status, startPolling, stopPolling]);

  const run = useCallback(async () => {
    setRequestError(null);
    setStale(false);
    setRunning(true);
    setJob((current) => ({ ...current, status: "running" }));
    startPolling();
    try {
      const response = await fetch(`/api/jobs/${initialJob.id}/run`, { method: "POST" });
      const payload = (await response.json()) as { job?: unknown; error?: string };
      if (payload.job) {
        setJob(JobSchema.parse(payload.job));
        return;
      }
      if (!response.ok) throw new Error(payload.error ?? "The controlled run could not start.");
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : "The controlled run could not start.");
      // Never leave the UI stuck in an optimistic running state.
      const latest = await refresh();
      if (!latest) setJob((current) => ({ ...current, status: initialJob.status }));
    } finally {
      setRunning(false);
      stopPolling();
    }
  }, [initialJob.id, initialJob.status, refresh, startPolling, stopPolling]);

  useEffect(() => {
    if (!autoStart || startedRef.current) return;
    startedRef.current = true;
    void run();
  }, [autoStart, run]);

  const startable = job.status === (kind === "sample" ? "analyzed" : "created");
  const canRetry = job.status === "failed" || stale;
  const showStart = !running && (startable || canRetry);

  return (
    <>
      {job.analysis ? <AnalysisView analysis={job.analysis} /> : null}

      <section className="execution-section">
        <div className="section-heading execution-heading">
          <div>
            <span className="state-kicker">{kind === "sample" ? "Controlled execution" : "Static onboarding review"}</span>
            <h2>{kind === "sample" ? "Verify the onboarding path" : "Review the committed onboarding path"}</h2>
          </div>
          {showStart ? (
            <button className="primary-button" data-testid="start-verification" type="button" onClick={() => void run()}>
              {canRetry ? "Run again" : START_LABEL[kind]} <ArrowIcon className="button-icon" />
            </button>
          ) : (
            <span className={`run-status ${job.status}`} data-testid="run-status">
              {job.status === "running" ? "Verification running" : job.status}
            </span>
          )}
        </div>

        {requestError ? <p className="form-error" role="alert">{requestError}</p> : null}
        {stale ? (
          <div className="runner-failure" role="status">
            <strong>This run was interrupted</strong>
            <p>RepoReady stopped receiving updates for this job, usually because the local server restarted mid-run.</p>
            <span>Select <em>Run again</em> to repeat it from the beginning.</span>
          </div>
        ) : null}

        {job.timeline.length === 0 ? (
          <div className="execution-empty">
            <span className="sample-signal" aria-hidden="true"><span /></span>
            <div>
              <strong>No commands executed yet</strong>
              <p>
                {kind === "sample"
                  ? "RepoReady will use only the fixture's fixed, audited recovery actions."
                  : "RepoReady clones this repository read-only and never executes code from it."}
              </p>
            </div>
          </div>
        ) : (
          <ol className="timeline-list" data-testid="timeline" aria-live="polite" aria-busy={job.status === "running"}>
            {job.timeline.map((event) => (
              <li key={event.id} className={`timeline-event ${event.status}`} data-testid="timeline-event" data-sequence={event.sequence} data-status={event.status}>
                <span className="timeline-marker" aria-hidden="true" />
                <time>{elapsed(event.elapsedMs)}</time>
                <div className="timeline-content">
                  <div>
                    <strong>{event.action}</strong>
                    <span className={`event-status ${event.status}`}>{event.status}</span>
                  </div>
                  <p>{event.output.split(/\r?\n/)[0] || "No command output."}</p>
                  <div className="timeline-meta">
                    {event.classification ? <span className="classification-label">{event.classification.replaceAll("-", " ")}</span> : null}
                    {event.intervention ? <span className="classification-label intervention">bounded recovery</span> : null}
                    <CopyButton value={event.action} label="Copy action" />
                  </div>
                  {event.output ? (
                    <details className="timeline-log">
                      <summary>View bounded output</summary>
                      <pre>{event.output}</pre>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}

        {job.status === "failed" && job.error ? (
          <div className="runner-failure">
            <strong>Verification stopped</strong>
            <p>{job.error}</p>
            <span>
              {job.report
                ? "The readiness report below still explains what RepoReady observed and why it stopped."
                : "No report could be produced for this run."}
            </span>
            <div className="center-state-actions">
              <button className="primary-button" type="button" onClick={() => void run()}>Run again</button>
              <Link className="secondary-button" href="/">Start a different check</Link>
            </div>
          </div>
        ) : null}

        {job.report && job.analysis ? <ReportView report={job.report} analysis={job.analysis} /> : null}
      </section>
    </>
  );
}

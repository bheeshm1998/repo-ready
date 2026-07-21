"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowIcon, GitHubIcon } from "@/components/icons";
import { JobSchema, type RepositorySource } from "@/lib/schemas";

async function submitJob(source: RepositorySource) {
  const response = await fetch("/api/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source }),
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload && "issues" in payload && Array.isArray(payload.issues)
        ? payload.issues[0]
        : "Unable to create an onboarding check.";
    throw new Error(typeof message === "string" ? message : "Unable to create an onboarding check.");
  }
  return JobSchema.parse((payload as { job: unknown }).job);
}

export function JobForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState<"sample" | "github" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create(source: RepositorySource) {
    setPending(source.kind);
    setError(null);
    try {
      const job = await submitJob(source);
      router.push(`/jobs/${job.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create an onboarding check.");
      setPending(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void create({ kind: "github", url: url.trim() });
  }

  return (
    <div className="job-form-card">
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor="repository-url">Public GitHub repository</label>
        <div className="url-control">
          <GitHubIcon className="field-icon" />
          <input
            id="repository-url"
            name="repository-url"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://github.com/owner/repository"
            aria-describedby={error ? "form-error" : "support-note"}
            disabled={pending !== null}
          />
          <button className="primary-button" type="submit" disabled={pending !== null || !url.trim()}>
            <span>{pending === "github" ? "Preparing review…" : "Run onboarding check"}</span>
            <ArrowIcon className="button-icon" />
          </button>
        </div>
        {error ? (
          <p className="form-error" id="form-error" role="alert">{error}</p>
        ) : null}
      </form>

      <div className="or-divider"><span>or use the canonical demo</span></div>

      <button className="sample-button" data-testid="sample-repository-button" type="button" onClick={() => void create({ kind: "sample" })} disabled={pending !== null}>
        <span className="sample-signal" aria-hidden="true"><span /></span>
        <span className="sample-copy">
          <strong>{pending === "sample" ? "Preparing sample…" : "Try sample repository"}</strong>
          <small>Purpose-built Node.js app · executed and health-verified</small>
        </span>
        <ArrowIcon className="button-icon" />
      </button>
    </div>
  );
}

"use client";

import Link from "next/link";

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="center-state">
      <span className="state-kicker">Unexpected error</span>
      <h1>RepoReady hit a problem.</h1>
      <p>Your saved jobs remain on disk. Retry this view or start a new onboarding check.</p>
      {error.digest ? <p className="muted">Reference: {error.digest}</p> : null}
      <div className="center-state-actions">
        <button className="primary-button" type="button" onClick={reset}>Try again</button>
        <Link className="secondary-button" href="/">Back to start</Link>
      </div>
    </main>
  );
}

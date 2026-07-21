"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main className="center-state">
          <span className="state-kicker">Unexpected error</span>
          <h1>RepoReady hit a problem.</h1>
          <p>Your saved jobs remain on disk. Retry this view or return to the landing page.</p>
          <button className="primary-button" onClick={reset}>Try again</button>
        </main>
      </body>
    </html>
  );
}

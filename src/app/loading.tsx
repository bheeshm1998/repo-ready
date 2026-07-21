export default function Loading() {
  return (
    <main className="center-state" aria-live="polite" aria-busy="true">
      <span className="loading-mark" aria-hidden="true" />
      <p>Loading RepoReady…</p>
    </main>
  );
}

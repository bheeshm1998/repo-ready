/**
 * The controlled runner binds fixed host ports (the sample application and its PostgreSQL service),
 * so exactly one verification may execute per RepoReady process. The lock lives on globalThis
 * because Next.js route modules are re-evaluated across dev-server compilations.
 */
const globalState = globalThis as typeof globalThis & {
  repoReadyActiveRun?: { jobId: string; startedAt: number } | null;
};

export type RunLock = { release: () => void };

export function activeRun(): { jobId: string; startedAt: number } | null {
  return globalState.repoReadyActiveRun ?? null;
}

export function acquireRunLock(jobId: string): RunLock | null {
  if (globalState.repoReadyActiveRun) return null;
  globalState.repoReadyActiveRun = { jobId, startedAt: Date.now() };
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      if (globalState.repoReadyActiveRun?.jobId === jobId) globalState.repoReadyActiveRun = null;
    },
  };
}

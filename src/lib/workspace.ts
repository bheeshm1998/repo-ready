import net from "node:net";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const WORKSPACE_ROOT = path.join(os.tmpdir(), "repoready-jobs");

export async function createWorkspace(jobId: string): Promise<string> {
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  const workspace = await mkdtemp(path.join(WORKSPACE_ROOT, `${jobId.slice(0, 8)}-`));
  const resolvedRoot = path.resolve(WORKSPACE_ROOT);
  const resolvedWorkspace = path.resolve(workspace);
  if (!resolvedWorkspace.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Unsafe temporary workspace path.");
  return resolvedWorkspace;
}

/** Deletes a workspace, refusing any path outside RepoReady's own temporary root. */
export async function removeWorkspace(workspace: string | null): Promise<void> {
  if (!workspace) return;
  const resolvedRoot = path.resolve(WORKSPACE_ROOT);
  const resolved = path.resolve(workspace);
  if (!resolved.startsWith(`${resolvedRoot}${path.sep}`)) return;
  await rm(resolved, { recursive: true, force: true });
}

export async function portIsFree(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ host, port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

export type ProbeResult = { ok: boolean; status?: number; body?: string; error?: string };

export async function probe(url: string, timeoutMs = 1_500): Promise<ProbeResult> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    return { ok: response.ok, status: response.status, body: (await response.text()).slice(0, 4_096) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Network request failed." };
  }
}

export function describeProbe(result: ProbeResult): string {
  if (result.ok) return `HTTP ${result.status}`;
  if (result.status !== undefined) return `HTTP ${result.status}`;
  return result.error ?? "no response";
}

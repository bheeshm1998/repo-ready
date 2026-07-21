import { spawn, type ChildProcess } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, copyFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runAllowedCommand, executionEnvironment, redactCommandOutput, type CommandResult } from "@/lib/command-runner";
import { saveJob } from "@/lib/job-store";
import { sampleRepositoryPath } from "@/lib/sample";
import { generateReadinessReport } from "@/lib/report-generator";
import { type Evidence, type Job, type TimelineEvent } from "@/lib/schemas";

const WORKSPACE_ROOT = path.join(os.tmpdir(), "repoready-jobs");

class RunnerFailure extends Error {
  constructor(
    message: string,
    readonly classification: NonNullable<TimelineEvent["classification"]>,
    readonly output = message,
  ) {
    super(message);
  }
}

type RunningApp = {
  child: ChildProcess;
  output: () => string;
  waitForExit: (timeoutMs: number) => Promise<number | null | "timeout">;
};

async function createWorkspace(jobId: string): Promise<string> {
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  const workspace = await mkdtemp(path.join(WORKSPACE_ROOT, `${jobId.slice(0, 8)}-`));
  const resolvedRoot = path.resolve(WORKSPACE_ROOT);
  const resolvedWorkspace = path.resolve(workspace);
  if (!resolvedWorkspace.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Unsafe temporary workspace path.");
  await cp(sampleRepositoryPath(), workspace, { recursive: true, force: false });
  return workspace;
}

async function validateFixedSample(workspace: string): Promise<void> {
  const packageJson = JSON.parse(await readFile(path.join(workspace, "package.json"), "utf8")) as {
    scripts?: Record<string, string>;
  };
  const compose = await readFile(path.join(workspace, "compose.yml"), "utf8");
  if (packageJson.scripts?.dev !== "node src/server.mjs" || packageJson.scripts?.migrate !== "node scripts/migrate.mjs") {
    throw new RunnerFailure("The sample scripts no longer match the controlled allowlist.", "unsupported");
  }
  if (!/^\s{2}postgres:\s*$/m.test(compose) || !/image:\s*postgres:16-alpine\s*$/m.test(compose)) {
    throw new RunnerFailure("The sample Compose service no longer matches the controlled allowlist.", "unsupported");
  }
}

function startApplication(workspace: string): RunningApp {
  let captured = "";
  const child = spawn(process.execPath, [path.join(workspace, "src", "server.mjs")], {
    cwd: workspace,
    env: executionEnvironment(),
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk: Buffer) => {
    if (captured.length < 32 * 1024) captured += chunk.toString("utf8").slice(0, 32 * 1024 - captured.length);
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);

  return {
    child,
    output: () => redactCommandOutput(captured.trim()),
    waitForExit: (timeoutMs) =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve(child.exitCode);
        const timer = setTimeout(() => resolve("timeout"), timeoutMs);
        child.once("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        child.once("error", () => {
          clearTimeout(timer);
          resolve(null);
        });
      }),
  };
}

async function stopApplication(app: RunningApp | null): Promise<void> {
  if (!app || app.child.exitCode !== null) return;
  app.child.kill("SIGTERM");
  if ((await app.waitForExit(3_000)) === "timeout") app.child.kill("SIGKILL");
}

async function probe(url: string, timeoutMs = 1_500): Promise<{ ok: boolean; status?: number; body?: string; error?: string }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: response.ok, status: response.status, body: (await response.text()).slice(0, 4_096) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Network request failed." };
  }
}

async function waitForHealth(): Promise<{ ok: boolean; status?: number; body?: string; error?: string }> {
  let last = await probe("http://127.0.0.1:3001/health");
  for (let attempt = 0; attempt < 30 && !last.ok; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    last = await probe("http://127.0.0.1:3001/health");
  }
  return last;
}

export async function runSampleJob(initialJob: Job): Promise<Job> {
  if (initialJob.source.kind !== "sample" || initialJob.status !== "analyzed") {
    throw new Error("Only an analyzed sample job can enter the controlled runner.");
  }

  const startedAt = Date.now();
  const composeProject = `rr_${initialJob.id.replaceAll("-", "").slice(0, 8)}`;
  let job = await saveJob({ ...initialJob, status: "running", updatedAt: new Date().toISOString(), error: undefined });
  let workspace: string | null = null;
  let app: RunningApp | null = null;
  let composeAttempted = false;

  const record = async (
    event: Omit<TimelineEvent, "id" | "sequence" | "elapsedMs">,
    newEvidence: Evidence[] = [],
  ): Promise<TimelineEvent> => {
    const timelineEvent: TimelineEvent = {
      ...event,
      id: `event-${job.timeline.length + 1}`,
      sequence: job.timeline.length,
      elapsedMs: Date.now() - startedAt,
    };
    job = await saveJob({
      ...job,
      timeline: [...job.timeline, timelineEvent],
      evidence: [...job.evidence, ...newEvidence],
      updatedAt: new Date().toISOString(),
    });
    return timelineEvent;
  };

  const updateEvent = async (id: string, update: Partial<TimelineEvent>) => {
    job = await saveJob({
      ...job,
      timeline: job.timeline.map((event) => (event.id === id ? { ...event, ...update } : event)),
      updatedAt: new Date().toISOString(),
    });
  };

  const requirePassed = (result: CommandResult, message: string, classification: TimelineEvent["classification"]) => {
    if (result.exitCode !== 0 || result.timedOut) throw new RunnerFailure(message, classification ?? "setup-defect", result.output || message);
  };

  try {
    workspace = await createWorkspace(job.id);
    await validateFixedSample(workspace);
    await record({ action: "Prepare isolated sample workspace", status: "passed", output: "Fixture copied to a unique temporary workspace.", evidenceIds: [] });

    const install = await runAllowedCommand("install-dependencies", { cwd: workspace, timeoutMs: 120_000 });
    const installEvidence: Evidence = { id: "run-install", source: "command", reference: "npm ci --ignore-scripts", detail: install.output || `Exited with code ${install.exitCode}.` };
    await record({ action: "npm ci", status: install.exitCode === 0 ? "passed" : "failed", output: install.output, exitCode: install.exitCode, evidenceIds: [installEvidence.id] }, [installEvidence]);
    requirePassed(install, "Locked dependency installation failed.", "setup-defect");

    const firstApp = startApplication(workspace);
    const firstExit = await firstApp.waitForExit(10_000);
    if (firstExit === "timeout") {
      await stopApplication(firstApp);
      throw new RunnerFailure("The documented startup did not expose the expected missing environment failure.", "application-defect", firstApp.output());
    }
    const missingDatabaseEvidence: Evidence = {
      id: "run-missing-database-url",
      source: "command",
      reference: "npm run dev",
      detail: firstApp.output() || `Exited with code ${firstExit}.`,
    };
    await record(
      {
        action: "npm run dev",
        status: "blocked",
        output: firstApp.output(),
        exitCode: typeof firstExit === "number" ? firstExit : null,
        classification: "documentation-gap",
        evidenceIds: [missingDatabaseEvidence.id, "analysis-database-reference"],
      },
      [missingDatabaseEvidence],
    );
    if (!firstApp.output().includes("DATABASE_URL is required")) {
      throw new RunnerFailure("The documented startup failed for an unexpected reason.", "application-defect", firstApp.output());
    }

    await copyFile(path.join(workspace, ".env.example"), path.join(workspace, ".env"));
    const envCopyEvidence: Evidence = { id: "run-env-copy", source: "file", reference: ".env.example → .env", detail: "Copied the repository-provided example without adding or inventing values." };
    await record({ action: "Copy .env.example to .env", status: "recovered", output: envCopyEvidence.detail, classification: "documentation-gap", evidenceIds: [envCopyEvidence.id, "analysis-env-example"] }, [envCopyEvidence]);

    composeAttempted = true;
    const compose = await runAllowedCommand("start-postgres", { cwd: workspace, composeProject, timeoutMs: 180_000 });
    const composeEvidence: Evidence = { id: "run-compose-up", source: "command", reference: "docker compose up -d --wait postgres", detail: compose.output || `Exited with code ${compose.exitCode}.` };
    await record({ action: "docker compose up -d --wait postgres", status: compose.exitCode === 0 ? "recovered" : "failed", output: compose.output, exitCode: compose.exitCode, classification: compose.exitCode === 0 ? "documentation-gap" : "environment-incompatible", evidenceIds: [composeEvidence.id, "analysis-postgres-service"] }, [composeEvidence]);
    requirePassed(compose, "Docker could not start the declared PostgreSQL service.", "environment-incompatible");

    const migration = await runAllowedCommand("run-migration", { cwd: workspace, timeoutMs: 30_000 });
    const migrationEvidence: Evidence = { id: "run-migration", source: "command", reference: "npm run migrate", detail: migration.output || `Exited with code ${migration.exitCode}.` };
    await record({ action: "npm run migrate", status: migration.exitCode === 0 ? "recovered" : "failed", output: migration.output, exitCode: migration.exitCode, classification: "documentation-gap", evidenceIds: [migrationEvidence.id, "analysis-migration"] }, [migrationEvidence]);
    requirePassed(migration, "The existing migration command failed.", "setup-defect");

    app = startApplication(workspace);
    const startEvidence: Evidence = { id: "run-app-process", source: "process", reference: "npm run dev (retry)", detail: "Started the allowlisted Node.js development process after bounded recovery." };
    job = await saveJob({ ...job, evidence: [...job.evidence, startEvidence] });
    const startEvent = await record({ action: "npm run dev (retry)", status: "running", output: startEvidence.detail, evidenceIds: [startEvidence.id] });

    const documentedProbe = await probe("http://127.0.0.1:3000/health");
    const portEvidence: Evidence = {
      id: "run-port-3000",
      source: "network",
      reference: "GET http://127.0.0.1:3000/health",
      detail: documentedProbe.ok ? `Unexpected HTTP ${documentedProbe.status}.` : `No successful response: ${documentedProbe.error ?? documentedProbe.status}.`,
    };
    await record({ action: "Probe documented port 3000", status: documentedProbe.ok ? "passed" : "failed", output: portEvidence.detail, classification: documentedProbe.ok ? undefined : "documentation-gap", evidenceIds: [portEvidence.id, "analysis-readme-port", "analysis-source-port"] }, [portEvidence]);
    if (documentedProbe.ok) throw new RunnerFailure("Port 3000 unexpectedly responded; the deterministic fixture is not isolated.", "environment-incompatible", portEvidence.detail);

    const health = await waitForHealth();
    if (!health.ok) throw new RunnerFailure("The application did not pass its health check on the detected port.", "application-defect", health.error ?? health.body ?? "Health probe failed.");
    const healthEvidence: Evidence = { id: "run-health-3001", source: "network", reference: "GET http://127.0.0.1:3001/health", detail: `HTTP ${health.status}: ${health.body}` };
    job = await saveJob({ ...job, evidence: [...job.evidence, healthEvidence] });
    await record({ action: "GET /health on inferred port 3001", status: "passed", output: healthEvidence.detail, classification: "documentation-gap", evidenceIds: [healthEvidence.id, "analysis-health"] });
    await updateEvent(startEvent.id, { status: "passed", output: app.output() || "Application process stayed healthy through verification." });

    const optionalEvidence: Evidence = { id: "run-optional-openai-key", source: "network", reference: "GET /health response", detail: health.body?.includes("optional-key-missing") ? "Health is successful while the optional AI feature reports optional-key-missing." : "Health is successful and the optional feature is available." };
    await record({ action: "Evaluate optional OPENAI_API_KEY", status: "info", output: optionalEvidence.detail, classification: "expected-prerequisite", evidenceIds: [optionalEvidence.id, "analysis-optional-ai-key"] }, [optionalEvidence]);

    const report = await generateReadinessReport(job);
    job = await saveJob({ ...job, status: "completed", report, updatedAt: new Date().toISOString(), error: undefined });
  } catch (error) {
    const failure = error instanceof RunnerFailure ? error : new RunnerFailure(error instanceof Error ? error.message : "Execution failed.", "environment-incompatible");
    const failureEvidence: Evidence = { id: `run-failure-${job.timeline.length + 1}`, source: "command", reference: "controlled runner", detail: redactCommandOutput(failure.output) };
    await record({ action: "Execution stopped", status: "failed", output: failure.message, classification: failure.classification, evidenceIds: [failureEvidence.id] }, [failureEvidence]);
    job = await saveJob({ ...job, status: "failed", error: failure.message, updatedAt: new Date().toISOString() });
  } finally {
    await stopApplication(app);
    if (workspace && composeAttempted) {
      try {
        const cleanup = await runAllowedCommand("stop-postgres", { cwd: workspace, composeProject, timeoutMs: 60_000 });
        const cleanupEvidence: Evidence = { id: `run-cleanup-${job.timeline.length + 1}`, source: "command", reference: "docker compose down --volumes", detail: cleanup.output || `Exited with code ${cleanup.exitCode}.` };
        await record({ action: "Clean up execution services", status: cleanup.exitCode === 0 ? "passed" : "failed", output: cleanupEvidence.detail, exitCode: cleanup.exitCode, classification: cleanup.exitCode === 0 ? undefined : "environment-incompatible", evidenceIds: [cleanupEvidence.id] }, [cleanupEvidence]);
      } catch (error) {
        await record({ action: "Clean up execution services", status: "failed", output: error instanceof Error ? error.message : "Cleanup failed.", classification: "environment-incompatible", evidenceIds: [] });
      }
    }
    if (workspace) await rm(workspace, { recursive: true, force: true });
  }

  return job;
}

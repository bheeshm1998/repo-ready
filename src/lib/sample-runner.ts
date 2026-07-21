import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { copyFile, cp, readFile } from "node:fs/promises";
import path from "node:path";
import { selectRecoveryPlan, gptCredentials, type RecoveryPlan } from "@/lib/ai";
import { classifyRunnerFailure } from "@/lib/classification";
import { executionEnvironment, redactCommandOutput, runAllowedCommand, type CommandResult } from "@/lib/command-runner";
import { saveJob } from "@/lib/job-store";
import { generateReadinessReport } from "@/lib/report-generator";
import { sampleRepositoryPath } from "@/lib/sample";
import { createWorkspace, describeProbe, portIsFree, probe, removeWorkspace } from "@/lib/workspace";
import { type Evidence, type FindingCategory, type Job, type TimelineEvent } from "@/lib/schemas";

const APPLICATION_PORT = 3001;
const DOCUMENTED_PORT = 3000;
const DATABASE_HOST_PORT = 55432;
const HEALTH_ATTEMPTS = 40;

type Stage = Parameters<typeof classifyRunnerFailure>[1]["stage"];

class RunnerFailure extends Error {
  constructor(
    message: string,
    readonly category: FindingCategory,
    readonly output = message,
  ) {
    super(message);
  }
}

type RunningApp = {
  child: ChildProcess;
  output: () => string;
  isAlive: () => boolean;
  waitForExit: (timeoutMs: number) => Promise<number | null | "timeout">;
};

async function validateFixedSample(workspace: string): Promise<void> {
  const packageJson = JSON.parse(await readFile(path.join(workspace, "package.json"), "utf8")) as { scripts?: Record<string, string> };
  const compose = await readFile(path.join(workspace, "compose.yml"), "utf8");
  if (packageJson.scripts?.dev !== "node src/server.mjs" || packageJson.scripts?.migrate !== "node scripts/migrate.mjs") {
    throw new RunnerFailure("The sample scripts no longer match the controlled allowlist.", "unsupported");
  }
  if (!/^\s{2}postgres:\s*$/m.test(compose) || !/image:\s*postgres:16-alpine\s*$/m.test(compose)) {
    throw new RunnerFailure("The sample Compose service no longer matches the controlled allowlist.", "unsupported");
  }
}

function startApplication(workspace: string, runToken: string): RunningApp {
  let captured = "";
  const child = spawn(process.execPath, [path.join(workspace, "src", "server.mjs")], {
    cwd: workspace,
    env: executionEnvironment({ REPOREADY_RUN_TOKEN: runToken }),
    shell: false,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const capture = (chunk: Buffer) => {
    if (captured.length < 32 * 1024) captured += chunk.toString("utf8").slice(0, 32 * 1024 - captured.length);
  };
  child.stdout?.on("data", capture);
  child.stderr?.on("data", capture);
  child.once("error", (error) => {
    captured += `\n${error.message}`;
  });

  return {
    child,
    output: () => redactCommandOutput(captured.trim()),
    isAlive: () => child.exitCode === null && child.signalCode === null,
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
  if (!app || !app.isAlive()) return;
  app.child.kill("SIGTERM");
  if ((await app.waitForExit(3_000)) === "timeout") app.child.kill("SIGKILL");
}

type HealthOutcome = {
  ok: boolean;
  status?: number;
  body?: string;
  error?: string;
  tokenMatched: boolean;
  foreignProcess: boolean;
};

/**
 * A port answering is not proof that RepoReady's own process answered. The started application
 * echoes a per-run token, and only a matching token is accepted as verified success.
 */
async function waitForHealth(runToken: string, app: RunningApp): Promise<HealthOutcome> {
  let last = await probe(`http://127.0.0.1:${APPLICATION_PORT}/health`);
  for (let attempt = 0; attempt < HEALTH_ATTEMPTS && !last.ok; attempt += 1) {
    if (!app.isAlive() && attempt > 2) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
    last = await probe(`http://127.0.0.1:${APPLICATION_PORT}/health`);
  }

  let tokenMatched = false;
  if (last.ok && last.body) {
    try {
      const parsed = JSON.parse(last.body) as { runToken?: unknown };
      tokenMatched = parsed.runToken === runToken;
    } catch {
      tokenMatched = false;
    }
  }
  return { ...last, tokenMatched, foreignProcess: last.ok && !tokenMatched };
}

export async function runSampleJob(initialJob: Job): Promise<Job> {
  if (initialJob.source.kind !== "sample" || initialJob.status !== "analyzed") {
    throw new Error("Only an analyzed sample job can enter the controlled runner.");
  }
  const analysis = initialJob.analysis;
  if (!analysis) throw new Error("The sample job is missing its repository analysis.");

  const startedAt = Date.now();
  const runToken = randomUUID();
  const composeProject = `rr_${initialJob.id.replaceAll("-", "").slice(0, 8)}`;
  let job = await saveJob({ ...initialJob, status: "running", updatedAt: new Date().toISOString(), error: undefined, timeline: [], evidence: analysis.evidence });
  let workspace: string | null = null;
  let app: RunningApp | null = null;
  let composeAttempted = false;
  let failure: RunnerFailure | null = null;
  let healthVerified = false;
  let readme: { path: string; content: string } | null = null;

  const begin = async (draft: Omit<TimelineEvent, "id" | "sequence" | "elapsedMs">, newEvidence: Evidence[] = []): Promise<string> => {
    const event: TimelineEvent = { ...draft, id: `event-${job.timeline.length + 1}`, sequence: job.timeline.length, elapsedMs: Date.now() - startedAt };
    job = await saveJob({
      ...job,
      timeline: [...job.timeline, event],
      evidence: [...job.evidence, ...newEvidence.filter((item) => !job.evidence.some((existing) => existing.id === item.id))],
      updatedAt: new Date().toISOString(),
    });
    return event.id;
  };

  const finish = async (id: string, update: Partial<TimelineEvent>, newEvidence: Evidence[] = []) => {
    job = await saveJob({
      ...job,
      timeline: job.timeline.map((event) => (event.id === id ? { ...event, ...update } : event)),
      evidence: [...job.evidence, ...newEvidence.filter((item) => !job.evidence.some((existing) => existing.id === item.id))],
      updatedAt: new Date().toISOString(),
    });
  };

  const requireSuccess = (result: CommandResult, message: string, stage: Stage) => {
    if (result.exitCode === 0 && !result.timedOut) return;
    const detail = result.timedOut ? `${message} The command exceeded its time limit.` : message;
    throw new RunnerFailure(detail, classifyRunnerFailure(new Error(detail), { stage, output: result.output }), result.output || detail);
  };

  try {
    try {
      // --- Workspace -------------------------------------------------------
      const preparing = await begin({ action: "Prepare isolated sample workspace", status: "running", output: "Copying the fixture into a unique temporary directory.", evidenceIds: [], kind: "action" });
      workspace = await createWorkspace(job.id);
      await cp(sampleRepositoryPath(), workspace, { recursive: true, force: false });
      await validateFixedSample(workspace);
      readme = { path: "README.md", content: await readFile(path.join(workspace, "README.md"), "utf8") };
      await finish(preparing, { status: "passed", output: "Fixture copied to a unique temporary workspace." });

      // --- Environment capability checks ----------------------------------
      const capability = await begin({ action: "Check runner capabilities", status: "running", output: "Confirming the ports this verification needs are available.", evidenceIds: [], kind: "probe" });
      const foreignPort3000 = await probe(`http://127.0.0.1:${DOCUMENTED_PORT}/health`);
      const applicationPortFree = await portIsFree(APPLICATION_PORT);
      const databasePortFree = await portIsFree(DATABASE_HOST_PORT);
      const capabilityEvidence: Evidence = {
        id: "run-capability-check",
        source: "network",
        reference: `ports ${APPLICATION_PORT} and ${DATABASE_HOST_PORT}`,
        detail: `Port ${APPLICATION_PORT}: ${applicationPortFree ? "available" : "already in use"}. Port ${DATABASE_HOST_PORT}: ${databasePortFree ? "available" : "already in use"}. Port ${DOCUMENTED_PORT}: ${foreignPort3000.ok ? "answered before startup (unrelated process)" : "not serving"}.`,
      };
      await finish(
        capability,
        {
          status: applicationPortFree && databasePortFree ? "passed" : "failed",
          output: capabilityEvidence.detail,
          classification: applicationPortFree && databasePortFree ? undefined : "environment-incompatible",
          evidenceIds: [capabilityEvidence.id],
        },
        [capabilityEvidence],
      );
      if (!applicationPortFree || !databasePortFree) {
        throw new RunnerFailure(
          `Port ${applicationPortFree ? DATABASE_HOST_PORT : APPLICATION_PORT} is already in use on this machine, so RepoReady cannot start an isolated verification. This is an environment limitation, not a repository defect.`,
          "environment-incompatible",
          capabilityEvidence.detail,
        );
      }

      // --- Bounded plan ----------------------------------------------------
      const plan: RecoveryPlan = await selectRecoveryPlan(analysis.signals, { credentials: gptCredentials() });
      const planEvidence: Evidence = {
        id: "run-recovery-plan",
        source: "process",
        reference: plan.source === "gpt-5.6" ? "GPT-5.6 bounded plan selection" : "evidence-derived plan",
        detail: `${plan.rationale} Selected actions: ${plan.actions.join(" → ")}.${plan.enforced.length > 0 ? ` RepoReady re-inserted ${plan.enforced.join(", ")} because repository evidence proves ${plan.enforced.length === 1 ? "it is" : "they are"} required.` : ""}`,
      };
      await begin(
        {
          action: "Plan bounded recovery actions",
          status: "info",
          output: planEvidence.detail,
          evidenceIds: [planEvidence.id],
          kind: "action",
        },
        [planEvidence],
      );

      // --- Install ---------------------------------------------------------
      const installing = await begin({ action: "npm ci", status: "running", output: "Installing locked dependencies without lifecycle scripts.", evidenceIds: [], kind: "command" });
      const install = await runAllowedCommand("install-dependencies", { cwd: workspace, timeoutMs: 180_000 });
      const installEvidence: Evidence = { id: "run-install", source: "command", reference: "npm ci --ignore-scripts", detail: install.output || `Exited with code ${install.exitCode}.` };
      await finish(installing, { status: install.exitCode === 0 ? "passed" : "failed", output: install.output || `Exited with code ${install.exitCode}.`, exitCode: install.exitCode, evidenceIds: [installEvidence.id] }, [installEvidence]);
      requireSuccess(install, "Locked dependency installation failed.", "install");

      // --- Documented start (expected to expose the missing environment step)
      const attempting = await begin({ action: "npm run dev", status: "running", output: "Following the documented startup command exactly as written.", evidenceIds: [], kind: "command" });
      const firstApp = startApplication(workspace, runToken);
      const firstExit = await firstApp.waitForExit(15_000);
      if (firstExit === "timeout") {
        await stopApplication(firstApp);
        throw new RunnerFailure("The documented startup did not fail or verify within its time limit.", "application-defect", firstApp.output());
      }
      const startEvidence: Evidence = { id: "run-documented-start", source: "command", reference: "npm run dev", detail: firstApp.output() || `Exited with code ${firstExit}.` };
      await finish(
        attempting,
        {
          status: "blocked",
          output: firstApp.output() || `Exited with code ${firstExit}.`,
          exitCode: typeof firstExit === "number" ? firstExit : null,
          classification: "documentation-gap",
          evidenceIds: [startEvidence.id, "analysis-env-reference"],
        },
        [startEvidence],
      );

      // --- Recovery: environment file -------------------------------------
      if (plan.actions.includes("create-env-file")) {
        const copying = await begin({ action: "Copy .env.example to .env", status: "running", output: "Copying the repository-provided example.", evidenceIds: [], kind: "action", intervention: true });
        await copyFile(path.join(workspace, ".env.example"), path.join(workspace, ".env"));
        const envEvidence: Evidence = { id: "run-env-copy", source: "file", reference: ".env.example → .env", detail: "Copied the repository-provided example without adding or inventing values." };
        await finish(copying, { status: "recovered", output: envEvidence.detail, classification: "documentation-gap", evidenceIds: [envEvidence.id, "analysis-env-example"] }, [envEvidence]);
      }

      // --- Recovery: declared services ------------------------------------
      if (plan.actions.includes("start-declared-services")) {
        const starting = await begin({ action: "docker compose up -d --wait postgres", status: "running", output: "Starting only the service the repository already declares.", evidenceIds: [], kind: "command", intervention: true });
        composeAttempted = true;
        const compose = await runAllowedCommand("start-postgres", { cwd: workspace, composeProject, timeoutMs: 240_000 });
        const composeEvidence: Evidence = { id: "run-compose-up", source: "command", reference: "docker compose up -d --wait postgres", detail: compose.output || `Exited with code ${compose.exitCode}.` };
        await finish(
          starting,
          {
            status: compose.exitCode === 0 ? "recovered" : "failed",
            output: compose.output || `Exited with code ${compose.exitCode}.`,
            exitCode: compose.exitCode,
            classification: compose.exitCode === 0 ? "documentation-gap" : "environment-incompatible",
            evidenceIds: [composeEvidence.id, "analysis-services"],
            serviceVerified: compose.exitCode === 0,
          },
          [composeEvidence],
        );
        requireSuccess(compose, "Docker could not start the PostgreSQL service the repository declares.", "services");
      }

      // --- Recovery: migration ---------------------------------------------
      if (plan.actions.includes("run-migration")) {
        const migrating = await begin({ action: "npm run migrate", status: "running", output: "Running the migration script the repository already defines.", evidenceIds: [], kind: "command", intervention: true });
        const migration = await runAllowedCommand("run-migration", { cwd: workspace, timeoutMs: 60_000 });
        const migrationEvidence: Evidence = { id: "run-migration", source: "command", reference: "npm run migrate", detail: migration.output || `Exited with code ${migration.exitCode}.` };
        await finish(
          migrating,
          {
            status: migration.exitCode === 0 ? "recovered" : "failed",
            output: migration.output || `Exited with code ${migration.exitCode}.`,
            exitCode: migration.exitCode,
            classification: migration.exitCode === 0 ? "documentation-gap" : "setup-defect",
            evidenceIds: [migrationEvidence.id, "analysis-migration"],
          },
          [migrationEvidence],
        );
        requireSuccess(migration, "The migration command the repository defines failed.", "migration");
      }

      // --- Retry the application -------------------------------------------
      const retrying = await begin({ action: "npm run dev (retry)", status: "running", output: "Restarting the allowlisted development process after bounded recovery.", evidenceIds: [], kind: "command" });
      app = startApplication(workspace, runToken);

      // --- Verify --------------------------------------------------------
      const health = await waitForHealth(runToken, app);
      if (!app.isAlive() && !health.tokenMatched) {
        await finish(retrying, { status: "failed", output: app.output() || "The application process exited during verification.", exitCode: app.child.exitCode });
        throw new RunnerFailure(
          "The application exited before its health check could pass.",
          classifyRunnerFailure(new Error(app.output()), { stage: "startup", output: app.output() }),
          app.output() || "The application process exited during verification.",
        );
      }
      if (health.foreignProcess) {
        await finish(retrying, { status: "failed", output: app.output() || "Another process is serving the application port." });
        throw new RunnerFailure(
          `Port ${APPLICATION_PORT} is served by a process RepoReady did not start, so no success can be attributed to this repository. This is an environment limitation, not a repository defect.`,
          "environment-incompatible",
          `The health response did not carry this run's token. Body: ${health.body?.slice(0, 200) ?? "none"}`,
        );
      }
      if (!health.ok || !health.tokenMatched) {
        await finish(retrying, { status: "failed", output: app.output() || "The health check did not pass." });
        throw new RunnerFailure(
          "The application did not pass its health check on the detected port.",
          "application-defect",
          health.error ?? health.body ?? "Health probe failed.",
        );
      }

      const healthEvidence: Evidence = {
        id: "run-health",
        source: "network",
        reference: `GET http://127.0.0.1:${APPLICATION_PORT}/health`,
        detail: `HTTP ${health.status}: ${health.body} (run token matched, so this response came from the process RepoReady started)`,
      };
      await finish(retrying, { status: "passed", output: app.output() || "Application process stayed healthy through verification." });
      await begin(
        {
          action: `GET /health on detected port ${APPLICATION_PORT}`,
          status: "passed",
          output: healthEvidence.detail,
          classification: "documentation-gap",
          evidenceIds: [healthEvidence.id, "analysis-health"],
          kind: "probe",
          checkPassed: true,
        },
        [healthEvidence],
      );
      healthVerified = true;

      // --- Documented port, probed only once the application is proven up ---
      if (plan.actions.includes("probe-documented-port")) {
        const documentedProbe = await probe(`http://127.0.0.1:${DOCUMENTED_PORT}/health`);
        const inconclusive = foreignPort3000.ok || documentedProbe.ok;
        const portEvidence: Evidence = inconclusive
          ? {
              id: "run-port-documented-inconclusive",
              source: "network",
              reference: `GET http://127.0.0.1:${DOCUMENTED_PORT}/health`,
              detail: `An unrelated process on this machine answers on port ${DOCUMENTED_PORT}, so the documented port cannot be used as negative evidence. The port mismatch is still proven by repository files.`,
            }
          : {
              id: "run-port-documented",
              source: "network",
              reference: `GET http://127.0.0.1:${DOCUMENTED_PORT}/health`,
              detail: `no successful response: ${describeProbe(documentedProbe)}`,
            };
        await begin(
          {
            action: `Probe documented port ${DOCUMENTED_PORT}`,
            status: inconclusive ? "info" : "failed",
            output: portEvidence.detail,
            classification: inconclusive ? "environment-incompatible" : "documentation-gap",
            evidenceIds: [portEvidence.id, "analysis-readme-port", "analysis-source-port"],
            kind: "probe",
          },
          [portEvidence],
        );
      }

      // --- Optional credential ---------------------------------------------
      const optionalEvidence: Evidence = {
        id: "run-optional-credentials",
        source: "network",
        reference: "GET /health response",
        detail: health.body?.includes("optional-key-missing")
          ? "The core health check succeeds while the optional AI feature reports optional-key-missing."
          : "The core health check succeeds and the optional feature is available.",
      };
      await begin(
        {
          action: "Evaluate optional credentials",
          status: "info",
          output: optionalEvidence.detail,
          classification: "expected-prerequisite",
          evidenceIds: [optionalEvidence.id, "analysis-optional-credential"],
          kind: "probe",
        },
        [optionalEvidence],
      );
    } catch (error) {
      failure =
        error instanceof RunnerFailure
          ? error
          : new RunnerFailure(
              error instanceof Error ? error.message : "Execution failed.",
              classifyRunnerFailure(error, { stage: "workspace" }),
            );
      const failureEvidence: Evidence = {
        id: `run-failure-${job.timeline.length + 1}`,
        source: "command",
        reference: "controlled runner",
        detail: redactCommandOutput(failure.output) || failure.message,
      };
      await begin({ action: "Execution stopped", status: "failed", output: failure.message, classification: failure.category, evidenceIds: [failureEvidence.id], kind: "action" }, [failureEvidence]);
    }

    // --- Cleanup happens before the report so its outcome is part of the record.
    await stopApplication(app);
    if (workspace && composeAttempted) {
      const cleaning = await begin({ action: "Clean up execution services", status: "running", output: "Removing the isolated container, network, and volume.", evidenceIds: [], kind: "command" });
      try {
        const cleanup = await runAllowedCommand("stop-postgres", { cwd: workspace, composeProject, timeoutMs: 90_000 });
        const cleanupEvidence: Evidence = { id: "run-cleanup", source: "command", reference: "docker compose down --volumes", detail: cleanup.output || `Exited with code ${cleanup.exitCode}.` };
        await finish(cleaning, { status: cleanup.exitCode === 0 ? "passed" : "failed", output: cleanupEvidence.detail, exitCode: cleanup.exitCode, classification: cleanup.exitCode === 0 ? undefined : "environment-incompatible", evidenceIds: [cleanupEvidence.id] }, [cleanupEvidence]);
      } catch (error) {
        await finish(cleaning, { status: "failed", output: error instanceof Error ? error.message : "Cleanup failed.", classification: "environment-incompatible" });
      }
    }

    // --- Every terminal path produces a report.
    const report = await generateReadinessReport({
      job,
      verificationMode: "executed",
      readme,
      failureCategory: failure?.category ?? null,
      healthVerified,
    });
    job = await saveJob({
      ...job,
      status: failure ? "failed" : "completed",
      report,
      error: failure?.message,
      updatedAt: new Date().toISOString(),
    });
  } catch (fatal) {
    job = await saveJob({
      ...job,
      status: "failed",
      error: fatal instanceof Error ? fatal.message : "The controlled runner stopped unexpectedly.",
      updatedAt: new Date().toISOString(),
    });
  } finally {
    await removeWorkspace(workspace);
  }

  return job;
}

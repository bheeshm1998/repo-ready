import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";

const OUTPUT_LIMIT = 32 * 1024;

export type AllowedCommand = "install-dependencies" | "start-postgres" | "run-migration" | "stop-postgres";

type CommandContext = {
  cwd: string;
  composeProject?: string;
  timeoutMs?: number;
};

export type CommandResult = {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
  durationMs: number;
};

function safeEnvironment(): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "Path",
    "PATHEXT",
    "SystemRoot",
    "SYSTEMROOT",
    "ComSpec",
    "COMSPEC",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramFiles",
    "ProgramFiles(x86)",
  ];
  return {
    NODE_ENV: process.env.NODE_ENV ?? "production",
    ...Object.fromEntries(allowed.flatMap((key) => (process.env[key] === undefined ? [] : [[key, process.env[key]]]))),
  };
}

function npmCliPath(): string {
  if (process.env.npm_execpath?.endsWith("npm-cli.js")) return process.env.npm_execpath;
  return path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
}

function assertComposeProject(value: string | undefined): string {
  if (!value || !/^rr_[a-f0-9]{8}$/.test(value)) throw new Error("Invalid isolated Compose project name.");
  return value;
}

export function redactCommandOutput(value: string): string {
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_KEY]")
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2")
    .replace(/((?:API_KEY|TOKEN|SECRET|PASSWORD)\s*[=:]\s*)[^\s]+/gi, "$1[REDACTED]");
}

async function commandSpec(command: AllowedCommand, context: CommandContext) {
  if (command === "install-dependencies") {
    const npmCli = npmCliPath();
    await access(npmCli);
    return {
      executable: process.execPath,
      args: [npmCli, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    };
  }
  if (command === "run-migration") {
    return { executable: process.execPath, args: [path.join(context.cwd, "scripts", "migrate.mjs")] };
  }
  const project = assertComposeProject(context.composeProject);
  if (command === "start-postgres") {
    return {
      executable: "docker",
      args: ["compose", "--project-name", project, "-f", "compose.yml", "up", "-d", "--wait", "postgres"],
    };
  }
  return {
    executable: "docker",
    args: ["compose", "--project-name", project, "-f", "compose.yml", "down", "--volumes", "--remove-orphans"],
  };
}

export async function runAllowedCommand(command: AllowedCommand, context: CommandContext): Promise<CommandResult> {
  const spec = await commandSpec(command, context);
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    let output = "";
    let truncated = false;
    let timedOut = false;
    const child = spawn(spec.executable, spec.args, {
      cwd: context.cwd,
      env: safeEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const append = (chunk: Buffer) => {
      if (output.length >= OUTPUT_LIMIT) {
        truncated = true;
        return;
      }
      output += chunk.toString("utf8").slice(0, OUTPUT_LIMIT - output.length);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", reject);

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, context.timeoutMs ?? 30_000);

    child.once("close", (exitCode) => {
      clearTimeout(timeout);
      const suffix = truncated ? "\n[output truncated]" : "";
      resolve({
        exitCode,
        output: redactCommandOutput(`${output.trim()}${suffix}`),
        timedOut,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}

export function executionEnvironment(): NodeJS.ProcessEnv {
  return safeEnvironment();
}

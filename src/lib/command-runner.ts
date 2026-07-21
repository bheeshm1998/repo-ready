import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { parseGitHubRepositoryUrl } from "@/lib/schemas";

const OUTPUT_LIMIT = 32 * 1024;

export type AllowedCommand =
  | "clone-repository"
  | "install-dependencies"
  | "start-postgres"
  | "run-migration"
  | "stop-postgres";

type CommandContext = {
  cwd: string;
  composeProject?: string;
  repositoryUrl?: string;
  targetDirectory?: string;
  timeoutMs?: number;
};

export type CommandResult = {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
  durationMs: number;
};

/** Raised when the executable itself is unavailable, so callers can report an environment limit. */
export class MissingExecutableError extends Error {
  constructor(
    readonly executable: string,
    message: string,
  ) {
    super(message);
    this.name = "MissingExecutableError";
  }
}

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
    "HOME",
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

/**
 * npm is installed beside the node binary on Windows (`<bindir>/node_modules/npm`) but under the
 * install prefix on macOS and Linux (`<prefix>/lib/node_modules/npm`). Probe both, and fall back to
 * the launcher on PATH so RepoReady still installs when it was not started through an npm script.
 */
export function npmCliCandidates(): string[] {
  const binDirectory = path.dirname(process.execPath);
  const candidates: string[] = [];
  if (process.env.npm_execpath?.endsWith("npm-cli.js")) candidates.push(process.env.npm_execpath);
  candidates.push(path.join(binDirectory, "node_modules", "npm", "bin", "npm-cli.js"));
  candidates.push(path.resolve(binDirectory, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"));
  candidates.push(path.resolve(binDirectory, "..", "npm", "bin", "npm-cli.js"));
  return [...new Set(candidates)];
}

async function resolveNpm(): Promise<{ executable: string; leadingArgs: string[] }> {
  for (const candidate of npmCliCandidates()) {
    try {
      await access(candidate);
      return { executable: process.execPath, leadingArgs: [candidate] };
    } catch {
      continue;
    }
  }
  // Windows ships npm beside node, so an exhausted probe there means the installation is broken.
  // Spawning `npm.cmd` without a shell is also rejected by modern Node, so fail with a clear message.
  if (process.platform === "win32") {
    throw new MissingExecutableError("npm", MISSING_EXECUTABLE_HINTS.npm);
  }
  // Last resort on POSIX: the npm launcher resolved from PATH by the OS.
  return { executable: "npm", leadingArgs: [] };
}

function assertComposeProject(value: string | undefined): string {
  if (!value || !/^rr_[a-f0-9]{8}$/.test(value)) throw new Error("Invalid isolated Compose project name.");
  return value;
}

function assertCloneTarget(value: string | undefined): string {
  if (!value || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) throw new Error("Invalid clone target directory.");
  return value;
}

export function redactCommandOutput(value: string): string {
  return value
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_KEY]")
    .replace(/\bgh[opusr]_[A-Za-z0-9]{16,}\b/g, "[REDACTED_TOKEN]")
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2")
    .replace(/(mysql:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2")
    .replace(/(mongodb(?:\+srv)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2")
    .replace(/((?:API_KEY|APIKEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIAL)[A-Z0-9_]*\s*[=:]\s*)(?!\s*$)["']?[^\s"']+["']?/gi, "$1[REDACTED]");
}

async function commandSpec(
  command: AllowedCommand,
  context: CommandContext,
): Promise<{ executable: string; args: string[]; env?: NodeJS.ProcessEnv }> {
  if (command === "clone-repository") {
    const parsed = context.repositoryUrl ? parseGitHubRepositoryUrl(context.repositoryUrl) : null;
    if (!parsed) throw new Error("Only validated public GitHub repository URLs can be cloned.");
    const target = assertCloneTarget(context.targetDirectory);
    return {
      executable: "git",
      args: ["clone", "--depth", "1", "--single-branch", "--no-tags", "--config", "core.longpaths=true", parsed.cloneUrl, target],
      // Never let git prompt for credentials: a private or missing repository must fail fast.
      env: { ...safeEnvironment(), GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GCM_INTERACTIVE: "never", GIT_CONFIG_NOSYSTEM: "1" },
    };
  }
  if (command === "install-dependencies") {
    const npm = await resolveNpm();
    return {
      executable: npm.executable,
      args: [...npm.leadingArgs, "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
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

const MISSING_EXECUTABLE_HINTS: Record<string, string> = {
  docker: "Docker is not available on this machine. RepoReady treats this as an environment limitation, not a repository defect.",
  git: "Git is not available on this machine. RepoReady needs git to clone a public repository for review.",
  npm: "npm could not be located next to this Node.js installation or on PATH.",
  "npm.cmd": "npm could not be located next to this Node.js installation or on PATH.",
};

export async function runAllowedCommand(command: AllowedCommand, context: CommandContext): Promise<CommandResult> {
  const spec = await commandSpec(command, context);
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    let output = "";
    let truncated = false;
    let timedOut = false;
    let settled = false;
    const child = spawn(spec.executable, spec.args, {
      cwd: context.cwd,
      env: spec.env ?? safeEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, context.timeoutMs ?? 30_000);

    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      settle();
    };

    const append = (chunk: Buffer) => {
      if (output.length >= OUTPUT_LIMIT) {
        truncated = true;
        return;
      }
      output += chunk.toString("utf8").slice(0, OUTPUT_LIMIT - output.length);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);

    child.once("error", (error: NodeJS.ErrnoException) => {
      finish(() => {
        if (error.code === "ENOENT") {
          const hint = MISSING_EXECUTABLE_HINTS[spec.executable] ?? `${spec.executable} is not installed or not on PATH.`;
          reject(new MissingExecutableError(spec.executable, hint));
          return;
        }
        reject(error);
      });
    });

    child.once("close", (exitCode) => {
      finish(() => {
        const suffix = truncated ? "\n[output truncated]" : "";
        resolve({
          exitCode,
          output: redactCommandOutput(`${output.trim()}${suffix}`),
          timedOut,
          durationMs: Date.now() - startedAt,
        });
      });
    });
  });
}

export function executionEnvironment(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...safeEnvironment(), ...extra };
}

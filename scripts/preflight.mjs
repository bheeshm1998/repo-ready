import { spawnSync } from "node:child_process";
import net from "node:net";
import { scanForSecrets } from "./check-secrets.mjs";

const checks = [];
const warnings = [];

function record(label, ok, detail) {
  checks.push({ label, ok, detail });
}

function run(executable, args) {
  return spawnSync(executable, args, {
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 10_000,
  });
}

async function portIsAvailable(port) {
  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
record("Node.js", nodeMajor > 20 || (nodeMajor === 20 && nodeMinor >= 9), `v${process.versions.node} (requires >=20.9)`);

const docker = run("docker", ["info", "--format", "{{.ServerVersion}}"]);
record("Docker daemon", docker.status === 0, docker.status === 0 ? `Engine ${docker.stdout.trim()}` : (docker.stderr || docker.error?.message || "unavailable").trim());

const compose = run("docker", ["compose", "version", "--short"]);
record("Docker Compose", compose.status === 0, compose.status === 0 ? `v${compose.stdout.trim()}` : (compose.stderr || compose.error?.message || "unavailable").trim());

const git = run("git", ["--version"]);
record("Git", git.status === 0, git.status === 0 ? git.stdout.trim() : (git.stderr || git.error?.message || "unavailable").trim());

// Required: the sample application port, its PostgreSQL host port, and the RepoReady demo port.
for (const port of [3001, 55432, 3210]) {
  const available = await portIsAvailable(port);
  record(`Port ${port}`, available, available ? "available on 127.0.0.1" : "already in use");
}

// Advisory: port 3000 is only probed as negative evidence. An occupant makes that probe
// inconclusive but never stops a run, so it is a warning rather than a failed check.
if (!(await portIsAvailable(3000))) {
  warnings.push(
    "Port 3000 is in use. RepoReady probes it only to show that the sample's documented port is wrong; the run continues and reports the probe as inconclusive.",
  );
}

let secretFindings = [];
try {
  secretFindings = scanForSecrets();
  record("Credential scan", secretFindings.length === 0, secretFindings.length === 0 ? "no token values found" : `${secretFindings.length} possible secret(s) found`);
} catch (error) {
  record("Credential scan", false, error instanceof Error ? error.message : "scan failed");
}

const configuredOs = process.env.npm_execpath
  ? run(process.execPath, [process.env.npm_execpath, "config", "get", "os"])
  : run(process.platform === "win32" ? "npm.cmd" : "npm", ["config", "get", "os"]);
const npmOs = configuredOs.status === 0 ? configuredOs.stdout.trim() : "";
if (npmOs && npmOs !== "null" && npmOs !== process.platform) {
  warnings.push(`npm is globally configured for '${npmOs}' while this host is '${process.platform}'. If a clean install selects the wrong native package, run npm ci --os=${process.platform} --cpu=${process.arch}.`);
}

for (const check of checks) {
  console.log(`[${check.ok ? "pass" : "fail"}] ${check.label}: ${check.detail}`);
}
for (const warning of warnings) console.warn(`[warn] ${warning}`);
if (secretFindings.length > 0) {
  for (const finding of secretFindings) console.error(`       ${finding.file}: ${finding.label}`);
}

const failed = checks.filter((check) => !check.ok);
if (failed.length > 0) {
  console.error(`\nPreflight failed ${failed.length} required check(s). Resolve them before running the demo.`);
  process.exitCode = 1;
} else {
  console.log("\nRepoReady preflight passed. Run `npm run demo` and open http://127.0.0.1:3210.");
}

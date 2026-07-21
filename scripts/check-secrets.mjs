import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const secretPatterns = [
  { label: "OpenAI-style API token", pattern: /sk-(?:proj-)?[A-Za-z0-9_-]{32,}/g },
  { label: "GitHub-style token", pattern: /gh[opusr]_[A-Za-z0-9]{32,}/g },
];

function repositoryFiles() {
  const output = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: projectRoot, encoding: "utf8", windowsHide: true },
  );
  return output.split("\0").filter(Boolean);
}

function isPlaceholder(value) {
  const normalized = value.replace(/^['"]|['"]$/g, "").trim().toLowerCase();
  return normalized === "" ||
    normalized.startsWith("your-") ||
    normalized.includes("example") ||
    normalized.includes("placeholder") ||
    normalized.includes("replace-me") ||
    normalized.includes("test-only") ||
    /^\$\{[^}]+\}$/.test(normalized);
}

export function scanForSecrets() {
  const findings = [];

  for (const relativePath of repositoryFiles()) {
    const absolutePath = path.join(projectRoot, relativePath);
    // A tracked file can be absent from the working tree (deleted but not yet committed).
    let stats;
    try {
      stats = statSync(absolutePath);
    } catch {
      continue;
    }
    if (!stats.isFile() || stats.size > 2_000_000) continue;

    let buffer;
    try {
      buffer = readFileSync(absolutePath);
    } catch {
      continue;
    }
    if (buffer.includes(0)) continue;
    const content = buffer.toString("utf8");

    for (const { label, pattern } of secretPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(content)) findings.push({ file: relativePath, label });
    }

    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*OPENAI_API_KEY\s*=\s*(.*?)\s*$/);
      if (match && !isPlaceholder(match[1])) {
        findings.push({ file: relativePath, label: "non-placeholder OPENAI_API_KEY assignment" });
      }
    }
  }

  return findings;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const findings = scanForSecrets();
  if (findings.length > 0) {
    console.error("Secret scan failed:");
    for (const finding of findings) console.error(`  - ${finding.file}: ${finding.label}`);
    process.exitCode = 1;
  } else {
    console.log("[pass] No committed or untracked credential values detected.");
  }
}

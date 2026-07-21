import { credentialVariables } from "@/lib/credentials";
import { createUnifiedDiff } from "@/lib/diff";
import type { RepositorySignals } from "@/lib/schemas";

const FENCE_PATTERN = /^\s*(?:```|~~~)/;
const INSTALL_PATTERN = /(?:npm|pnpm|yarn|bun)\s+(?:ci|install|i)\b/i;

/** Indices of lines that sit inside a fenced code block, which prose must never be inserted into. */
function fencedLineIndices(lines: string[]): Set<number> {
  const fenced = new Set<number>();
  let open = false;
  lines.forEach((line, index) => {
    if (FENCE_PATTERN.test(line)) {
      fenced.add(index);
      open = !open;
      return;
    }
    if (open) fenced.add(index);
  });
  return fenced;
}

type PatchInput = {
  readmePath: string;
  readme: string;
  signals: RepositorySignals;
  findingIds: Set<string>;
};

function devCommandPattern(signals: RepositorySignals): RegExp {
  const script = signals.devCommand?.split(/\s+/).at(-1) ?? "dev";
  return new RegExp(`(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?${script}\\b`, "i");
}

function findFence(lines: string[]): { open: number; close: number } | null {
  let open = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (!FENCE_PATTERN.test(lines[index])) continue;
    if (open === -1) {
      open = index;
      continue;
    }
    return { open, close: index };
  }
  return null;
}

function findSetupFence(lines: string[], signals: RepositorySignals): { open: number; close: number } | null {
  let cursor = 0;
  const dev = devCommandPattern(signals);
  while (cursor < lines.length) {
    const fence = findFence(lines.slice(cursor));
    if (!fence) return null;
    const open = fence.open + cursor;
    const close = fence.close + cursor;
    const body = lines.slice(open + 1, close);
    if (body.some((line) => INSTALL_PATTERN.test(line) || dev.test(line))) return { open, close };
    cursor = close + 1;
  }
  return null;
}

function prerequisiteBlock(signals: RepositorySignals): string[] {
  const items: string[] = [];
  if (signals.declaredRuntime) items.push(`- Node.js ${signals.declaredRuntime}`);
  else items.push("- A Node.js LTS release");
  if (signals.services.length > 0) items.push("- Docker with the Compose plugin");
  return ["## Prerequisites", "", ...items, ""];
}

function insertionIndexForPrerequisites(lines: string[]): number {
  const fenced = fencedLineIndices(lines);
  // Skip the title heading: prerequisites belong above the first real section, not above the name.
  const headingIndex = lines.findIndex((line, index) => !fenced.has(index) && /^#{2,3}\s/.test(line));
  return headingIndex === -1 ? lines.length : headingIndex;
}

/**
 * Rewrites onboarding documentation using only corrections that a finding already justified, then
 * emits a git-applicable unified diff. Returns null when nothing evidence-backed needed changing.
 */
export function buildReadmePatch({ readmePath, readme, signals, findingIds }: PatchInput): string | null {
  if (!readme.trim()) return null;
  const original = readme.replace(/\r\n/g, "\n");
  let lines = original.split("\n");

  // 1. Prerequisites (runtime, and Docker when the repository declares services).
  if (findingIds.has("finding-node-version") || findingIds.has("finding-runtime-undeclared")) {
    if (!/^#{1,6}\s+prerequisites/im.test(original)) {
      const at = insertionIndexForPrerequisites(lines);
      lines = [...lines.slice(0, at), ...prerequisiteBlock(signals), ...lines.slice(at)];
    }
  }

  // 2. Missing setup commands, inserted in dependency order inside the documented setup block.
  const additions: string[] = [];
  if (findingIds.has("finding-environment-setup") && signals.envExampleFile) {
    additions.push(`cp ${signals.envExampleFile} .env`);
  }
  if (findingIds.has("finding-services") && signals.services.length > 0) {
    additions.push(`docker compose up -d ${signals.services.map((service) => service.name).join(" ")}`);
  }
  if (findingIds.has("finding-migration") && signals.migrationCommand) {
    additions.push(signals.migrationCommand);
  }

  const fence = findSetupFence(lines, signals);
  if (additions.length > 0 || findingIds.has("finding-install-undocumented")) {
    if (fence) {
      const body = lines.slice(fence.open + 1, fence.close);
      const dev = devCommandPattern(signals);
      const devIndex = body.findIndex((line) => dev.test(line));
      const installIndex = body.findIndex((line) => INSTALL_PATTERN.test(line));
      const missing = additions.filter((command) => !body.some((line) => line.trim() === command));
      let updated = [...body];
      if (installIndex === -1 && signals.installCommand && findingIds.has("finding-install-undocumented")) {
        updated = [signals.installCommand, ...updated];
      }
      const insertAt = devIndex === -1 ? updated.length : updated.findIndex((line) => dev.test(line));
      updated = [...updated.slice(0, insertAt), ...missing, ...updated.slice(insertAt)];
      lines = [...lines.slice(0, fence.open + 1), ...updated, ...lines.slice(fence.close)];
    } else {
      const commands = [signals.installCommand, ...additions, signals.devCommand].filter((value): value is string => Boolean(value));
      if (commands.length > 0) {
        lines = [...lines, "", "## Setup", "", "```bash", ...commands, "```", ""];
      }
    }
  }

  let document = lines.join("\n");

  // 3. Correct a documented port that disagrees with the port the application binds.
  if (findingIds.has("finding-port") && signals.documentedPort !== null && signals.detectedPort !== null) {
    const from = signals.documentedPort;
    const to = signals.detectedPort;
    document = document.replace(new RegExp(`(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0)([:/])${from}\\b`, "g"), `$1$2${to}`);
    document = document.replace(new RegExp(`\\bport\\s+${from}\\b`, "gi"), `port ${to}`);
  }

  // 4. Document the success check so "it started" is not the finish line.
  if (findingIds.has("finding-health-undocumented") && signals.healthPath) {
    const port = signals.detectedPort ?? signals.documentedPort;
    const url = `http://localhost:${port ?? 3000}${signals.healthPath}`;
    if (!document.includes(url)) {
      const verification = ["", "Verify the application with:", "", "```bash", `curl ${url}`, "```"];
      const updated = document.split("\n");
      const fenced = fencedLineIndices(updated);
      const anchorPattern = new RegExp(`http://(?:localhost|127\\.0\\.0\\.1):${port ?? "\\d+"}(?![\\w/])`);
      const anchor = updated.findIndex((line, index) => !fenced.has(index) && anchorPattern.test(line));
      if (anchor !== -1) updated.splice(anchor + 1, 0, ...verification);
      else updated.push(...verification);
      document = updated.join("\n");
    }
  }

  // 5. Make an optional credential unambiguous so it is never read as a broken setup.
  const optionalCredentials = credentialVariables(signals.optionalEnvVariables);
  if (findingIds.has("finding-optional-credentials") && optionalCredentials.length > 0) {
    const sentence = `${optionalCredentials.length > 1 ? "These credentials are" : "This credential is"} optional: the core application${signals.healthPath ? ` and its \`${signals.healthPath}\` check` : ""} run${signals.healthPath ? "" : "s"} without ${optionalCredentials.length > 1 ? "them" : "it"}.`;
    if (!document.includes(sentence)) {
      const updated = document.split("\n");
      const fenced = fencedLineIndices(updated);
      // Only annotate prose. A sentence inserted into a fenced block would corrupt the commands.
      const mention = updated.findIndex((line, index) => !fenced.has(index) && optionalCredentials.some((name) => line.includes(name)));
      if (mention !== -1) {
        updated.splice(mention + 1, 0, sentence);
      } else {
        while (updated.length > 0 && updated[updated.length - 1].trim() === "") updated.pop();
        updated.push("", "## Optional credentials", "", `${optionalCredentials.join(", ")}. ${sentence}`);
      }
      document = updated.join("\n");
    }
  }

  if (!document.endsWith("\n")) document = `${document}\n`;
  return createUnifiedDiff(readmePath, original.endsWith("\n") ? original : `${original}\n`, document);
}

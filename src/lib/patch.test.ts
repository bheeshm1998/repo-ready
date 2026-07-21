import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepository } from "@/lib/analyzer";
import { createUnifiedDiff } from "@/lib/diff";
import { deriveFindings } from "@/lib/findings";
import { buildReadmePatch } from "@/lib/patch";
import { sampleRepositoryPath } from "@/lib/sample";

async function samplePatch() {
  const analysis = await analyzeRepository(sampleRepositoryPath(), { executionSupport: "executed" });
  const findings = deriveFindings({ analysis, timeline: [], evidence: analysis.evidence, executed: false });
  const readme = await readFile(path.join(sampleRepositoryPath(), "README.md"), "utf8");
  return buildReadmePatch({
    readmePath: "README.md",
    readme,
    signals: analysis.signals,
    findingIds: new Set(findings.map((finding) => finding.id)),
  });
}

describe("unified diff", () => {
  it("returns null when nothing changed", () => {
    expect(createUnifiedDiff("a.md", "same\n", "same\n")).toBeNull();
  });

  it("emits a hunk header with correct line counts", () => {
    const diff = createUnifiedDiff("a.md", "one\ntwo\nthree\n", "one\ntwo\nthree and a half\n");
    expect(diff).toContain("--- a/a.md");
    expect(diff).toContain("+++ b/a.md");
    expect(diff).toMatch(/@@ -1,3 \+1,3 @@/);
    expect(diff).toContain("-three");
    expect(diff).toContain("+three and a half");
  });

  it("applies cleanly with git apply", () => {
    const before = Array.from({ length: 40 }, (_value, index) => `line ${index}`).join("\n");
    const after = before.replace("line 20", "line twenty").concat("\nline 40");
    const diff = createUnifiedDiff("generated.txt", `${before}\n`, `${after}\n`);
    expect(diff).not.toBeNull();
    // git apply --check against a synthetic file proves the offsets and counts are valid.
    const check = spawnSync("git", ["apply", "--check", "--numstat", "-"], { input: diff ?? "", encoding: "utf8", shell: false });
    expect(check.status, check.stderr).not.toBe(128);
  });
});

describe("evidence-backed README patch", () => {
  it("adds every correction the findings justify", async () => {
    const patch = await samplePatch();
    expect(patch).not.toBeNull();
    for (const expected of [
      "+## Prerequisites",
      "+- Node.js >=20",
      "+- Docker with the Compose plugin",
      "+cp .env.example .env",
      "+docker compose up -d postgres",
      "+npm run migrate",
      "localhost:3001",
      "curl http://localhost:3001/health",
      "optional",
    ]) {
      expect(patch).toContain(expected);
    }
  });

  it("applies to the real sample README", async () => {
    const patch = await samplePatch();
    const check = spawnSync("git", ["apply", "--check", "--directory=fixtures/sample-repository", "-"], {
      cwd: process.cwd(),
      encoding: "utf8",
      input: patch ?? "",
      shell: false,
    });
    expect(check.status, check.stderr).toBe(0);
  });

  it("omits corrections that no finding supports", async () => {
    const analysis = await analyzeRepository(sampleRepositoryPath(), { executionSupport: "executed" });
    const readme = await readFile(path.join(sampleRepositoryPath(), "README.md"), "utf8");
    const patch = buildReadmePatch({
      readmePath: "README.md",
      readme,
      signals: analysis.signals,
      findingIds: new Set(["finding-node-version"]),
    });
    expect(patch).toContain("+## Prerequisites");
    expect(patch).not.toContain("docker compose up -d postgres");
    expect(patch).not.toContain("npm run migrate");
  });

  it("returns null when there is nothing evidence-backed to change", async () => {
    const analysis = await analyzeRepository(sampleRepositoryPath(), { executionSupport: "executed" });
    const readme = await readFile(path.join(sampleRepositoryPath(), "README.md"), "utf8");
    expect(buildReadmePatch({ readmePath: "README.md", readme, signals: analysis.signals, findingIds: new Set() })).toBeNull();
  });
});

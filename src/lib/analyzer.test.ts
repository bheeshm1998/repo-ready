import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRepository } from "@/lib/analyzer";
import { sampleRepositoryPath } from "@/lib/sample";

async function sampleAnalysis() {
  const analysis = await analyzeRepository(sampleRepositoryPath(), { executionSupport: "executed" });
  return { analysis, facts: new Map(analysis.facts.map((fact) => [fact.label, fact])) };
}

async function scratchRepository(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "repoready-analyzer-"));
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolute = path.join(root, relativePath);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, contents, "utf8");
  }
  return root;
}

describe("bounded repository analyzer", () => {
  it("detects npm from the lockfile", async () => {
    const { facts, analysis } = await sampleAnalysis();
    expect(facts.get("Package manager")).toMatchObject({ value: "npm", provenance: "inferred" });
    expect(analysis.signals.packageManager).toBe("npm");
  });

  it("infers the configured runtime when the documentation omits it", async () => {
    const { facts, analysis } = await sampleAnalysis();
    expect(facts.get("Runtime requirement")).toMatchObject({ value: "Node.js >=20", provenance: "inferred" });
    expect(analysis.signals.runtimeDocumented).toBe(false);
  });

  it("separates required environment variables from optional credentials", async () => {
    const { analysis } = await sampleAnalysis();
    expect(analysis.signals.requiredEnvVariables).toContain("DATABASE_URL");
    expect(analysis.signals.optionalEnvVariables).toContain("OPENAI_API_KEY");
    expect(analysis.signals.envSetupDocumented).toBe(false);
  });

  it("identifies the documented and detected port disagreement", async () => {
    const { facts, analysis } = await sampleAnalysis();
    expect(analysis.signals.documentedPort).toBe(3000);
    expect(analysis.signals.detectedPort).toBe(3001);
    expect(facts.get("Port agreement")).toMatchObject({ value: "Mismatch: README 3000, source 3001", provenance: "missing" });
  });

  it("marks omitted service and migration steps as undocumented", async () => {
    const { analysis } = await sampleAnalysis();
    expect(analysis.signals.services).toEqual([{ name: "postgres", image: "postgres:16-alpine" }]);
    expect(analysis.signals.servicesDocumented).toBe(false);
    expect(analysis.signals.migrationCommand).toBe("npm run migrate");
    expect(analysis.signals.migrationDocumented).toBe(false);
  });

  it("detects the health endpoint and reports it as undocumented", async () => {
    const { analysis } = await sampleAnalysis();
    expect(analysis.signals.healthPath).toBe("/health");
    expect(analysis.signals.healthDocumented).toBe(false);
  });

  it("never emits a credential value in evidence", async () => {
    const { analysis } = await sampleAnalysis();
    const serialized = JSON.stringify(analysis.evidence);
    expect(serialized).not.toContain("POSTGRES_PASSWORD: repoready");
    expect(serialized).not.toContain("repoready:repoready@");
  });

  it("attaches resolvable repository evidence to every fact", async () => {
    const { analysis } = await sampleAnalysis();
    const evidenceIds = new Set(analysis.evidence.map((item) => item.id));
    expect(analysis.facts.every((fact) => fact.evidenceIds.length > 0 && fact.evidenceIds.every((id) => evidenceIds.has(id)))).toBe(true);
    expect(analysis.analyzedFiles).toContain("README.md");
    expect(analysis.analyzedFiles).toContain("compose.yml");
  });

  it("recognises a fully documented repository as having no gaps", async () => {
    const root = await scratchRepository({
      "package.json": JSON.stringify({ name: "tidy", engines: { node: ">=22" }, scripts: { dev: "node index.mjs" }, dependencies: { express: "5.0.0" } }),
      "package-lock.json": "{}",
      "README.md": [
        "# Tidy",
        "",
        "Requires Node.js 22.",
        "",
        "```bash",
        "npm install",
        "npm run dev",
        "```",
        "",
        "Open http://localhost:4000 and check /health.",
      ].join("\n"),
      "index.mjs": "const PORT = 4000;\nif (request.url === '/health') {}\n",
    });
    const analysis = await analyzeRepository(root);
    expect(analysis.signals.runtimeDocumented).toBe(true);
    expect(analysis.signals.installDocumented).toBe(true);
    expect(analysis.signals.devDocumented).toBe(true);
    expect(analysis.signals.documentedPort).toBe(4000);
    expect(analysis.signals.detectedPort).toBe(4000);
    expect(analysis.signals.healthDocumented).toBe(true);
    expect(analysis.signals.services).toEqual([]);
  });

  it("reports an unknown ecosystem instead of guessing", async () => {
    const root = await scratchRepository({ "README.md": "# Rust thing\n\ncargo run\n" });
    const analysis = await analyzeRepository(root);
    expect(analysis.signals.ecosystem).toBe("unknown");
    expect(analysis.signals.packageManager).toBe("unknown");
    expect(analysis.supportNote).toMatch(/limited/i);
  });

  it("parses multiple Compose services with their images and redacts their secrets", async () => {
    const root = await scratchRepository({
      "package.json": JSON.stringify({ name: "multi", scripts: { dev: "node index.mjs" } }),
      "compose.yml": [
        "services:",
        "  db:",
        "    image: postgres:16",
        "    environment:",
        "      POSTGRES_PASSWORD: hunter2",
        "  cache:",
        "    image: redis:7-alpine",
      ].join("\n"),
      "index.mjs": "console.log(process.env.REDIS_URL);",
    });
    const analysis = await analyzeRepository(root);
    expect(analysis.signals.services).toEqual([
      { name: "db", image: "postgres:16" },
      { name: "cache", image: "redis:7-alpine" },
    ]);
    expect(JSON.stringify(analysis.evidence)).not.toContain("hunter2");
  });
});

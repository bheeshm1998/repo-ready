import { describe, expect, it } from "vitest";
import { analyzeRepository } from "@/lib/analyzer";
import { sampleRepositoryPath } from "@/lib/sample";

async function sampleFacts() {
  const analysis = await analyzeRepository(sampleRepositoryPath());
  return { analysis, facts: new Map(analysis.facts.map((fact) => [fact.label, fact])) };
}

describe("bounded repository analyzer", () => {
  it("detects npm from the lockfile", async () => {
    const { facts } = await sampleFacts();
    expect(facts.get("Package manager")).toMatchObject({ value: "npm", provenance: "inferred" });
  });

  it("infers the configured runtime when the README omits it", async () => {
    const { facts } = await sampleFacts();
    expect(facts.get("Runtime requirement")).toMatchObject({ value: "Node.js >=20", provenance: "inferred" });
  });

  it("discovers required and optional environment variables", async () => {
    const { facts } = await sampleFacts();
    expect(facts.get("Environment variables")?.value).toContain("DATABASE_URL");
    expect(facts.get("Environment variables")?.provenance).toBe("missing");
    expect(facts.get("Optional AI credential")).toMatchObject({ value: "OPENAI_API_KEY (optional)", provenance: "documented" });
  });

  it("identifies the documented and detected port disagreement", async () => {
    const { facts } = await sampleFacts();
    expect(facts.get("Documented port")?.value).toBe("3000");
    expect(facts.get("Detected application port")?.value).toBe("3001");
    expect(facts.get("Port agreement")).toMatchObject({ value: "Mismatch: README 3000, source 3001", provenance: "missing" });
  });

  it("marks omitted Compose and migration steps as missing", async () => {
    const { facts } = await sampleFacts();
    expect(facts.get("Required service")?.provenance).toBe("missing");
    expect(facts.get("Migration step")?.provenance).toBe("missing");
  });

  it("attaches resolvable repository evidence to every fact", async () => {
    const { analysis } = await sampleFacts();
    const evidenceIds = new Set(analysis.evidence.map((item) => item.id));
    expect(analysis.facts.every((fact) => fact.evidenceIds.length > 0 && fact.evidenceIds.every((id) => evidenceIds.has(id)))).toBe(true);
    expect(analysis.analyzedFiles).toContain("README.md");
    expect(analysis.analyzedFiles).toContain("compose.yml");
  });
});

import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { RepositoryAnalysisSchema, type Evidence, type RepositoryAnalysis } from "@/lib/schemas";

const MAX_FILE_BYTES = 512 * 1024;
const INSPECTED_FILES = [
  "README.md",
  "CONTRIBUTING.md",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  ".nvmrc",
  ".node-version",
  ".env.example",
  "Dockerfile",
  "docker-compose.yml",
  "compose.yml",
  "Makefile",
  "prisma/schema.prisma",
  "src/server.mjs",
  "src/env.mjs",
  "scripts/migrate.mjs",
] as const;

const PackageJsonSchema = z
  .object({
    name: z.string().optional(),
    engines: z.object({ node: z.string().optional() }).optional(),
    scripts: z.record(z.string(), z.string()).optional(),
    dependencies: z.record(z.string(), z.string()).optional(),
    devDependencies: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

type ReadFiles = Map<string, string>;

async function readInspectedFiles(repositoryPath: string): Promise<ReadFiles> {
  const root = path.resolve(repositoryPath);
  const files = new Map<string, string>();

  for (const relativePath of INSPECTED_FILES) {
    const absolutePath = path.resolve(root, relativePath);
    if (!absolutePath.startsWith(`${root}${path.sep}`)) continue;
    try {
      const metadata = await stat(absolutePath);
      if (!metadata.isFile() || metadata.size > MAX_FILE_BYTES) continue;
      files.set(relativePath, await readFile(absolutePath, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  return files;
}

function compactExcerpt(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 260);
}

export async function analyzeRepository(repositoryPath: string): Promise<RepositoryAnalysis> {
  const files = await readInspectedFiles(repositoryPath);
  const readme = files.get("README.md") ?? "";
  const readmeLower = readme.toLowerCase();
  const packageJson = PackageJsonSchema.parse(JSON.parse(files.get("package.json") ?? "{}"));
  const serverSource = files.get("src/server.mjs") ?? "";
  const envSource = files.get("src/env.mjs") ?? "";
  const migrationSource = files.get("scripts/migrate.mjs") ?? "";
  const envExample = files.get(".env.example") ?? "";
  const compose = files.get("compose.yml") ?? files.get("docker-compose.yml") ?? "";
  const lockfile = files.has("pnpm-lock.yaml")
    ? "pnpm-lock.yaml"
    : files.has("package-lock.json")
      ? "package-lock.json"
      : files.has("yarn.lock")
        ? "yarn.lock"
        : null;
  const packageManager = lockfile === "pnpm-lock.yaml" ? "pnpm" : lockfile === "yarn.lock" ? "yarn" : lockfile ? "npm" : "unknown";
  const runtime = packageJson.engines?.node;
  const envNames = new Set<string>();
  for (const match of envExample.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) envNames.add(match[1]);
  for (const contents of [serverSource, envSource, migrationSource]) {
    for (const match of contents.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) envNames.add(match[1]);
  }
  const documentedPort = readme.match(/localhost:(\d{2,5})/i)?.[1];
  const detectedPort = serverSource.match(/const\s+PORT\s*=\s*(\d{2,5})/)?.[1];
  const healthPath = serverSource.match(/request\.url\s*===\s*["'](\/health[^"']*)["']/)?.[1];
  const hasPostgres = /image:\s*postgres:/i.test(compose);
  const hasMigration = typeof packageJson.scripts?.migrate === "string";
  const hasReadmeMigration = /npm\s+run\s+migrate|pnpm\s+(?:run\s+)?migrate/i.test(readme);
  const hasReadmeDatabaseSetup = /docker\s+compose\s+up|postgres(?:ql)?\s+(?:service|container|database)/i.test(readme);

  const evidence: Evidence[] = [];
  const addEvidence = (id: string, reference: string, detail: string): string => {
    evidence.push({ id, source: "file", reference, detail: compactExcerpt(detail) });
    return id;
  };

  const packageNameEvidence = addEvidence("analysis-package-name", "package.json", `name: ${packageJson.name ?? "not declared"}`);
  const languageEvidence = addEvidence("analysis-language", "package.json", `type: module; entry script: ${packageJson.scripts?.dev ?? "not declared"}`);
  const frameworkEvidence = addEvidence("analysis-framework", "src/server.mjs", serverSource.match(/import http[^\n]*/)?.[0] ?? "No known web framework dependency was declared.");
  const lockEvidence = addEvidence("analysis-package-manager", lockfile ?? "package.json", lockfile ? `${lockfile} is present.` : "No supported lockfile was found.");
  const runtimeEvidence = addEvidence("analysis-runtime", "package.json", `engines.node: ${runtime ?? "not declared"}`);
  const installEvidence = addEvidence("analysis-install-command", "README.md", readme.match(/npm\s+(?:ci|install)|pnpm\s+install/i)?.[0] ?? "No install command found in README.md.");
  const devEvidence = addEvidence("analysis-dev-command", "README.md", readme.match(/(?:npm|pnpm)\s+run\s+dev/i)?.[0] ?? "No development command found in README.md.");
  const serviceEvidence = addEvidence("analysis-postgres-service", files.has("compose.yml") ? "compose.yml" : "docker-compose.yml", hasPostgres ? compose.match(/postgres:[\s\S]{0,220}/i)?.[0] ?? "PostgreSQL service declared." : "No PostgreSQL service declared.");
  const envEvidence = addEvidence("analysis-env-example", ".env.example", `Declared variable names: ${[...envNames].join(", ") || "none"}.`);
  const databaseReadEvidence = addEvidence("analysis-database-reference", "src/server.mjs", serverSource.match(/DATABASE_URL[^\n]*/)?.[0] ?? "DATABASE_URL is not referenced.");
  const migrationEvidence = addEvidence("analysis-migration", "package.json", `scripts.migrate: ${packageJson.scripts?.migrate ?? "not declared"}`);
  const readmePortEvidence = addEvidence("analysis-readme-port", "README.md", readme.match(/http:\/\/localhost:\d+/i)?.[0] ?? "No localhost port documented.");
  const sourcePortEvidence = addEvidence("analysis-source-port", "src/server.mjs", serverSource.match(/const\s+PORT\s*=\s*\d+/)?.[0] ?? "No fixed port detected.");
  const healthEvidence = addEvidence("analysis-health", "src/server.mjs", healthPath ? `The request handler defines ${healthPath}.` : "No /health handler detected.");
  const optionalAiEvidence = addEvidence(
    "analysis-optional-ai-key",
    readme.includes("OPENAI_API_KEY") ? "README.md" : ".env.example",
    readme.includes("OPENAI_API_KEY")
      ? readme.match(/The experimental[^\n]+/)?.[0] ?? "README.md mentions OPENAI_API_KEY."
      : "OPENAI_API_KEY is present in .env.example but is not documented.",
  );

  const facts = [
    { label: "Repository", value: packageJson.name ?? path.basename(repositoryPath), provenance: "documented" as const, evidenceIds: [packageNameEvidence] },
    { label: "Primary language", value: "JavaScript (ES modules)", provenance: "inferred" as const, evidenceIds: [languageEvidence] },
    { label: "Framework", value: "Node.js HTTP server", provenance: "inferred" as const, evidenceIds: [frameworkEvidence] },
    { label: "Package manager", value: packageManager, provenance: packageManager === "unknown" ? ("missing" as const) : ("inferred" as const), evidenceIds: [lockEvidence] },
    { label: "Runtime requirement", value: runtime ? `Node.js ${runtime}` : "Not declared", provenance: runtime && !/node(?:\.js)?\s*(?:v|version|\d)/i.test(readme) ? ("inferred" as const) : runtime ? ("documented" as const) : ("missing" as const), evidenceIds: [runtimeEvidence] },
    { label: "Install command", value: /npm\s+install/i.test(readme) ? "npm install" : "Not documented", provenance: /npm\s+install/i.test(readme) ? ("documented" as const) : ("missing" as const), evidenceIds: [installEvidence] },
    { label: "Development command", value: /npm\s+run\s+dev/i.test(readme) ? "npm run dev" : packageJson.scripts?.dev ?? "Not declared", provenance: /npm\s+run\s+dev/i.test(readme) ? ("documented" as const) : ("missing" as const), evidenceIds: [devEvidence] },
    { label: "Required service", value: hasPostgres ? "PostgreSQL (Compose)" : "None detected", provenance: hasPostgres && !hasReadmeDatabaseSetup ? ("missing" as const) : hasPostgres ? ("documented" as const) : ("inferred" as const), evidenceIds: [serviceEvidence] },
    { label: "Environment variables", value: [...envNames].join(", ") || "None detected", provenance: envNames.has("DATABASE_URL") && !readme.includes("DATABASE_URL") ? ("missing" as const) : ("documented" as const), evidenceIds: [envEvidence, databaseReadEvidence] },
    { label: "Migration step", value: hasMigration ? "npm run migrate" : "None detected", provenance: hasMigration && !hasReadmeMigration ? ("missing" as const) : hasMigration ? ("documented" as const) : ("inferred" as const), evidenceIds: [migrationEvidence] },
    { label: "Documented port", value: documentedPort ?? "Not documented", provenance: documentedPort ? ("documented" as const) : ("missing" as const), evidenceIds: [readmePortEvidence] },
    { label: "Detected application port", value: detectedPort ?? "Not detected", provenance: detectedPort ? ("inferred" as const) : ("missing" as const), evidenceIds: [sourcePortEvidence] },
    { label: "Port agreement", value: documentedPort && detectedPort && documentedPort !== detectedPort ? `Mismatch: README ${documentedPort}, source ${detectedPort}` : "No mismatch detected", provenance: documentedPort && detectedPort && documentedPort !== detectedPort ? ("missing" as const) : ("documented" as const), evidenceIds: [readmePortEvidence, sourcePortEvidence] },
    { label: "Health check", value: healthPath ?? "Not detected", provenance: healthPath && !readmeLower.includes(healthPath.toLowerCase()) ? ("inferred" as const) : healthPath ? ("documented" as const) : ("missing" as const), evidenceIds: [healthEvidence] },
    { label: "Optional AI credential", value: envNames.has("OPENAI_API_KEY") ? "OPENAI_API_KEY (optional)" : "Not detected", provenance: readme.includes("OPENAI_API_KEY") ? ("documented" as const) : envNames.has("OPENAI_API_KEY") ? ("inferred" as const) : ("missing" as const), evidenceIds: [optionalAiEvidence] },
  ];

  return RepositoryAnalysisSchema.parse({
    repositoryName: packageJson.name ?? path.basename(repositoryPath),
    facts,
    evidence,
    analyzedFiles: [...files.keys()],
    supportNote: "Bundled sample: deterministic static analysis is supported; execution uses a controlled allowlist.",
  });
}

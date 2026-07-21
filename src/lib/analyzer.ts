import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { redactCommandOutput } from "@/lib/command-runner";
import {
  RepositoryAnalysisSchema,
  type AnalysisFact,
  type Evidence,
  type RepositoryAnalysis,
  type RepositorySignals,
} from "@/lib/schemas";

const MAX_FILE_BYTES = 512 * 1024;
const MAX_SOURCE_FILES = 300;
const MAX_SOURCE_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_DEPTH = 6;

/** Configuration and documentation files read verbatim when present. */
const INSPECTED_FILES = [
  "README.md",
  "readme.md",
  "README.MD",
  "CONTRIBUTING.md",
  "docs/README.md",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  ".nvmrc",
  ".node-version",
  ".tool-versions",
  ".env.example",
  ".env.sample",
  ".env.template",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "Makefile",
  "Procfile",
  "prisma/schema.prisma",
] as const;

const SOURCE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"]);
const SKIPPED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  "target",
  ".venv",
  "__pycache__",
  ".turbo",
  ".cache",
  "tmp",
]);

const KNOWN_FRAMEWORKS: Array<[string, string]> = [
  ["next", "Next.js"],
  ["nuxt", "Nuxt"],
  ["@remix-run/react", "Remix"],
  ["astro", "Astro"],
  ["@nestjs/core", "NestJS"],
  ["express", "Express"],
  ["fastify", "Fastify"],
  ["koa", "Koa"],
  ["hapi", "hapi"],
  ["@hapi/hapi", "hapi"],
  ["vite", "Vite"],
  ["react", "React"],
];

const HEALTH_PATH_PATTERN = /["'`](\/(?:health|healthz|healthcheck|readyz|livez|ping|status)[a-z0-9/_-]*)["'`]/i;

const PackageJsonSchema = z
  .object({
    name: z.string().optional(),
    engines: z.object({ node: z.string().optional() }).optional(),
    packageManager: z.string().optional(),
    scripts: z.record(z.string(), z.string()).optional(),
    dependencies: z.record(z.string(), z.string()).optional(),
    devDependencies: z.record(z.string(), z.string()).optional(),
  })
  .loose();

type ReadFiles = Map<string, string>;

function withinRoot(root: string, candidate: string): boolean {
  const resolved = path.resolve(candidate);
  return resolved === root || resolved.startsWith(`${root}${path.sep}`);
}

async function readInspectedFiles(root: string): Promise<ReadFiles> {
  const files: ReadFiles = new Map();
  for (const relativePath of INSPECTED_FILES) {
    const absolutePath = path.resolve(root, relativePath);
    if (!withinRoot(root, absolutePath)) continue;
    try {
      const metadata = await stat(absolutePath);
      if (!metadata.isFile() || metadata.size > MAX_FILE_BYTES) continue;
      files.set(relativePath, await readFile(absolutePath, "utf8"));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
    }
  }
  return files;
}

/** Bounded breadth-first walk collecting source files that may reference configuration. */
async function readSourceFiles(root: string): Promise<ReadFiles> {
  const files: ReadFiles = new Map();
  let totalBytes = 0;
  const queue: Array<{ directory: string; depth: number }> = [{ directory: root, depth: 0 }];

  while (queue.length > 0 && files.size < MAX_SOURCE_FILES && totalBytes < MAX_SOURCE_BYTES) {
    const current = queue.shift();
    if (!current || current.depth > MAX_SOURCE_DEPTH) continue;
    let entries;
    try {
      entries = await readdir(current.directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.size >= MAX_SOURCE_FILES || totalBytes >= MAX_SOURCE_BYTES) break;
      const absolutePath = path.join(current.directory, entry.name);
      if (!withinRoot(root, absolutePath)) continue;
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name) || entry.name.startsWith(".")) continue;
        queue.push({ directory: absolutePath, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile() || !SOURCE_EXTENSIONS.has(path.extname(entry.name))) continue;
      try {
        const metadata = await stat(absolutePath);
        if (metadata.size > MAX_FILE_BYTES) continue;
        files.set(path.relative(root, absolutePath).split(path.sep).join("/"), await readFile(absolutePath, "utf8"));
        totalBytes += metadata.size;
      } catch {
        continue;
      }
    }
  }
  return files;
}

function excerpt(value: string, limit = 240): string {
  return redactCommandOutput(value.replace(/\s+/g, " ").trim()).slice(0, limit);
}

function firstMatch(files: ReadFiles, pattern: RegExp): { file: string; match: RegExpMatchArray } | null {
  for (const [file, contents] of files) {
    const match = contents.match(pattern);
    if (match) return { file, match };
  }
  return null;
}

function parseComposeServices(compose: string): Array<{ name: string; image: string }> {
  const services: Array<{ name: string; image: string }> = [];
  const lines = compose.split(/\r?\n/);
  let inServices = false;
  let serviceIndent: number | null = null;
  let currentName: string | null = null;
  let currentImage = "";

  const flush = () => {
    if (currentName) services.push({ name: currentName, image: currentImage || "not declared" });
    currentName = null;
    currentImage = "";
  };

  for (const rawLine of lines) {
    if (/^\s*#/.test(rawLine) || rawLine.trim() === "") continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const line = rawLine.trim();

    if (indent === 0) {
      flush();
      inServices = /^services:\s*$/.test(line);
      serviceIndent = null;
      continue;
    }
    if (!inServices) continue;

    const serviceMatch = line.match(/^([A-Za-z0-9._-]+):\s*$/);
    if (serviceMatch && (serviceIndent === null || indent === serviceIndent)) {
      flush();
      serviceIndent = indent;
      currentName = serviceMatch[1];
      continue;
    }
    const imageMatch = line.match(/^image:\s*["']?([^"'\s]+)["']?\s*$/);
    if (imageMatch && currentName) currentImage = imageMatch[1];
  }
  flush();
  return services;
}

/** RepoReady's own instrumentation is not part of the repository's configuration surface. */
const INSTRUMENTATION_PREFIX = /^REPOREADY_/;

function collectEnvVariables(files: ReadFiles, envExample: string) {
  const declared = new Map<string, string>();
  for (const match of envExample.matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/gm)) {
    declared.set(match[1], match[2].trim());
  }

  const referenced = new Set<string>();
  const optionallyUsed = new Set<string>();
  for (const contents of files.values()) {
    for (const match of contents.matchAll(/process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[["']([A-Za-z_][A-Za-z0-9_]*)["']\])/g)) {
      const name = match[1] ?? match[2];
      if (name) referenced.add(name);
    }
    // A variable consumed through a truthiness guard is treated as optional unless proven required.
    for (const match of contents.matchAll(
      /process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[["']([A-Za-z_][A-Za-z0-9_]*)["']\])\s*(?:\?[^?]|\|\||\?\?|&&)/g,
    )) {
      const name = match[1] ?? match[2];
      if (name) optionallyUsed.add(name);
    }
  }

  const required: string[] = [];
  const optional: string[] = [];
  for (const name of new Set([...declared.keys(), ...referenced])) {
    if (INSTRUMENTATION_PREFIX.test(name)) continue;
    const declaredValue = declared.get(name);
    const hasDefault = declaredValue !== undefined && declaredValue !== "";
    if (hasDefault && referenced.has(name)) {
      required.push(name);
      continue;
    }
    if (optionallyUsed.has(name) || (declaredValue === "" && !referenced.has(name))) {
      optional.push(name);
      continue;
    }
    if (declaredValue === "" && optionallyUsed.has(name)) {
      optional.push(name);
      continue;
    }
    (referenced.has(name) && declared.has(name) ? required : optional).push(name);
  }
  return { required: required.sort(), optional: optional.sort(), declared: [...declared.keys()].sort() };
}

function detectPort(sourceFiles: ReadFiles, compose: string, dockerfile: string): number | null {
  const patterns = [
    /const\s+PORT\s*=\s*(\d{2,5})/,
    /(?:PORT|port)\s*[:=]\s*(?:process\.env\.[A-Z_]+\s*(?:\|\||\?\?)\s*)?(\d{2,5})/,
    /\.listen\(\s*(\d{2,5})/,
  ];
  for (const pattern of patterns) {
    const found = firstMatch(sourceFiles, pattern);
    const value = found?.match[1];
    if (value) return Number(value);
  }
  const composePort = compose.match(/ports:\s*(?:\r?\n\s*-\s*["']?(\d{2,5}):(\d{2,5}))/);
  if (composePort) return Number(composePort[1]);
  const exposed = dockerfile.match(/^EXPOSE\s+(\d{2,5})/m);
  if (exposed) return Number(exposed[1]);
  return null;
}

function readmeCommand(readme: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = readme.match(pattern);
    if (match) return match[0].trim();
  }
  return null;
}

export async function analyzeRepository(
  repositoryPath: string,
  options: { executionSupport?: "executed" | "analysis-only"; supportNote?: string; fallbackName?: string; nameOverride?: string } = {},
): Promise<RepositoryAnalysis> {
  const root = path.resolve(repositoryPath);
  const configFiles = await readInspectedFiles(root);
  const sourceFiles = await readSourceFiles(root);

  const readme = configFiles.get("README.md") ?? configFiles.get("readme.md") ?? configFiles.get("README.MD") ?? configFiles.get("docs/README.md") ?? "";
  const contributing = configFiles.get("CONTRIBUTING.md") ?? "";
  const documentation = `${readme}\n${contributing}`;
  const documentationLower = documentation.toLowerCase();

  let packageJson: z.infer<typeof PackageJsonSchema> = {};
  let packageJsonValid = configFiles.has("package.json");
  if (packageJsonValid) {
    try {
      packageJson = PackageJsonSchema.parse(JSON.parse(configFiles.get("package.json") ?? "{}"));
    } catch {
      packageJsonValid = false;
    }
  }

  const envExample = configFiles.get(".env.example") ?? configFiles.get(".env.sample") ?? configFiles.get(".env.template") ?? "";
  const envExampleFile = configFiles.has(".env.example")
    ? ".env.example"
    : configFiles.has(".env.sample")
      ? ".env.sample"
      : configFiles.has(".env.template")
        ? ".env.template"
        : null;
  const composeFile = (["compose.yml", "compose.yaml", "docker-compose.yml", "docker-compose.yaml"] as const).find((name) => configFiles.has(name)) ?? null;
  const compose = composeFile ? (configFiles.get(composeFile) ?? "") : "";
  const dockerfile = configFiles.get("Dockerfile") ?? "";

  const lockfile = (["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lockb"] as const).find((name) => configFiles.has(name)) ?? null;
  const packageManager: RepositorySignals["packageManager"] =
    packageJson.packageManager?.startsWith("pnpm") || lockfile === "pnpm-lock.yaml"
      ? "pnpm"
      : packageJson.packageManager?.startsWith("yarn") || lockfile === "yarn.lock"
        ? "yarn"
        : lockfile === "bun.lockb"
          ? "bun"
          : lockfile === "package-lock.json" || packageJsonValid
            ? "npm"
            : "unknown";

  const ecosystem: RepositorySignals["ecosystem"] = packageJsonValid ? "node" : "unknown";
  const nvmrc = (configFiles.get(".nvmrc") ?? configFiles.get(".node-version") ?? "").trim();
  const declaredRuntime = packageJson.engines?.node ?? (nvmrc ? nvmrc.replace(/^v/, "") : null);
  const runtimeDocumented = /node(?:\.js)?\s*(?:v(?:ersion)?\s*)?[>=^~]*\s*\d{1,2}/i.test(documentation);

  const scripts = packageJson.scripts ?? {};
  const migrationScript = Object.keys(scripts).find((name) => /^(migrate|migration|db:migrate|prisma:migrate|db:push)$/i.test(name)) ?? null;
  const devScript = scripts.dev ? "dev" : scripts.start ? "start" : scripts.serve ? "serve" : null;
  const runner = packageManager === "unknown" ? "npm" : packageManager;
  // `start` and `test` are lifecycle scripts that do not take the `run` keyword.
  const runScript = (script: string) => (script === "start" || script === "test" ? `${runner} ${script}` : `${runner} run ${script}`);

  const services = compose ? parseComposeServices(compose) : [];
  const env = collectEnvVariables(sourceFiles, envExample);
  const documentedPortMatch = documentation.match(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)[:/](\d{2,5})/i);
  const documentedPort = documentedPortMatch ? Number(documentedPortMatch[1]) : null;
  const detectedPort = detectPort(sourceFiles, compose, dockerfile);
  const healthMatch = firstMatch(sourceFiles, HEALTH_PATH_PATTERN);
  const healthPath = healthMatch?.match[1] ?? null;

  const servicesDocumented =
    services.length === 0 ||
    /docker\s+compose\s+up|docker-compose\s+up|make\s+(?:up|services|db)/i.test(documentation) ||
    services.some((service) => new RegExp(`\\b${service.name}\\b`, "i").test(documentation) && /start|run|up|launch/i.test(documentation));
  const envSetupDocumented =
    env.required.length === 0 ||
    /cp\s+\.env|copy\s+\.env|create\s+(?:a\s+)?\.env|rename\s+\.env|\.env\.example/i.test(documentation) ||
    env.required.every((name) => documentation.includes(name));
  const migrationDocumented =
    migrationScript === null || new RegExp(`(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?${migrationScript}`, "i").test(documentation);
  const healthDocumented = healthPath !== null && documentationLower.includes(healthPath.toLowerCase());

  const signals: RepositorySignals = {
    ecosystem,
    packageManager,
    hasReadme: readme.trim().length > 0,
    declaredRuntime,
    runtimeDocumented,
    installCommand: packageJsonValid ? (packageManager === "npm" ? "npm install" : `${runner} install`) : null,
    installDocumented: /(?:npm|pnpm|yarn|bun)\s+(?:ci|install|i\b)/i.test(documentation),
    devCommand: devScript ? runScript(devScript) : null,
    devDocumented: devScript ? new RegExp(`(?:npm|pnpm|yarn|bun)\\s+(?:run\\s+)?${devScript}\\b`, "i").test(documentation) : false,
    buildCommand: scripts.build ? `${runner} run build` : null,
    testCommand: scripts.test ? `${runner} test` : null,
    migrationCommand: migrationScript ? runScript(migrationScript) : null,
    migrationDocumented,
    services,
    servicesDocumented,
    requiredEnvVariables: env.required,
    optionalEnvVariables: env.optional,
    hasEnvExample: envExampleFile !== null,
    envExampleFile,
    envSetupDocumented,
    documentedPort,
    detectedPort,
    healthPath,
    healthDocumented,
    hasDockerfile: configFiles.has("Dockerfile"),
  };

  const evidence: Evidence[] = [];
  const addEvidence = (id: string, source: Evidence["source"], reference: string, detail: string): string => {
    evidence.push({ id, source, reference, detail: excerpt(detail) || "Not present in the repository." });
    return id;
  };

  const repositoryName = options.nameOverride || packageJson.name?.trim() || options.fallbackName || path.basename(root);
  const frameworkEntry = KNOWN_FRAMEWORKS.find(
    ([dependency]) => packageJson.dependencies?.[dependency] !== undefined || packageJson.devDependencies?.[dependency] !== undefined,
  );
  const framework = frameworkEntry?.[1] ?? (ecosystem === "node" ? "Node.js HTTP server" : "Not detected");

  const packageNameEvidence = addEvidence("analysis-package-name", "file", packageJsonValid ? "package.json" : "repository root", packageJsonValid ? `name: ${packageJson.name ?? "not declared"}` : "No readable package.json was found.");
  const languageEvidence = addEvidence("analysis-language", "file", "package.json", packageJsonValid ? `scripts: ${Object.keys(scripts).join(", ") || "none declared"}` : "No package manifest detected.");
  const frameworkEvidence = addEvidence("analysis-framework", "file", "package.json", frameworkEntry ? `dependency: ${frameworkEntry[0]}` : "No known web framework dependency was declared.");
  const packageManagerEvidence = addEvidence("analysis-package-manager", "file", lockfile ?? "package.json", lockfile ? `${lockfile} is present.` : "No supported lockfile was found.");
  const runtimeEvidence = addEvidence("analysis-runtime", "file", packageJson.engines?.node ? "package.json" : nvmrc ? ".nvmrc" : "package.json", declaredRuntime ? `Declared runtime: ${declaredRuntime}` : "No Node.js version is declared in engines, .nvmrc, or .node-version.");
  const installEvidence = addEvidence("analysis-install-command", "file", "README.md", readmeCommand(documentation, [/(?:npm|pnpm|yarn|bun)\s+(?:ci|install)/i]) ?? "No install command is documented.");
  const devEvidence = addEvidence("analysis-dev-command", "file", "README.md", readmeCommand(documentation, [/(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve)/i]) ?? `No development command is documented; package.json declares ${signals.devCommand ?? "none"}.`);
  const servicesEvidence = addEvidence(
    "analysis-services",
    "file",
    composeFile ?? "docker-compose.yml",
    services.length > 0 ? `Declared services: ${services.map((service) => `${service.name} (${service.image})`).join(", ")}` : "No Compose services are declared.",
  );
  const envExampleEvidence = addEvidence("analysis-env-example", "file", envExampleFile ?? ".env.example", envExampleFile ? `Declared variable names: ${env.declared.join(", ") || "none"}.` : "No environment example file is committed.");
  const envReferenceEvidence = addEvidence(
    "analysis-env-reference",
    "file",
    firstMatch(sourceFiles, /process\.env\.[A-Za-z_][A-Za-z0-9_]*/)?.file ?? "source",
    env.required.length > 0 ? `Source reads required variables: ${env.required.join(", ")}.` : "No required environment variables were detected in source.",
  );
  const migrationEvidence = addEvidence("analysis-migration", "file", "package.json", migrationScript ? `scripts.${migrationScript}: ${scripts[migrationScript]}` : "No migration script is declared.");
  const readmePortEvidence = addEvidence("analysis-readme-port", "file", "README.md", documentedPortMatch?.[0] ?? "No application port is documented.");
  const sourcePortEvidence = addEvidence(
    "analysis-source-port",
    "file",
    firstMatch(sourceFiles, /const\s+PORT\s*=\s*\d{2,5}|\.listen\(\s*\d{2,5}/)?.file ?? composeFile ?? "source",
    detectedPort !== null ? `The application binds port ${detectedPort}.` : "No fixed application port was detected.",
  );
  const healthEvidence = addEvidence("analysis-health", "file", healthMatch?.file ?? "source", healthPath ? `The request handler defines ${healthPath}.` : "No health endpoint was detected.");
  const optionalCredentialEvidence = addEvidence(
    "analysis-optional-credential",
    "file",
    envExampleFile ?? "source",
    env.optional.length > 0 ? `Optional variables detected: ${env.optional.join(", ")}.` : "No optional credentials were detected.",
  );

  const provenance = (documented: boolean, known: boolean): AnalysisFact["provenance"] => (!known ? "missing" : documented ? "documented" : "inferred");

  const facts: AnalysisFact[] = [
    { label: "Repository", value: repositoryName, provenance: packageJson.name ? "documented" : "inferred", evidenceIds: [packageNameEvidence] },
    { label: "Primary language", value: ecosystem === "node" ? "JavaScript / TypeScript" : "Not detected", provenance: ecosystem === "node" ? "inferred" : "missing", evidenceIds: [languageEvidence] },
    { label: "Framework", value: framework, provenance: frameworkEntry ? "inferred" : ecosystem === "node" ? "inferred" : "missing", evidenceIds: [frameworkEvidence] },
    { label: "Package manager", value: packageManager, provenance: packageManager === "unknown" ? "missing" : "inferred", evidenceIds: [packageManagerEvidence] },
    {
      label: "Runtime requirement",
      value: declaredRuntime ? `Node.js ${declaredRuntime}` : "Not declared",
      provenance: provenance(runtimeDocumented, declaredRuntime !== null),
      evidenceIds: [runtimeEvidence],
    },
    {
      label: "Install command",
      value: signals.installDocumented ? (readmeCommand(documentation, [/(?:npm|pnpm|yarn|bun)\s+(?:ci|install)/i]) ?? signals.installCommand ?? "Not documented") : (signals.installCommand ?? "Not documented"),
      provenance: provenance(signals.installDocumented, signals.installCommand !== null),
      evidenceIds: [installEvidence],
    },
    {
      label: "Development command",
      value: signals.devCommand ?? "Not declared",
      provenance: provenance(signals.devDocumented, signals.devCommand !== null),
      evidenceIds: [devEvidence],
    },
    {
      label: "Required service",
      value: services.length > 0 ? services.map((service) => `${service.name} (${service.image})`).join(", ") : "None detected",
      provenance: services.length === 0 ? "inferred" : servicesDocumented ? "documented" : "missing",
      evidenceIds: [servicesEvidence],
    },
    {
      label: "Environment variables",
      value: [...env.required, ...env.optional].join(", ") || "None detected",
      provenance: env.required.length === 0 && env.optional.length === 0 ? "missing" : envSetupDocumented ? "documented" : "missing",
      evidenceIds: [envExampleEvidence, envReferenceEvidence],
    },
    {
      label: "Migration step",
      value: signals.migrationCommand ?? "None detected",
      provenance: migrationScript === null ? "inferred" : migrationDocumented ? "documented" : "missing",
      evidenceIds: [migrationEvidence],
    },
    { label: "Documented port", value: documentedPort !== null ? String(documentedPort) : "Not documented", provenance: documentedPort !== null ? "documented" : "missing", evidenceIds: [readmePortEvidence] },
    { label: "Detected application port", value: detectedPort !== null ? String(detectedPort) : "Not detected", provenance: detectedPort !== null ? "inferred" : "missing", evidenceIds: [sourcePortEvidence] },
    {
      label: "Port agreement",
      value:
        documentedPort !== null && detectedPort !== null && documentedPort !== detectedPort
          ? `Mismatch: README ${documentedPort}, source ${detectedPort}`
          : documentedPort !== null && detectedPort !== null
            ? "No mismatch detected"
            : "Cannot be compared",
      provenance: documentedPort !== null && detectedPort !== null ? (documentedPort === detectedPort ? "documented" : "missing") : "missing",
      evidenceIds: [readmePortEvidence, sourcePortEvidence],
    },
    { label: "Health check", value: healthPath ?? "Not detected", provenance: provenance(healthDocumented, healthPath !== null), evidenceIds: [healthEvidence] },
    {
      label: "Optional credentials",
      value: env.optional.length > 0 ? env.optional.map((name) => `${name} (optional)`).join(", ") : "None detected",
      provenance: env.optional.length === 0 ? "missing" : env.optional.every((name) => documentation.includes(name)) ? "documented" : "inferred",
      evidenceIds: [optionalCredentialEvidence],
    },
  ];

  const executionSupport = options.executionSupport ?? "analysis-only";
  const supportNote =
    options.supportNote ??
    (executionSupport === "executed"
      ? "Bundled sample: static analysis and controlled execution are both supported."
      : ecosystem === "node"
        ? "Static onboarding review only. RepoReady never executes an arbitrary repository, so findings are based on committed files."
        : "No Node.js package manifest was detected. RepoReady's analysis support for this ecosystem is limited.");

  return RepositoryAnalysisSchema.parse({
    repositoryName,
    facts,
    evidence,
    analyzedFiles: [...configFiles.keys(), ...[...sourceFiles.keys()].slice(0, 40)],
    supportNote,
    executionSupport,
    signals,
  });
}

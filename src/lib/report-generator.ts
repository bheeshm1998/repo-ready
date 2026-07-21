import { enhanceReportWithGpt } from "@/lib/ai-enhancement";
import { classifyObstacle } from "@/lib/classification";
import { ReadinessReportSchema, type Evidence, type Finding, type Job, type ReadinessReport } from "@/lib/schemas";

function evidenceFor(job: Job, ...ids: string[]): Evidence[] {
  const byId = new Map(job.evidence.map((item) => [item.id, item]));
  return ids.map((id) => {
    const evidence = byId.get(id);
    if (!evidence) throw new Error(`Report evidence is missing: ${id}`);
    return evidence;
  });
}

function buildFindings(job: Job): Finding[] {
  return [
    {
      id: "finding-node-version",
      title: "State the required Node.js version",
      category: classifyObstacle("missing-onboarding-information"),
      severity: "warning",
      observedFailure: "The README setup steps do not state a Node.js version.",
      rootCause: "Node.js >=20 is declared in package.json but absent from the onboarding instructions.",
      evidence: evidenceFor(job, "analysis-runtime"),
      immediateAction: "Use Node.js 20 or newer before installing dependencies.",
      verificationStep: "Run node --version and confirm the major version is at least 20.",
      permanentFix: "Add Node.js 20+ to the README prerequisites.",
    },
    {
      id: "finding-environment-setup",
      title: "Document creation of the local environment file",
      category: classifyObstacle("missing-onboarding-information"),
      severity: "blocking",
      observedFailure: "The documented development command exited because DATABASE_URL was missing.",
      rootCause: "The repository includes .env.example and reads DATABASE_URL, but the README does not tell a newcomer to create .env.",
      evidence: evidenceFor(job, "run-missing-database-url", "analysis-env-example", "analysis-database-reference"),
      immediateAction: "Copy .env.example to .env without inventing new values.",
      verificationStep: "Run npm run dev and confirm the missing-DATABASE_URL message no longer appears.",
      permanentFix: "Add the environment-file copy step before startup in README.md.",
    },
    {
      id: "finding-compose-startup",
      title: "Document the declared PostgreSQL service",
      category: classifyObstacle("missing-onboarding-information"),
      severity: "blocking",
      observedFailure: "The application requires PostgreSQL, but the README starts only the Node.js process.",
      rootCause: "compose.yml declares a PostgreSQL service that is not mentioned in setup instructions.",
      evidence: evidenceFor(job, "analysis-postgres-service", "run-compose-up"),
      immediateAction: "Start the existing postgres service with Docker Compose.",
      verificationStep: "Run docker compose ps postgres and confirm the service is healthy.",
      permanentFix: "Add docker compose up -d postgres to the documented setup sequence.",
    },
    {
      id: "finding-migration",
      title: "Include the existing migration command",
      category: classifyObstacle("missing-onboarding-information"),
      severity: "blocking",
      observedFailure: "Application startup requires the onboarding_checks table, but the README omits migrations.",
      rootCause: "package.json defines npm run migrate and the migration creates the required table.",
      evidence: evidenceFor(job, "analysis-migration", "run-migration"),
      immediateAction: "Run npm run migrate after PostgreSQL becomes healthy.",
      verificationStep: "Confirm the migration exits 0 and prints that onboarding_checks is ready.",
      permanentFix: "Place npm run migrate between service startup and application startup in README.md.",
    },
    {
      id: "finding-port",
      title: "Correct the documented application port",
      category: classifyObstacle("missing-onboarding-information"),
      severity: "blocking",
      observedFailure: "The documented port 3000 did not respond, while /health on port 3001 returned HTTP 200.",
      rootCause: "README.md names port 3000, but src/server.mjs listens on port 3001.",
      evidence: evidenceFor(job, "analysis-readme-port", "analysis-source-port", "run-port-3000", "run-health-3001"),
      immediateAction: "Open http://localhost:3001 and use http://localhost:3001/health for verification.",
      verificationStep: "GET /health on port 3001 and confirm HTTP 200 with database connected.",
      permanentFix: "Replace port 3000 with 3001 and add the health-check command in README.md.",
    },
    {
      id: "finding-optional-ai-key",
      title: "Keep the OpenAI credential explicitly optional",
      category: classifyObstacle("documented-external-requirement"),
      severity: "info",
      observedFailure: "The optional AI endpoint is unavailable without OPENAI_API_KEY, while core health remains successful.",
      rootCause: "OPENAI_API_KEY gates only /ai-summary; it is not required for the core service or health check.",
      evidence: evidenceFor(job, "analysis-optional-ai-key", "run-optional-openai-key", "run-health-3001"),
      immediateAction: "Provide OPENAI_API_KEY only when testing the optional AI summary endpoint.",
      verificationStep: "Without a key, confirm /health returns HTTP 200 and reports optional-key-missing.",
      permanentFix: "Clarify in README.md that the key is optional and does not block core startup.",
    },
  ];
}

export function deriveMetrics(job: Job) {
  const commandActions = new Set(["npm ci", "npm run dev", "docker compose up -d --wait postgres", "npm run migrate", "npm run dev (retry)"]);
  const commands = job.timeline.filter((event) => commandActions.has(event.action));
  const healthEvent = job.timeline.find((event) => event.action === "GET /health on inferred port 3001" && event.status === "passed");
  const composeVerified = job.timeline.some((event) => event.action === "docker compose up -d --wait postgres" && event.status === "recovered");
  const expectedPrerequisites = new Set(job.timeline.filter((event) => event.classification === "expected-prerequisite").map((event) => event.action));

  return {
    timeToVerifiedStartupMs: healthEvent?.elapsedMs ?? 0,
    commandsAttempted: commands.length,
    failedCommands: commands.filter((event) => event.status === "failed" || event.status === "blocked").length,
    undocumentedInterventions: job.timeline.filter((event) => event.classification === "documentation-gap" && (event.status === "recovered" || event.action === "GET /health on inferred port 3001")).length,
    expectedExternalPrerequisites: expectedPrerequisites.size,
    manualDecisions: job.timeline.filter((event) => /manual decision/i.test(event.action)).length,
    verifiedServices: Number(composeVerified) + Number(Boolean(healthEvent)),
    verificationChecksPassed: Number(Boolean(healthEvent)),
  };
}

export function generateReadmePatch(): string {
  return [
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -2,15 +2,29 @@",
    " ",
    " Acme Tasks is a tiny task service used to demonstrate a straightforward local Node.js workflow.",
    " ",
    "+## Prerequisites",
    "+",
    "+- Node.js 20 or newer",
    "+- Docker with Compose",
    "+",
    " ## Setup",
    " ",
    " ```bash",
    " npm install",
    "+cp .env.example .env",
    "+docker compose up -d postgres",
    "+npm run migrate",
    " npm run dev",
    " ```",
    " ",
    "-Open [http://localhost:3000](http://localhost:3000) after the server starts.",
    "+Open [http://localhost:3001](http://localhost:3001) after the server starts.",
    "+",
    "+Verify the application and database with:",
    "+",
    "+```bash",
    "+curl http://localhost:3001/health",
    "+```",
    " ",
    " ## Optional AI summaries",
    " ",
    "-The experimental `/ai-summary` endpoint uses `OPENAI_API_KEY` when a key is provided. The core task API does not need an OpenAI key.",
    "+The experimental `/ai-summary` endpoint uses `OPENAI_API_KEY` when a key is provided.",
    "+This credential is optional: the core API and `/health` work without it.",
    "",
  ].join("\n");
}

export async function generateReadinessReport(job: Job): Promise<ReadinessReport> {
  if (!job.timeline.some((event) => event.action === "GET /health on inferred port 3001" && event.status === "passed")) {
    throw new Error("A readiness report requires a passing configured health check.");
  }
  const deterministic = ReadinessReportSchema.parse({
    status: "Documentation gap",
    conclusion: "Core application verified after onboarding corrections.",
    qualification: "An OpenAI API key is required only for the optional AI feature.",
    findings: buildFindings(job),
    metrics: deriveMetrics(job),
    readmePatch: generateReadmePatch(),
  });

  const apiKey = process.env.REPOREADY_ENABLE_AI === "true" ? process.env.OPENAI_API_KEY : undefined;
  return enhanceReportWithGpt(deterministic, { apiKey });
}

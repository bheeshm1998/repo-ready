import { credentialVariables, listNames } from "@/lib/credentials";
import type { Evidence, Finding, RepositoryAnalysis, RepositorySignals, TimelineEvent } from "@/lib/schemas";

export type FindingContext = {
  analysis: RepositoryAnalysis;
  timeline: TimelineEvent[];
  evidence: Evidence[];
  executed: boolean;
  /** True only when the run ended early. A failed probe that produced expected evidence is not a stop. */
  stopped?: boolean;
};

type Rule = {
  id: string;
  applies: (signals: RepositorySignals, context: FindingContext) => boolean;
  build: (signals: RepositorySignals, context: FindingContext, resolve: (...ids: string[]) => Evidence[]) => Omit<Finding, "id" | "evidence"> & { evidenceIds: string[] };
};

const SEVERITY_ORDER = { blocking: 0, warning: 1, info: 2 } as const;

function commandOutput(context: FindingContext, evidenceId: string): string | null {
  const record = context.evidence.find((item) => item.id === evidenceId);
  if (!record) return null;
  const firstLine = record.detail.split(/\r?\n/).find((line) => line.trim().length > 0);
  return firstLine ? firstLine.slice(0, 200) : null;
}

const RULES: Rule[] = [
  {
    id: "finding-no-readme",
    applies: (signals) => !signals.hasReadme,
    build: () => ({
      title: "Add onboarding instructions to the repository",
      category: "documentation-gap",
      severity: "blocking",
      observedFailure: "No README with setup instructions was found in the repository root.",
      rootCause: "A newcomer has no committed starting point, so every setup step must be discovered by reading source or asking a maintainer.",
      immediateAction: "Ask a maintainer for the setup sequence and record it while you follow it.",
      verificationStep: "Confirm a README.md exists and that a clean checkout can be started by following it alone.",
      permanentFix: "Add a README.md with prerequisites, install, configuration, and run steps.",
      evidenceIds: ["analysis-package-name"],
    }),
  },
  {
    id: "finding-node-version",
    applies: (signals) => signals.ecosystem === "node" && signals.declaredRuntime !== null && !signals.runtimeDocumented,
    build: (signals) => ({
      title: "State the required Node.js version in the setup instructions",
      category: "documentation-gap",
      severity: "warning",
      observedFailure: "The onboarding instructions do not state which Node.js version to use.",
      rootCause: `Node.js ${signals.declaredRuntime} is declared in the project configuration but absent from the onboarding instructions, so a newcomer can install dependencies on an unsupported runtime.`,
      immediateAction: `Use Node.js ${signals.declaredRuntime} before installing dependencies.`,
      verificationStep: "Run node --version and confirm it satisfies the declared range.",
      permanentFix: `Add "Node.js ${signals.declaredRuntime}" to the README prerequisites.`,
      evidenceIds: ["analysis-runtime"],
    }),
  },
  {
    id: "finding-runtime-undeclared",
    applies: (signals) => signals.ecosystem === "node" && signals.declaredRuntime === null,
    build: () => ({
      title: "Declare a supported Node.js version",
      category: "documentation-gap",
      severity: "warning",
      observedFailure: "No Node.js version is declared in package.json engines, .nvmrc, or .node-version.",
      rootCause: "Without a declared runtime, dependency installation can silently succeed on a version the project does not support.",
      immediateAction: "Ask which Node.js major version the project targets and use it.",
      verificationStep: "Install dependencies and start the application on the chosen version without engine warnings.",
      permanentFix: "Add an engines.node range to package.json and commit a matching .nvmrc.",
      evidenceIds: ["analysis-runtime"],
    }),
  },
  {
    id: "finding-install-undocumented",
    applies: (signals) => signals.installCommand !== null && !signals.installDocumented,
    build: (signals) => ({
      title: "Document how to install dependencies",
      category: "documentation-gap",
      severity: "warning",
      observedFailure: "The onboarding instructions do not contain a dependency-installation command.",
      rootCause: `A ${signals.packageManager} project needs an explicit install step; the correct command for this repository is ${signals.installCommand}.`,
      immediateAction: `Run ${signals.installCommand} in the repository root.`,
      verificationStep: "Confirm the install command exits successfully and creates node_modules.",
      permanentFix: `Add ${signals.installCommand} as the first documented setup step.`,
      evidenceIds: ["analysis-install-command", "analysis-package-manager"],
    }),
  },
  {
    id: "finding-environment-setup",
    applies: (signals) => signals.requiredEnvVariables.length > 0 && !signals.envSetupDocumented,
    build: (signals, context) => {
      const observed = commandOutput(context, "run-documented-start");
      return {
        title: "Document creation of the local environment file",
        category: "documentation-gap",
        severity: "blocking",
        observedFailure: context.executed && observed
          ? `The documented development command exited before serving traffic: ${observed}`
          : `The application reads ${listNames(signals.requiredEnvVariables)} but the instructions never tell a newcomer to create a local environment file.`,
        rootCause: signals.hasEnvExample
          ? `An environment example file is committed and the source reads ${listNames(signals.requiredEnvVariables)}, but the onboarding steps omit copying it.`
          : `The source reads ${listNames(signals.requiredEnvVariables)} and no environment example file is committed.`,
        immediateAction: signals.hasEnvExample
          ? "Copy the committed environment example to .env without inventing new values."
          : `Ask a maintainer for working values for ${listNames(signals.requiredEnvVariables)} and place them in .env.`,
        verificationStep: "Start the application again and confirm the missing-variable error no longer appears.",
        permanentFix: "Add the environment-file step before the startup command in the setup instructions.",
        evidenceIds: ["run-documented-start", "analysis-env-example", "analysis-env-reference"],
      };
    },
  },
  {
    id: "finding-services",
    applies: (signals) => signals.services.length > 0 && !signals.servicesDocumented,
    build: (signals) => {
      const names = signals.services.map((service) => service.name);
      return {
        title: `Document the declared ${listNames(names)} service${names.length > 1 ? "s" : ""}`,
        category: "documentation-gap",
        severity: "blocking",
        observedFailure: `The application depends on ${listNames(names)}, but the setup instructions start only the application process.`,
        rootCause: `A Compose file declares ${signals.services.map((service) => `${service.name} (${service.image})`).join(", ")}, and none of those services are mentioned in the onboarding steps.`,
        immediateAction: `Start the declared service${names.length > 1 ? "s" : ""} with docker compose up -d ${names.join(" ")}.`,
        verificationStep: `Run docker compose ps ${names[0]} and confirm the service is healthy before starting the application.`,
        permanentFix: `Add docker compose up -d ${names.join(" ")} to the documented setup sequence.`,
        evidenceIds: ["analysis-services", "run-compose-up"],
      };
    },
  },
  {
    id: "finding-migration",
    applies: (signals) => signals.migrationCommand !== null && !signals.migrationDocumented,
    build: (signals) => ({
      title: "Include the existing migration command",
      category: "documentation-gap",
      severity: "blocking",
      observedFailure: "The repository defines a migration command that the setup instructions never mention.",
      rootCause: `package.json declares ${signals.migrationCommand}, and the application expects the migrated schema to exist before it starts.`,
      immediateAction: `Run ${signals.migrationCommand} after the database becomes available.`,
      verificationStep: "Confirm the migration command exits successfully and reports the schema is ready.",
      permanentFix: `Place ${signals.migrationCommand} between service startup and application startup in the setup instructions.`,
      evidenceIds: ["analysis-migration", "run-migration"],
    }),
  },
  {
    id: "finding-port",
    applies: (signals) => signals.documentedPort !== null && signals.detectedPort !== null && signals.documentedPort !== signals.detectedPort,
    build: (signals, context) => {
      const probeResult = commandOutput(context, "run-port-documented");
      return {
        title: "Correct the documented application port",
        category: "documentation-gap",
        severity: "blocking",
        observedFailure: context.executed && probeResult
          ? `Port ${signals.documentedPort} did not serve the application (${probeResult}) while port ${signals.detectedPort} did.`
          : `The instructions send a newcomer to port ${signals.documentedPort}, but the application binds port ${signals.detectedPort}.`,
        rootCause: `The onboarding instructions name port ${signals.documentedPort}; the application source binds port ${signals.detectedPort}.`,
        immediateAction: `Open http://localhost:${signals.detectedPort} instead of http://localhost:${signals.documentedPort}.`,
        verificationStep: signals.healthPath
          ? `Request ${signals.healthPath} on port ${signals.detectedPort} and confirm a successful response.`
          : `Confirm the application responds on port ${signals.detectedPort}.`,
        permanentFix: `Replace port ${signals.documentedPort} with ${signals.detectedPort} in the setup instructions.`,
        evidenceIds: ["analysis-readme-port", "analysis-source-port", "run-port-documented", "run-health"],
      };
    },
  },
  {
    id: "finding-port-undocumented",
    applies: (signals) => signals.documentedPort === null && signals.detectedPort !== null,
    build: (signals) => ({
      title: "Document the application port",
      category: "documentation-gap",
      severity: "warning",
      observedFailure: "The setup instructions never state which URL to open after startup.",
      rootCause: `The application binds port ${signals.detectedPort}, but no address appears in the onboarding instructions.`,
      immediateAction: `Open http://localhost:${signals.detectedPort} after the application starts.`,
      verificationStep: `Confirm the application answers on port ${signals.detectedPort}.`,
      permanentFix: `Add http://localhost:${signals.detectedPort} to the setup instructions.`,
      evidenceIds: ["analysis-source-port"],
    }),
  },
  {
    id: "finding-health-undocumented",
    applies: (signals) => signals.healthPath !== null && !signals.healthDocumented,
    build: (signals) => ({
      title: "Document the existing health endpoint as the success check",
      category: "documentation-gap",
      severity: "info",
      observedFailure: "The instructions do not define how a newcomer confirms the setup actually worked.",
      rootCause: `The application already exposes ${signals.healthPath}, which is a reliable success check, but it is undocumented.`,
      immediateAction: `Request ${signals.healthPath} after startup and confirm a successful response.`,
      verificationStep: `Confirm ${signals.healthPath} returns HTTP 200.`,
      permanentFix: `Document ${signals.healthPath} as the verification step for a completed setup.`,
      evidenceIds: ["analysis-health"],
    }),
  },
  {
    id: "finding-optional-credentials",
    applies: (signals) => credentialVariables(signals.optionalEnvVariables).length > 0,
    build: (signals, context) => {
      const credentials = credentialVariables(signals.optionalEnvVariables);
      const names = listNames(credentials);
      const healthObserved = commandOutput(context, "run-optional-credentials");
      return {
        title: `Keep ${names} explicitly optional`,
        category: "expected-prerequisite",
        severity: "info",
        observedFailure: context.executed && healthObserved
          ? healthObserved
          : `${names} ${credentials.length === 1 ? "is" : "are"} read through a fallback or guard, so ${credentials.length === 1 ? "it does" : "they do"} not block the core startup path.`,
        rootCause: context.executed
          ? `${names} gate${credentials.length === 1 ? "s" : ""} an optional feature and the verified success check passed without ${credentials.length === 1 ? "it" : "them"}. Treating an optional credential as required would turn a legitimate external prerequisite into an apparent setup failure.`
          : `The source reads ${names} defensively rather than requiring ${credentials.length === 1 ? "it" : "them"} at startup. RepoReady did not execute this repository, so this is a documentation observation rather than a verified behaviour.`,
        immediateAction: `Provide ${names} only when you need the feature ${credentials.length === 1 ? "it enables" : "they enable"}.`,
        verificationStep: context.executed
          ? "Confirm the core success check still passes with the credential absent."
          : "Start the application without the credential and confirm the core paths still work.",
        permanentFix: `State in the README that ${names} ${credentials.length === 1 ? "is" : "are"} optional and ${credentials.length === 1 ? "does" : "do"} not block core startup.`,
        evidenceIds: ["analysis-optional-credential", "run-optional-credentials", "run-health"],
      };
    },
  },
];

/** Turns a terminal runner failure into a finding so a stopped run still explains itself. */
function failureFinding(context: FindingContext, resolve: (...ids: string[]) => Evidence[]): Finding | null {
  if (!context.stopped) return null;
  const failed = [...context.timeline].reverse().find((event) => event.status === "failed" && event.classification);
  if (!failed) return null;
  const evidence = resolve(...failed.evidenceIds);
  if (evidence.length === 0) return null;
  const category = failed.classification ?? "environment-incompatible";
  const environmental = category === "environment-incompatible" || category === "permission-required";

  return {
    id: "finding-execution-stopped",
    title: environmental ? "This runner could not provide a required capability" : `Verification stopped at: ${failed.action}`,
    category,
    severity: "blocking",
    observedFailure: `${failed.action} did not complete${failed.exitCode !== null && failed.exitCode !== undefined ? ` (exit code ${failed.exitCode})` : ""}. ${failed.output}`.trim(),
    rootCause: environmental
      ? "The obstacle is a limitation of the machine running the verification, not evidence of a repository defect. RepoReady reports it as an environment limitation."
      : "The documented setup sequence failed at this step, so RepoReady stopped before claiming any success.",
    evidence,
    immediateAction: environmental
      ? "Resolve the environment limitation described above and run the verification again."
      : "Reproduce this step locally and compare its output with the documented expectation.",
    verificationStep: "Re-run the verification and confirm this step completes before the success check.",
    permanentFix: environmental ? undefined : "Correct the failing step, or document the prerequisite it depends on.",
  };
}

export function deriveFindings(context: FindingContext): Finding[] {
  const pool = new Map(context.evidence.map((item) => [item.id, item]));
  const resolve = (...ids: string[]): Evidence[] => {
    const seen = new Set<string>();
    return ids.flatMap((id) => {
      const record = pool.get(id);
      if (!record || seen.has(id)) return [];
      seen.add(id);
      return [record];
    });
  };

  const signals = context.analysis.signals;
  const findings: Finding[] = [];

  for (const rule of RULES) {
    if (!rule.applies(signals, context)) continue;
    const draft = rule.build(signals, context, resolve);
    const evidence = resolve(...draft.evidenceIds);
    // Evidence before claims: a rule with no surviving evidence record is dropped entirely.
    if (evidence.length === 0) continue;
    const { evidenceIds: _ignored, ...rest } = draft;
    void _ignored;
    findings.push({ id: rule.id, ...rest, evidence });
  }

  const failure = failureFinding(context, resolve);
  if (failure) findings.push(failure);

  if (signals.ecosystem === "unknown") {
    const evidence = resolve("analysis-package-name", "analysis-package-manager");
    if (evidence.length > 0) {
      findings.push({
        id: "finding-unsupported-ecosystem",
        title: "RepoReady's execution support does not cover this repository",
        category: "unsupported",
        severity: "warning",
        observedFailure: "No Node.js package manifest was detected, so RepoReady could not reason about install, run, or verification commands.",
        rootCause: "The MVP analyser understands Node.js projects. Other ecosystems are reported honestly rather than guessed at.",
        evidence,
        immediateAction: "Treat this review as partial and confirm the setup steps manually.",
        verificationStep: "Follow the repository's own instructions and record which steps were missing.",
      });
    }
  }

  return findings.sort((left, right) => SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity]);
}

import { MissingExecutableError } from "@/lib/command-runner";
import type { FindingCategory, ReadinessStatus } from "@/lib/schemas";

export type ObstacleSignal =
  | "documented-external-requirement"
  | "missing-onboarding-information"
  | "runner-capability-missing"
  | "access-denied"
  | "documented-setup-command-failed"
  | "health-check-failed"
  | "unsupported-ecosystem";

const SIGNAL_CATEGORIES: Record<ObstacleSignal, FindingCategory> = {
  "documented-external-requirement": "expected-prerequisite",
  "missing-onboarding-information": "documentation-gap",
  "runner-capability-missing": "environment-incompatible",
  "access-denied": "permission-required",
  "documented-setup-command-failed": "setup-defect",
  "health-check-failed": "application-defect",
  "unsupported-ecosystem": "unsupported",
};

export function classifyObstacle(signal: ObstacleSignal): FindingCategory {
  return SIGNAL_CATEGORIES[signal];
}

const ENVIRONMENT_PATTERNS: RegExp[] = [
  /\bEADDRINUSE\b|address already in use|port .* (?:is )?(?:already )?in use/i,
  /cannot connect to the docker daemon|docker daemon is not running|is the docker daemon running/i,
  /\bENOSPC\b|no space left on device/i,
  /\bEAI_AGAIN\b|\bENOTFOUND\b|\bECONNREFUSED\b.*registry|network is unreachable|getaddrinfo/i,
  /\bETIMEDOUT\b|timed out/i,
  /pull access denied|toomanyrequests|rate limit/i,
];

const PERMISSION_PATTERNS: RegExp[] = [
  /\bEACCES\b|permission denied|operation not permitted/i,
  /authentication failed|could not read username|terminal prompts disabled|repository not found/i,
  /\b401\b|\b403\b|unauthorized|forbidden/i,
];

/**
 * Maps a real runner failure onto the specification's obstacle categories. The distinction that
 * matters for the product is environment limitation versus repository defect, so unknown failures
 * are never silently promoted to "setup-defect".
 */
export function classifyRunnerFailure(
  error: unknown,
  context: { stage: "clone" | "install" | "services" | "migration" | "startup" | "verification" | "workspace"; output?: string },
): FindingCategory {
  if (error instanceof MissingExecutableError) return "environment-incompatible";

  const text = `${error instanceof Error ? error.message : String(error ?? "")}\n${context.output ?? ""}`;
  if (PERMISSION_PATTERNS.some((pattern) => pattern.test(text))) return "permission-required";
  if (ENVIRONMENT_PATTERNS.some((pattern) => pattern.test(text))) return "environment-incompatible";

  switch (context.stage) {
    case "clone":
      return "environment-incompatible";
    case "workspace":
      return "environment-incompatible";
    case "services":
      return "environment-incompatible";
    case "install":
    case "migration":
      return "setup-defect";
    case "startup":
    case "verification":
      return "application-defect";
    default:
      return "environment-incompatible";
  }
}

const FAILURE_STATUSES: Record<FindingCategory, ReadinessStatus> = {
  "expected-prerequisite": "Ready with prerequisites",
  "documentation-gap": "Documentation gap",
  "environment-incompatible": "Environment incompatible",
  "permission-required": "Action required",
  "setup-defect": "Setup defect",
  "application-defect": "Application defect",
  unsupported: "Execution unsupported",
};

export function statusForFailure(category: FindingCategory): ReadinessStatus {
  return FAILURE_STATUSES[category];
}

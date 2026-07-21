export type ObstacleSignal =
  | "documented-external-requirement"
  | "missing-onboarding-information"
  | "runner-capability-missing"
  | "access-denied"
  | "documented-setup-command-failed"
  | "health-check-failed"
  | "unsupported-ecosystem";

export type FindingCategory =
  | "expected-prerequisite"
  | "documentation-gap"
  | "environment-incompatible"
  | "permission-required"
  | "setup-defect"
  | "application-defect"
  | "unsupported";

const classifications: Record<ObstacleSignal, FindingCategory> = {
  "documented-external-requirement": "expected-prerequisite",
  "missing-onboarding-information": "documentation-gap",
  "runner-capability-missing": "environment-incompatible",
  "access-denied": "permission-required",
  "documented-setup-command-failed": "setup-defect",
  "health-check-failed": "application-defect",
  "unsupported-ecosystem": "unsupported",
};

export function classifyObstacle(signal: ObstacleSignal): FindingCategory {
  return classifications[signal];
}

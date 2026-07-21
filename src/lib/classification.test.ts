import { describe, expect, it } from "vitest";
import { classifyObstacle, type ObstacleSignal } from "@/lib/classification";

describe("obstacle classification", () => {
  it.each<[ObstacleSignal, string]>([
    ["documented-external-requirement", "expected-prerequisite"],
    ["missing-onboarding-information", "documentation-gap"],
    ["runner-capability-missing", "environment-incompatible"],
    ["access-denied", "permission-required"],
    ["documented-setup-command-failed", "setup-defect"],
    ["health-check-failed", "application-defect"],
    ["unsupported-ecosystem", "unsupported"],
  ])("maps %s to %s", (signal, category) => {
    expect(classifyObstacle(signal)).toBe(category);
  });
});

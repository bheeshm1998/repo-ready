import { describe, expect, it } from "vitest";
import { classifyObstacle, classifyRunnerFailure, statusForFailure, type ObstacleSignal } from "@/lib/classification";
import { MissingExecutableError } from "@/lib/command-runner";
import type { FindingCategory } from "@/lib/schemas";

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

describe("runner failure classification", () => {
  it("treats a missing executable as an environment limitation", () => {
    expect(classifyRunnerFailure(new MissingExecutableError("docker", "Docker is not available."), { stage: "services" })).toBe("environment-incompatible");
  });

  it.each([
    ["listen EADDRINUSE: address already in use 127.0.0.1:3001", "environment-incompatible"],
    ["Cannot connect to the Docker daemon at unix:///var/run/docker.sock", "environment-incompatible"],
    ["npm ERR! network getaddrinfo EAI_AGAIN registry.npmjs.org", "environment-incompatible"],
    ["fatal: could not read Username for 'https://github.com': terminal prompts disabled", "permission-required"],
    ["Error: EACCES: permission denied, open '/etc/hosts'", "permission-required"],
  ])("classifies %s", (output, expected) => {
    expect(classifyRunnerFailure(new Error(output), { stage: "install", output })).toBe(expected);
  });

  it("does not promote an unknown install failure past setup-defect", () => {
    expect(classifyRunnerFailure(new Error("npm ERR! missing script: build"), { stage: "install" })).toBe("setup-defect");
  });

  it("classifies an unexplained startup failure as an application defect", () => {
    expect(classifyRunnerFailure(new Error("exited with code 1"), { stage: "startup" })).toBe("application-defect");
  });

  it("maps every category onto a specification readiness status", () => {
    const categories: FindingCategory[] = [
      "expected-prerequisite",
      "documentation-gap",
      "environment-incompatible",
      "permission-required",
      "setup-defect",
      "application-defect",
      "unsupported",
    ];
    expect(categories.map(statusForFailure)).toEqual([
      "Ready with prerequisites",
      "Documentation gap",
      "Environment incompatible",
      "Action required",
      "Setup defect",
      "Application defect",
      "Execution unsupported",
    ]);
  });
});

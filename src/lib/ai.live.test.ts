import { describe, expect, it } from "vitest";
import { checkGptAvailability, enhanceReportWithGpt, gptCredentials, selectRecoveryPlan } from "@/lib/ai";
import { ReadinessReportSchema, RepositorySignalsSchema } from "@/lib/schemas";

/**
 * Proves the GPT-5.6 integration works against the real Responses API. An integration that has
 * never been executed is not an integration, so this runs as its own gate: `npm run verify:ai`.
 */
const credentials = gptCredentials();
const describeLive = credentials ? describe : describe.skip;

const signals = RepositorySignalsSchema.parse({
  ecosystem: "node",
  packageManager: "npm",
  hasReadme: true,
  declaredRuntime: ">=20",
  hasEnvExample: true,
  envExampleFile: ".env.example",
  requiredEnvVariables: ["DATABASE_URL"],
  optionalEnvVariables: ["OPENAI_API_KEY"],
  services: [{ name: "postgres", image: "postgres:16-alpine" }],
  migrationCommand: "npm run migrate",
  documentedPort: 3000,
  detectedPort: 3001,
  healthPath: "/health",
});

const report = ReadinessReportSchema.parse({
  status: "Documentation gap",
  conclusion: "Core application verified after 4 onboarding corrections.",
  qualification: "OPENAI_API_KEY is an optional external requirement, not a setup defect.",
  findings: [
    {
      id: "finding-environment-setup",
      title: "Document creation of the local environment file",
      category: "documentation-gap",
      severity: "blocking",
      observedFailure: "The documented development command exited: Startup blocked: DATABASE_URL is required.",
      rootCause: "An environment example file is committed and the source reads DATABASE_URL, but the onboarding steps omit copying it.",
      evidence: [{ id: "run-documented-start", source: "command", reference: "npm run dev", detail: "Startup blocked: DATABASE_URL is required." }],
      immediateAction: "Copy the committed environment example to .env without inventing new values.",
      verificationStep: "Start the application again and confirm the missing-variable error no longer appears.",
      permanentFix: "Add the environment-file step before the startup command in the setup instructions.",
    },
  ],
  metrics: { timeToVerifiedStartupMs: 18_000, commandsAttempted: 5, failedCommands: 1, undocumentedInterventions: 3, expectedExternalPrerequisites: 1, manualDecisions: 4, verifiedServices: 1, verificationChecksPassed: 1 },
  readmePatch: "diff --git a/README.md b/README.md",
  verificationMode: "executed",
});

/**
 * Rate limiting is an account condition, not a broken integration, so retry through 429 with
 * backoff rather than reporting a false failure — or a false pass.
 */
async function withRateLimitRetry<T>(attempt: () => Promise<T>, succeeded: (value: T) => boolean): Promise<T> {
  let result = await attempt();
  for (let retry = 0; retry < 3 && !succeeded(result); retry += 1) {
    const availability = await checkGptAvailability(credentials!);
    if (availability.ok) return result;
    // An exhausted quota will never recover by waiting: report it instead of burning the timeout.
    if (availability.message.includes("insufficient_quota")) {
      throw new Error(
        `The OpenAI account for this key has no remaining quota, so the live GPT-5.6 gate cannot run. Add credit and retry. (${availability.message})`,
      );
    }
    if (availability.status !== 429) return result;
    console.warn(`  OpenAI is rate limiting this key (HTTP 429). Waiting before retry ${retry + 1}/3.`);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    result = await attempt();
  }
  return result;
}

describeLive("live GPT-5.6 integration", () => {
  it("refines report wording through the real Responses API", async () => {
    const enhanced = await withRateLimitRetry(
      () => enhanceReportWithGpt(report, { credentials }),
      (value) => value.generatedBy === "gpt-5.6",
    );

    expect(enhanced.generatedBy, "GPT-5.6 did not return a usable, grounded response").toBe("gpt-5.6");
    expect(enhanced.baseline?.conclusion).toBe(report.conclusion);
    // Everything the model is not allowed to touch must be byte-identical.
    expect(enhanced.status).toBe(report.status);
    expect(enhanced.metrics).toEqual(report.metrics);
    expect(enhanced.readmePatch).toBe(report.readmePatch);
    expect(enhanced.findings).toHaveLength(1);
    expect(enhanced.findings[0].category).toBe("documentation-gap");
    expect(enhanced.findings[0].severity).toBe("blocking");
    expect(enhanced.findings[0].evidence).toEqual(report.findings[0].evidence);

    console.info(`\n  GPT-5.6 conclusion:    ${enhanced.conclusion}`);
    console.info(`  GPT-5.6 qualification: ${enhanced.qualification}`);
    console.info(`  GPT-5.6 finding title: ${enhanced.findings[0].title}\n`);
  });

  it("selects a bounded recovery plan from the allowlist", async () => {
    const plan = await withRateLimitRetry(
      () => selectRecoveryPlan(signals, { credentials, timeoutMs: 30_000 }),
      (value) => value.source === "gpt-5.6",
    );

    expect(plan.source, "GPT-5.6 did not return a usable plan").toBe("gpt-5.6");
    expect(plan.actions).toContain("verify-health-endpoint");
    expect(plan.actions).toContain("start-declared-services");
    expect(plan.actions).toContain("run-migration");
    expect(plan.actions.indexOf("install-dependencies")).toBeLessThan(plan.actions.indexOf("verify-health-endpoint"));

    console.info(`\n  GPT-5.6 plan:      ${plan.actions.join(" → ")}`);
    console.info(`  GPT-5.6 rationale: ${plan.rationale}`);
    console.info(`  Enforced by evidence: ${plan.enforced.join(", ") || "none"}\n`);
  });
});

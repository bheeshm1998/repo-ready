import { expect, test } from "@playwright/test";

const REQUIRED_STEPS = [
  "Prepare isolated sample workspace",
  "Check runner capabilities",
  "Plan bounded recovery actions",
  "npm ci",
  "npm run dev",
  "Copy .env.example to .env",
  "docker compose up -d --wait postgres",
  "npm run migrate",
  "npm run dev (retry)",
  "GET /health on detected port 3001",
  "Evaluate optional credentials",
  "Clean up execution services",
];

test.describe.configure({ mode: "serial" });

test("sample repository reaches a persisted evidence-backed report", async ({ page }) => {
  test.setTimeout(240_000);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Can a new developer actually run your repository?" })).toBeVisible();
  await page.getByTestId("sample-repository-button").click();

  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "repoready-sample" })).toBeVisible();
  await expect(page.locator('[data-fact-label="Runtime requirement"]')).toContainText("Node.js >=20");
  await expect(page.locator('[data-fact-label="Port agreement"]')).toContainText("README 3000, source 3001");
  await expect(page.locator('[data-fact-label="Optional credentials"]')).toContainText("OPENAI_API_KEY (optional)");

  await page.getByTestId("start-verification").click();
  await expect(page.getByTestId("run-status")).toHaveText("Verification running");
  await expect(page.getByTestId("timeline")).toBeVisible({ timeout: 60_000 });

  // The verdict, not the wording, is the contract: GPT-5.6 may rephrase the conclusion.
  await expect(page.getByTestId("readiness-status")).toHaveText("Documentation gap", { timeout: 200_000 });
  await expect(page.getByTestId("verification-mode")).toContainText("Executed and verified");

  const actions = await page.getByTestId("timeline-event").locator(".timeline-content > div > strong").allTextContents();
  for (const step of REQUIRED_STEPS) expect(actions).toContain(step);
  expect(actions.indexOf("npm run dev")).toBeLessThan(actions.indexOf("Copy .env.example to .env"));
  expect(actions.indexOf("npm run migrate")).toBeLessThan(actions.indexOf("GET /health on detected port 3001"));

  const timelineEvents = page.getByTestId("timeline-event");
  await expect(timelineEvents.filter({ hasText: "GET /health on detected port 3001" })).toContainText("passed");
  await expect(timelineEvents.filter({ hasText: "npm run dev" }).first()).toContainText("documentation gap");
  await expect(timelineEvents.filter({ hasText: "Evaluate optional credentials" })).toContainText("expected prerequisite");

  await expect(page.getByTestId("before-after-metrics")).toContainText("Health verified");
  await expect(page.getByTestId("onboarding-metrics")).toContainText("Undocumented interventions");
  await expect(page.getByTestId("onboarding-metrics")).toContainText("Manual decisions");
  await expect(page.getByTestId("onboarding-metrics")).toContainText("External prerequisites");
  await expect(page.getByTestId("readme-patch")).toContainText("curl http://localhost:3001/health");
  await expect(page.getByTestId("readme-patch")).toContainText("docker compose up -d postgres");
  await expect(page.getByTestId("technical-evidence")).toContainText("HTTP 200");
  await expect(page.getByRole("button", { name: "Copy patch" })).toBeVisible();

  const persistedUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(persistedUrl);
  await expect(page.getByTestId("readiness-status")).toHaveText("Documentation gap");
  await expect(page.getByTestId("readme-patch")).toContainText("docker compose up -d postgres");
  expect(await page.getByTestId("timeline-event").count()).toBe(actions.length);
});

test("an invalid repository URL is rejected before any job is created", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Public GitHub repository").fill("https://gitlab.com/owner/repository");
  await page.getByRole("button", { name: "Run onboarding check" }).click();
  await expect(page.locator("#form-error")).toContainText("https://github.com/owner/repository");
  await expect(page).toHaveURL("/");
});

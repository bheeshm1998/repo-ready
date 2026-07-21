import { expect, test } from "@playwright/test";

test("sample repository reaches a persisted evidence-backed report", async ({ page }) => {
  test.setTimeout(180_000);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Can a new developer actually run your repository?" })).toBeVisible();
  await page.getByTestId("sample-repository-button").click();

  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "repoready-sample" })).toBeVisible();
  await expect(page.getByText("Static repository analysis")).toBeVisible();
  await expect(page.locator('[data-fact-label="Runtime requirement"]')).toContainText("Node.js >=20");
  await expect(page.locator('[data-fact-label="Port agreement"]')).toContainText("README 3000, source 3001");
  await expect(page.locator('[data-fact-label="Optional AI credential"]')).toContainText("OPENAI_API_KEY (optional)");

  await page.getByTestId("start-verification").click();
  await expect(page.getByText("Verification running")).toBeVisible();
  await expect(page.getByTestId("timeline")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Core application verified after onboarding corrections.")).toBeVisible({ timeout: 150_000 });

  const timelineEvents = page.getByTestId("timeline-event");
  await expect(timelineEvents).toHaveCount(11);
  const actions = await timelineEvents.locator(".timeline-content > div > strong").allTextContents();
  expect(actions).toEqual([
    "Prepare isolated sample workspace",
    "npm ci",
    "npm run dev",
    "Copy .env.example to .env",
    "docker compose up -d --wait postgres",
    "npm run migrate",
    "npm run dev (retry)",
    "Probe documented port 3000",
    "GET /health on inferred port 3001",
    "Evaluate optional OPENAI_API_KEY",
    "Clean up execution services",
  ]);

  await expect(timelineEvents.filter({ hasText: "GET /health on inferred port 3001" })).toContainText("passed");
  await expect(timelineEvents.filter({ hasText: "Evaluate optional OPENAI_API_KEY" })).toContainText("expected prerequisite");
  await expect(page.getByTestId("before-after-metrics")).toContainText("Startup blocked");
  await expect(page.getByTestId("before-after-metrics")).toContainText("Health verified");
  await expect(page.getByTestId("onboarding-metrics")).toContainText("Undocumented interventions");
  await expect(page.getByText("OPENAI_API_KEY", { exact: true })).toBeVisible();
  await expect(page.getByTestId("readme-patch")).toContainText("curl http://localhost:3001/health");
  await expect(page.getByTestId("technical-evidence")).toContainText("HTTP 200");
  await expect(page.getByRole("button", { name: "Copy patch" })).toBeVisible();

  const persistedUrl = page.url();
  await page.reload();
  await expect(page).toHaveURL(persistedUrl);
  await expect(page.getByText("Core application verified after onboarding corrections.")).toBeVisible();
  await expect(page.getByTestId("readme-patch")).toContainText("docker compose up -d postgres");
  await expect(page.getByTestId("timeline-event")).toHaveCount(11);
});

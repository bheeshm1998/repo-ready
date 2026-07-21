import { describe, expect, it } from "vitest";
import { createJob, getJob } from "@/lib/job-store";
import { runSampleJob } from "@/lib/sample-runner";

describe("canonical sample execution", () => {
  it("recovers the documented workflow and verifies the real health endpoint", async () => {
    const created = await createJob({ kind: "sample" });
    const completed = await runSampleJob(created);
    const actions = completed.timeline.map((event) => event.action);

    expect(completed.status, completed.error).toBe("completed");
    expect(completed.report).toMatchObject({
      status: "Documentation gap",
      conclusion: "Core application verified after onboarding corrections.",
      qualification: "An OpenAI API key is required only for the optional AI feature.",
    });
    expect(completed.report?.findings).toHaveLength(6);
    expect(completed.report?.readmePatch).toContain("curl http://localhost:3001/health");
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
    expect(completed.timeline.find((event) => event.action === "npm run dev")?.status).toBe("blocked");
    expect(completed.timeline.find((event) => event.action === "GET /health on inferred port 3001")?.output).toContain("HTTP 200");
    expect(completed.timeline.find((event) => event.action === "Evaluate optional OPENAI_API_KEY")?.classification).toBe("expected-prerequisite");
    expect(completed.evidence.some((item) => item.id === "run-health-3001" && item.detail.includes("database"))).toBe(true);
    expect((await getJob(completed.id))?.timeline).toEqual(completed.timeline);
  });
});

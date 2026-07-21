import { describe, expect, it } from "vitest";
import { createJob, getJob } from "@/lib/job-store";
import { runSampleJob } from "@/lib/sample-runner";

describe("canonical sample execution", () => {
  it("recovers the documented workflow and verifies the real health endpoint", async () => {
    const created = await createJob({ kind: "sample" });
    const completed = await runSampleJob(created);
    const actions = completed.timeline.map((event) => event.action);

    expect(completed.status, completed.error).toBe("completed");
    expect(actions).toEqual([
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
      "Probe documented port 3000",
      "Evaluate optional credentials",
      "Clean up execution services",
    ]);

    // The documented startup must fail for the documented reason before any recovery happens.
    const documentedStart = completed.timeline.find((event) => event.action === "npm run dev");
    expect(documentedStart?.status).toBe("blocked");
    expect(documentedStart?.output).toContain("DATABASE_URL is required");

    // Success is only claimed when the process RepoReady started proves it answered.
    const health = completed.timeline.find((event) => event.action === "GET /health on detected port 3001");
    expect(health?.status).toBe("passed");
    expect(health?.checkPassed).toBe(true);
    expect(health?.output).toContain("HTTP 200");
    expect(health?.output).toContain("run token matched");
    expect(completed.evidence.some((item) => item.id === "run-health" && item.detail.includes('"database":"connected"'))).toBe(true);

    expect(completed.timeline.find((event) => event.action === "Evaluate optional credentials")?.classification).toBe("expected-prerequisite");
    expect(completed.timeline.filter((event) => event.intervention === true)).toHaveLength(3);
    expect(completed.timeline.find((event) => event.action === "Clean up execution services")?.status).toBe("passed");

    expect(completed.report).toMatchObject({ status: "Documentation gap", verificationMode: "executed", generatedBy: "deterministic" });
    expect(completed.report?.conclusion).toMatch(/verified after \d+ onboarding correction/i);
    expect(completed.report?.metrics).toMatchObject({ verificationChecksPassed: 1, verifiedServices: 1, undocumentedInterventions: 3, expectedExternalPrerequisites: 1 });
    expect(completed.report?.findings.every((finding) => finding.evidence.length > 0)).toBe(true);
    expect(completed.report?.readmePatch).toContain("curl http://localhost:3001/health");

    // Refreshing the result page must return the same persisted record.
    const persisted = await getJob(completed.id);
    expect(persisted?.timeline).toEqual(completed.timeline);
    expect(persisted?.report).toEqual(completed.report);
  });

  it("refuses to re-enter a completed job without an explicit reset", async () => {
    const created = await createJob({ kind: "sample" });
    await expect(runSampleJob({ ...created, status: "completed" })).rejects.toThrow(/analyzed sample job/i);
  });
});

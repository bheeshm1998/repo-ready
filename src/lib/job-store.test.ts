import { afterEach, describe, expect, it, vi } from "vitest";

describe("job storage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a persisted sample placeholder", async () => {
    const { createJob, getJob } = await import("@/lib/job-store");
    const job = await createJob({ kind: "sample" });
    expect(job.status).toBe("analyzed");
    expect(await getJob(job.id)).toEqual(job);
  });

  it("marks a valid public GitHub source unsupported", async () => {
    const { createJob } = await import("@/lib/job-store");
    const job = await createJob({ kind: "github", url: "https://github.com/openai/openai-node" });
    expect(job.status).toBe("unsupported");
    expect(job.error).toMatch(/Execution unsupported/);
    expect(job.timeline).toHaveLength(0);
  });
});

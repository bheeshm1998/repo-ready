import { describe, expect, it } from "vitest";
import { createJob, getJob, saveJob } from "@/lib/job-store";

describe("job storage", () => {
  it("analyses the sample at creation time", async () => {
    const job = await createJob({ kind: "sample" });
    expect(job.status).toBe("analyzed");
    expect(job.analysis?.executionSupport).toBe("executed");
    expect(job.analysis?.signals.detectedPort).toBe(3001);
    expect(await getJob(job.id)).toEqual(job);
  });

  it("queues a public GitHub repository for a read-only review", async () => {
    const job = await createJob({ kind: "github", url: "https://github.com/openai/openai-node" });
    expect(job.status).toBe("created");
    expect(job.timeline).toHaveLength(0);
    expect(job.error).toBeUndefined();
  });

  it("rejects an identifier that is not a UUID", async () => {
    await expect(getJob("../../etc/passwd")).rejects.toThrow(/Invalid job identifier/);
    await expect(getJob("------------------------------------")).rejects.toThrow(/Invalid job identifier/);
  });

  it("returns null for an unknown job", async () => {
    expect(await getJob("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("round-trips a persisted job through schema validation", async () => {
    const job = await createJob({ kind: "sample" });
    const updated = await saveJob({ ...job, status: "running", updatedAt: new Date().toISOString() });
    expect((await getJob(job.id))?.status).toBe("running");
    expect(updated.status).toBe("running");
  });
});

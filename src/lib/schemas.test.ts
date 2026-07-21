import { describe, expect, it } from "vitest";
import { CreateJobRequestSchema } from "@/lib/schemas";

describe("job input validation", () => {
  it("accepts a canonical public GitHub URL", () => {
    expect(CreateJobRequestSchema.parse({ source: { kind: "github", url: "https://github.com/openai/openai-node" } }).source.kind).toBe("github");
  });

  it.each([
    "http://github.com/openai/openai-node",
    "https://gitlab.com/openai/openai-node",
    "https://github.com/openai",
    "https://github.com/openai/openai-node/issues",
  ])("rejects unsupported repository URL %s", (url) => {
    expect(() => CreateJobRequestSchema.parse({ source: { kind: "github", url } })).toThrow();
  });
});

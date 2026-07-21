import { describe, expect, it } from "vitest";
import { CreateJobRequestSchema, parseGitHubRepositoryUrl } from "@/lib/schemas";

describe("job input validation", () => {
  it.each([
    "https://github.com/openai/openai-node",
    "https://github.com/openai/openai-node.git",
    "https://github.com/openai/openai-node/",
    "https://www.github.com/openai/openai-node",
    "  https://github.com/openai/openai-node  ",
  ])("accepts %s", (url) => {
    expect(CreateJobRequestSchema.parse({ source: { kind: "github", url } }).source.kind).toBe("github");
  });

  it.each([
    "http://github.com/openai/openai-node",
    "https://gitlab.com/openai/openai-node",
    "https://github.com/openai",
    "https://github.com/openai/openai-node/issues",
    "https://github.com/features/copilot",
    "not a url",
    "",
  ])("rejects unsupported repository URL %s", (url) => {
    expect(() => CreateJobRequestSchema.parse({ source: { kind: "github", url } })).toThrow();
  });

  it("normalises a repository URL into a clone target", () => {
    expect(parseGitHubRepositoryUrl("https://github.com/openai/openai-node.git")).toEqual({
      owner: "openai",
      repository: "openai-node",
      cloneUrl: "https://github.com/openai/openai-node.git",
    });
  });
});

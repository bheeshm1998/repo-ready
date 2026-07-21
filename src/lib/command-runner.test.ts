import path from "node:path";
import { describe, expect, it } from "vitest";
import { executionEnvironment, npmCliCandidates, redactCommandOutput, runAllowedCommand } from "@/lib/command-runner";

describe("controlled command runner", () => {
  it("redacts common secret shapes, database passwords, and tokens", () => {
    // Assembled at runtime so the repository credential scan never sees a literal token shape.
    const openAiShape = `sk-${"example"}123456789012345678901234`;
    const gitHubShape = `ghp_${"abcdefghijklmnopqrstuvwxyz012345"}`;
    const output = [
      `OPENAI_API_KEY=${openAiShape}`,
      "postgresql://user:password@localhost/db",
      "TOKEN=visible",
      "POSTGRES_PASSWORD: repoready",
      gitHubShape,
    ].join(" ");
    const redacted = redactCommandOutput(output);
    expect(redacted).not.toContain(openAiShape);
    expect(redacted).not.toContain(":password@");
    expect(redacted).not.toContain("TOKEN=visible");
    expect(redacted).not.toContain("PASSWORD: repoready");
    expect(redacted).not.toContain(gitHubShape);
    expect(redacted).toContain("[REDACTED");
  });

  it("leaves an empty assignment alone so placeholders stay readable", () => {
    expect(redactCommandOutput("OPENAI_API_KEY=\nDATABASE_URL=postgresql://u:p@h/db")).toContain("OPENAI_API_KEY=\n");
  });

  it("probes both the Windows and POSIX npm installation layouts", () => {
    const candidates = npmCliCandidates();
    const binDirectory = path.dirname(process.execPath);
    expect(candidates).toContain(path.join(binDirectory, "node_modules", "npm", "bin", "npm-cli.js"));
    expect(candidates).toContain(path.resolve(binDirectory, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"));
  });

  it("passes only allowlisted variables plus explicit extras to a child process", () => {
    process.env.REPOREADY_TEST_LEAK = "must-not-propagate";
    const environment = executionEnvironment({ REPOREADY_RUN_TOKEN: "token-value" });
    expect(environment.REPOREADY_RUN_TOKEN).toBe("token-value");
    expect(environment.REPOREADY_TEST_LEAK).toBeUndefined();
    expect(environment.OPENAI_API_KEY).toBeUndefined();
    delete process.env.REPOREADY_TEST_LEAK;
  });

  it("refuses to clone anything that is not a validated public GitHub URL", async () => {
    await expect(
      runAllowedCommand("clone-repository", { cwd: process.cwd(), repositoryUrl: "https://evil.example.com/x/y", targetDirectory: "repository" }),
    ).rejects.toThrow(/validated public GitHub/i);
  });

  it("refuses an unsafe clone target directory", async () => {
    await expect(
      runAllowedCommand("clone-repository", { cwd: process.cwd(), repositoryUrl: "https://github.com/openai/openai-node", targetDirectory: "../escape" }),
    ).rejects.toThrow(/clone target/i);
  });

  it("refuses a Compose project name outside the isolated namespace", async () => {
    await expect(runAllowedCommand("start-postgres", { cwd: process.cwd(), composeProject: "default" })).rejects.toThrow(/Compose project/i);
  });
});

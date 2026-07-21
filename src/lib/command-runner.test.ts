import { describe, expect, it } from "vitest";
import { redactCommandOutput } from "@/lib/command-runner";

describe("controlled command runner", () => {
  it("redacts common secret shapes and database passwords", () => {
    const output = "OPENAI_API_KEY=sk-example123456789 postgresql://user:password@localhost/db TOKEN=visible";
    const redacted = redactCommandOutput(output);
    expect(redacted).not.toContain("sk-example123456789");
    expect(redacted).not.toContain(":password@");
    expect(redacted).not.toContain("TOKEN=visible");
    expect(redacted).toContain("[REDACTED]");
  });
});

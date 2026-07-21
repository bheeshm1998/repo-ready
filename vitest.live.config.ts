import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Live GPT-5.6 verification. Unlike the other suites this one deliberately reaches the real
 * Responses API, so it loads the developer's local credential files explicitly.
 */
function localEnvironment(): Record<string, string> {
  const values: Record<string, string> = {};
  for (const file of [".env", ".env.local"]) {
    try {
      const contents = readFileSync(path.resolve(__dirname, file), "utf8");
      for (const line of contents.split(/\r?\n/)) {
        const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
        if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
      }
    } catch {
      continue;
    }
  }
  if (process.env.OPENAI_API_KEY) values.OPENAI_API_KEY = process.env.OPENAI_API_KEY;
  return values;
}

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["**/*.live.test.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
    env: { ...localEnvironment(), REPOREADY_ENABLE_AI: "true" },
  },
});

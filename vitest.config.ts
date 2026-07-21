import { defineConfig } from "vitest/config";
import os from "node:os";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "node",
    exclude: ["**/node_modules/**", "**/.next/**", "**/e2e/**", "**/*.integration.test.ts", "**/*.live.test.ts"],
    env: {
      // Tests must never write into the working repository's demo history or call a paid API.
      REPOREADY_DATA_DIR: path.join(os.tmpdir(), "repoready-test-jobs"),
      REPOREADY_ENABLE_AI: "false",
    },
    coverage: {
      reporter: ["text", "json", "html"],
    },
  },
});

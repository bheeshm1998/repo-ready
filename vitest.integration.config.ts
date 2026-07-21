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
    include: ["**/*.integration.test.ts"],
    testTimeout: 300_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    env: {
      REPOREADY_DATA_DIR: path.join(os.tmpdir(), "repoready-integration-jobs"),
      // The canonical verification must stay deterministic and free of network dependence.
      REPOREADY_ENABLE_AI: "false",
    },
  },
});

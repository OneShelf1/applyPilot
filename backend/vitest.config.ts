import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 120000, // first run downloads a MongoDB binary for the in-memory server
    fileParallelism: false,
    setupFiles: ["tests/setup.ts"],
  },
});

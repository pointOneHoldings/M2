import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": new URL("./tests/empty.ts", import.meta.url).pathname },
  },
  test: {
    include: ["src/**/*.test.ts", "tests/*.test.ts"],
    globalSetup: "./tests/global-setup.ts",
    setupFiles: "./tests/setup.ts",
    // Every test file shares one database.
    fileParallelism: false,
  },
});

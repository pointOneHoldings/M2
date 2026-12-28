import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl, testEnv } from "./tests/test-env";

const port = 3100;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
    // Set CHROMIUM_PATH to use a browser that's already installed.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    command: `pnpm build && pnpm start --port ${port}`,
    url: baseURL,
    timeout: 180_000,
    env: { ...testEnv, APP_URL: baseURL, DATABASE_URL: e2eDatabaseUrl, ALLOW_STAND_INS: "true" },
  },
});

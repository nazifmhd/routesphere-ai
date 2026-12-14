import { defineConfig, devices } from "@playwright/test";

// Smoke tests run against a production build: `npm run build && npm run test:e2e`.
// Set E2E_BASE_URL to test a deployed URL instead of the local server.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: external ?? "http://localhost:3200",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    channel: process.env.PW_CHANNEL ?? "msedge",
    viewport: { width: 1440, height: 900 },
  },
  webServer: external
    ? undefined
    : { command: "npx next start -p 3200", url: "http://localhost:3200", reuseExistingServer: true, timeout: 60_000 },
});

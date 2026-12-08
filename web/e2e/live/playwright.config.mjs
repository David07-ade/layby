// Live e2e: drives the built app in Chromium against the real Aevum testnet with an injected wallet.
// Run with `npm run e2e:live` (builds into e2e/live/.dist so a parallel `npm run build` isn't disturbed).
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.mjs/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 20 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [["list"], ["json", { outputFile: ".results/results.json" }]],
  outputDir: ".results/artifacts",
  use: {
    baseURL: "http://localhost:4190",
    viewport: { width: 1280, height: 900 },
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite preview --port 4190 --strictPort --outDir e2e/live/.dist",
    cwd: "../..",
    url: "http://localhost:4190",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});

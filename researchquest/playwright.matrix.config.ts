import { defineConfig, devices } from "@playwright/test";

/**
 * Scheduled cross-engine matrix (.github/workflows/browser-matrix.yml).
 *
 * Runs e2e/nightly.matrix.spec.ts against the COMPILED artifact (`vite
 * preview` of dist/, built with stub Supabase env, demo workspace only) in
 * exactly one engine per invocation so a failure is reported per engine.
 * The fast Chromium PR gate (playwright.config.ts) is not touched.
 *
 *   RQ_MATRIX_ENGINE=webkit pnpm exec playwright test -c playwright.matrix.config.ts
 */
const engines = {
  chromium: devices["Desktop Chrome"],
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
  "mobile-chrome": devices["Pixel 7"],
} as const;
type Engine = keyof typeof engines;

const engine = process.env.RQ_MATRIX_ENGINE as Engine | undefined;
if (!engine || !(engine in engines)) {
  throw new Error(`RQ_MATRIX_ENGINE must be one of: ${Object.keys(engines).join(", ")}`);
}

const port = Number(process.env.RQ_E2E_PORT ?? 4175);
const baseURL = `http://127.0.0.1:${port}`;
// The spec skips itself unless this is "1"; the matrix always means it.
process.env.RQ_E2E_MATRIX = "1";

export default defineConfig({
  testDir: "e2e",
  testMatch: "nightly.matrix.spec.ts",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  outputDir: `test-results/matrix-${engine}`,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: `playwright-report/matrix-${engine}` }]]
    : [["list"]],
  use: { baseURL, trace: process.env.CI ? "retain-on-failure" : "off" },
  projects: [{ name: engine, use: { ...engines[engine] } }],
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

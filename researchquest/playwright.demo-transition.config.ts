import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e-release",
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    // Use the Playwright-managed Chromium unless an offline review has
    // supplied its own installed executable.
    launchOptions: process.env.RQ_RELEASE_CHROMIUM
      ? { executablePath: process.env.RQ_RELEASE_CHROMIUM }
      : undefined,
  },
});

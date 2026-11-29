import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    viewport: { width: 1920, height: 1080 },
  },
  projects: [{ name: "chromium", use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 1920, height: 1080 },
      launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH || undefined },
    } }],
});

import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { BACKEND_PORT, BACKEND_URL, MOCK_STORE_PORT, MOCK_STORE_URL, WEB_PORT, WEB_URL } from "./fixtures/env";

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : [["list"]],
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 12_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "node e2e/mock-store/server.mjs",
      cwd: root,
      url: `${MOCK_STORE_URL}/health`,
      reuseExistingServer: false,
      timeout: 20_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        MOCK_STORE_PORT: String(MOCK_STORE_PORT),
        MOCK_STORE_HOST: "127.0.0.1",
      },
    },
    {
      command: "node packages/backend/dist/server.js",
      cwd: root,
      url: `${BACKEND_URL}/health`,
      reuseExistingServer: false,
      timeout: 40_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        NODE_ENV: "test",
        HOST: "127.0.0.1",
        PORT: String(BACKEND_PORT),
        WEB_ORIGIN: WEB_URL,
        ALLOW_PRIVATE_PROXY: "true",
        BILLING_PROVIDER: "mock",
        DATABASE_URL: "",
        AI_ENDPOINT: "",
        OTEL_EXPORTER_OTLP_ENDPOINT: "",
        LOG_LEVEL: "error",
      },
    },
    {
      command: `pnpm --filter @shopgrade/web exec vite preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: root,
      url: `${WEB_URL}/?nosw=1`,
      reuseExistingServer: false,
      timeout: 40_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});

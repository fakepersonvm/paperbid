// Headless end-to-end tests for Paperbid. Run `npm run build` first, then `npm run test:e2e`.
// Two `next start` servers share one production build:
//   :3100  hosted/browser mode (engine in the browser, state in IndexedDB)
//   :3101  local mode at runtime (PAPERBID_MODE=local): REST /api/v1, /api/mcp, compat routes,
//          backed by a throwaway data dir that the CLI and MCP tests share.
//   :3102  the local-mode UI build (`npm run build:local`, dist dir .next-local): the web app uses
//          ServerClient against its own throwaway data dir, shared with the CLI in that test.
// Never headed: Paperbid tests must not bring windows to the front.
import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { HOSTED_URL, LOCAL_URL, PORTS, UI_URL } from "./ports.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const E2E_DATA_DIR = join(here, ".data");
export const E2E_UI_DATA_DIR = join(here, ".data-ui");
const web = join(here, "..", "..", "apps", "web");

export default defineConfig({
  testDir: here,
  outputDir: join(here, ".results"),
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 2,
  // Every browser test runs in a fixed world (browser/fixtures.ts pins the workspace seed and start
  // date per test), so outcomes like ad review results and delivery are the same on every run.
  // No retries: a failure is a real regression, not sim randomness.
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: join(here, ".report"), open: "never" }]],
  use: {
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "browser", testMatch: /browser\/.*\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: HOSTED_URL } },
    { name: "local", testMatch: /local\/(?!ui).*\.spec\.ts/, use: { baseURL: LOCAL_URL } },
    { name: "local-ui", testMatch: /local\/ui\.spec\.ts/, use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: UI_URL } },
  ],
  webServer: [
    {
      command: `npx next start -p ${PORTS.hosted}`,
      cwd: web,
      url: HOSTED_URL,
      reuseExistingServer: process.env.E2E_REUSE === "1",
      timeout: 120_000,
    },
    {
      command: `npx next start -p ${PORTS.local} -H 127.0.0.1`,
      cwd: web,
      url: LOCAL_URL,
      reuseExistingServer: process.env.E2E_REUSE === "1",
      timeout: 120_000,
      env: { PAPERBID_MODE: "local", PAPERBID_DATA_DIR: E2E_DATA_DIR },
    },
    {
      command: `npx next start -p ${PORTS.ui} -H 127.0.0.1`,
      cwd: web,
      url: UI_URL,
      reuseExistingServer: process.env.E2E_REUSE === "1",
      timeout: 120_000,
      env: { PAPERBID_DIST_DIR: ".next-local", PAPERBID_DATA_DIR: E2E_UI_DATA_DIR },
    },
  ],
});

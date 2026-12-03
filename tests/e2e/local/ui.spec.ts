// LOCAL mode web UI (build with NEXT_PUBLIC_PAPERBID_MODE=local): the app talks to /api/v1 through
// ServerClient, so what the UI does is visible to the CLI and vice versa (one shared data dir).
import { test, expect } from "../browser/fixtures.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { HOSTED_URL } from "../ports.ts";
import { fastForward, onboard, shot, watchErrors } from "../browser/helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..", "..");
const DATA_DIR = join(here, "..", ".data-ui");
const run = promisify(execFile);

async function cli<T = unknown>(...args: string[]): Promise<T> {
  const { stdout } = await run(process.execPath, [join(ROOT, "packages/cli/bin/paperbid.js"), "--json", ...args], { env: { ...process.env, PAPERBID_DATA_DIR: DATA_DIR, NO_COLOR: "1" }, cwd: ROOT });
  return JSON.parse(stdout) as T;
}

test.beforeAll(() => rmSync(DATA_DIR, { recursive: true, force: true }));

test("local-mode UI shares one workspace with the CLI", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");

  type Status = { id: string; now: string; accounts: { id: string; platform: string; balance: number }[] };
  const status = await cli<Status>("status");
  expect(status.accounts).toHaveLength(2);
  const meta = status.accounts.find((a) => a.platform === "meta")!;
  expect(meta.balance).toBe(10_000);

  // A CLI change shows up in the UI.
  await cli("run", "account.addFunds", `accountId=${meta.id}`, "amount=500");
  await page.goto("/home");
  await expect(page.getByText("$10,500.00").first()).toBeVisible();
  await shot(page, "50-local-ui-home", false);

  // A UI fast-forward shows up in the CLI.
  await fastForward(page, "day");
  const after = await cli<Status>("status");
  expect(Date.parse(after.now) - Date.parse(status.now)).toBe(24 * 3600_000);
  errs.assertNone();
});

test("a CLI export imports into the browser build's web UI", async ({ page }, info) => {
  const file = info.outputPath("cli-export.json");
  await run(process.execPath, [join(ROOT, "packages/cli/bin/paperbid.js"), "export", file], { env: { ...process.env, PAPERBID_DATA_DIR: DATA_DIR, NO_COLOR: "1" }, cwd: ROOT });
  // Hosted (browser-mode) build: Settings > Data > Import.
  await page.goto(`${HOSTED_URL}/settings#data`);
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.getByText(/^Imported /).first()).toBeVisible();
  await page.goto(`${HOSTED_URL}/home`);
  await expect(page.getByText("$10,500.00").first()).toBeVisible();
});

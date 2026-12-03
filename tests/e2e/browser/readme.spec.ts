// README screenshots (fictional brand data only), written to docs/images/ at 1600x1000, light theme.
// Skipped in normal runs. Regenerate with:
//   E2E_README=1 npx playwright test -c tests/e2e/playwright.config.ts --project=browser readme
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { connectDataset, fastForward, onboard, settle } from "./helpers.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "docs", "images");

test.skip(!process.env.E2E_README, "README screenshots: set E2E_README=1");
test.use({ viewport: { width: 1600, height: 1000 }, colorScheme: "light" });

const save = async (page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) => {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(1200); // chart entry animations
  await page.screenshot({ path: join(OUT, name), ...(clip ? { clip } : {}) });
};

test("README: Meta Ads Manager with a sales campaign in learning", async ({ page }) => {
  await onboard(page, "Northloop");
  await connectDataset(page, "Northloop Website", "https://northloopwear.com");
  await page.goto("/meta/adsmanager/manage/campaigns");
  await page.getByRole("button", { name: "Create", exact: true }).first().click();
  await page.getByRole("radio", { name: "Sales" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^Manual sales campaign/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Campaign name").fill("Rain shells - prospecting");
  await page.getByLabel("Campaign name").blur();
  await page.getByRole("button", { name: /Ad Set/ }).first().click();
  await page.getByLabel("Dataset", { exact: true }).selectOption({ index: 1 });
  await page.getByRole("button", { name: /Ad Draft/ }).first().click();
  await page.getByRole("button", { name: "Add media" }).click();
  await page.getByRole("tab", { name: /Brand assets/ }).click();
  await page.getByRole("button", { name: /^Hiker in a sage rain shell/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Primary text 1").fill("Built for Portland rain. Recycled shells that pack down to nothing. Free returns.");
  await page.getByLabel("Primary text 1").blur();
  await page.getByLabel("Headline 1").fill("Shop the Cascade Rain Shell");
  await page.getByLabel("Headline 1").blur();
  await expect(page.getByText("All edits saved")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).last().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/campaigns/, { timeout: 30_000 });
  await fastForward(page, "week");
  await page.goto("/meta/adsmanager/manage/campaigns");
  await expect(page.getByRole("row", { name: /Rain shells - prospecting/ })).toContainText(/Learning|Active/);
  await save(page, "meta-ads-manager.png");
});

test("README: Google Ads overview for a Search account", async ({ page }) => {
  await page.goto("/learn/google-limited-by-budget-vs-bids");
  await page.getByRole("button", { name: "Start scenario" }).click();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Minimize scenario panel" }).click();
  await page.goto("/google/aw/overview");
  await expect(page.locator("#google-main h1").first()).toBeVisible();
  await save(page, "google-ads-overview.png");
});

test("README: sim bar with the fast-forward panel", async ({ page }) => {
  await onboard(page, "Brindlebowl");
  await page.goto("/home");
  await page.getByRole("button", { name: "Run to date" }).click();
  await expect(page.getByText("Fast-forward", { exact: true })).toBeVisible();
  await save(page, "sim-bar.png", { x: 0, y: 0, width: 1600, height: 460 });
});

test("README: a guided scenario with its goals panel", async ({ page }) => {
  await page.goto("/learn/meta-scaling-without-reset");
  await page.getByRole("button", { name: "Start scenario" }).click();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 60_000 });
  await settle(page); // write the scenario workspace to IndexedDB before the full-page load
  await page.goto("/meta/adsmanager/manage/adsets");
  await expect(page.getByRole("row", { name: /US - Advantage\+ audience/ })).toBeVisible();
  await fastForward(page, "day");
  await save(page, "scenario.png");
});

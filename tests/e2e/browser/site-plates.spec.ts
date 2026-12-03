// Source capture for the halftone plate technique (scripts/halftone.mjs); the site's hero is now a video (site-video.spec.ts). Skipped in
// normal runs. Regenerate the raw capture, then the plate, with:
//   E2E_SITE_PLATES=1 npx playwright test -c tests/e2e/playwright.config.ts --project=browser site-plates
//   node scripts/halftone.mjs tests/e2e/.plates/home.png apps/web/public/site/plate-paper-money.png <crop> 2000 4 1 0
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import { test, expect } from "./fixtures.ts";
import { onboard } from "./helpers.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", ".plates");

test.skip(!process.env.E2E_SITE_PLATES, "site plates: set E2E_SITE_PLATES=1");
test.use({ viewport: { width: 1600, height: 1000 }, colorScheme: "light", deviceScaleFactor: 2 });

test("site plate: a fresh workspace's paper money", async ({ page }) => {
  await onboard(page, "Brindlebowl");
  await page.goto("/home");
  await expect(page.getByText("Paper money", { exact: true })).toBeVisible();
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, "home.png") });
});

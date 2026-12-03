// Source recording for the marketing site's hero video (apps/web/public/site/hero.mp4). Skipped in
// normal runs. A real session in the simulator at human pace with a visible cursor: build a Meta sales
// campaign, publish it, fast-forward a week, read the results. Regenerate with:
//   E2E_SITE_VIDEO=1 npx playwright test -c tests/e2e/playwright.config.ts --project=browser site-video
//   node scripts/hero-video.mjs   (trims the recording to the marked segment and encodes it)
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { connectDataset, onboard } from "./helpers.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", ".plates");

test.skip(!process.env.E2E_SITE_VIDEO, "site video: set E2E_SITE_VIDEO=1");
test.use({ viewport: { width: 1280, height: 800 }, colorScheme: "light", video: { mode: "on", size: { width: 1280, height: 800 } } });
test.setTimeout(240_000);

/** A drawn arrow cursor that follows the mouse, since headless recordings show none. */
function cursor() {
  const add = () => {
    if (document.getElementById("e2e-cursor")) return;
    const c = document.createElement("div");
    c.id = "e2e-cursor";
    c.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 8.5-6.2 1.4L7.6 18z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    c.setAttribute("style", "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px)");
    document.documentElement.appendChild(c);
    document.addEventListener("mousemove", (e) => c.setAttribute("style", `position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(${e.clientX - 3}px,${e.clientY - 2}px)`), true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add);
  else add();
}

let mouse = { x: 640, y: 400 };
async function tap(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(mouse.x, mouse.y);
  await page.mouse.move(to.x, to.y, { steps: 22 });
  mouse = to;
  await page.waitForTimeout(220);
  await loc.click();
  await page.waitForTimeout(450);
}
async function type(page: Page, loc: Locator, text: string) {
  await tap(page, loc);
  await loc.fill("");
  await page.keyboard.type(text, { delay: 28 });
  await loc.blur();
  await page.waitForTimeout(300);
}

test("site video: build, publish and fast-forward a Meta campaign", async ({ page }) => {
  const t0 = Date.now();
  await page.addInitScript(cursor);
  // Setup, trimmed out of the final cut.
  await onboard(page, "Northloop");
  await connectDataset(page, "Northloop Website", "https://northloopwear.com");
  await page.goto("/meta/adsmanager/manage/campaigns");
  await expect(page.getByRole("button", { name: "Create", exact: true }).first()).toBeVisible();
  await page.waitForTimeout(800);
  const start = (Date.now() - t0) / 1000;

  await tap(page, page.getByRole("button", { name: "Create", exact: true }).first());
  await tap(page, page.getByRole("radio", { name: "Sales" }));
  await tap(page, page.getByRole("button", { name: "Continue" }));
  await tap(page, page.getByRole("button", { name: /^Manual sales campaign/ }));
  await tap(page, page.getByRole("button", { name: "Continue" }));
  await type(page, page.getByLabel("Campaign name"), "Rain shells - prospecting");
  await tap(page, page.getByRole("button", { name: /Ad Set/ }).first());
  await page.getByLabel("Dataset", { exact: true }).selectOption({ index: 1 });
  await page.waitForTimeout(500);
  await tap(page, page.getByRole("button", { name: /Ad Draft/ }).first());
  await tap(page, page.getByRole("button", { name: "Add media" }));
  await tap(page, page.getByRole("tab", { name: /Brand assets/ }));
  await tap(page, page.getByRole("button", { name: /^Hiker in a sage rain shell/ }));
  await tap(page, page.getByRole("button", { name: "Continue" }));
  await type(page, page.getByLabel("Primary text 1"), "Built for Portland rain. Recycled shells that pack down to nothing.");
  await type(page, page.getByLabel("Headline 1"), "Shop the Cascade Rain Shell");
  await expect(page.getByText("All edits saved")).toBeVisible();
  await tap(page, page.getByRole("button", { name: "Publish", exact: true }).last());
  await tap(page, page.locator("dialog[open]").getByRole("button", { name: "Publish", exact: true }));
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/campaigns/, { timeout: 30_000 });
  await page.waitForTimeout(1200);
  // A week of simulated delivery, one day at a time so the clock visibly moves.
  for (let i = 0; i < 7; i++) await tap(page, page.getByRole("button", { name: "Advance 1 day" }));
  await page.goto("/meta/adsmanager/manage/campaigns");
  await expect(page.getByRole("row", { name: /Rain shells - prospecting/ })).toContainText(/Learning|Active/);
  await page.mouse.move(mouse.x, mouse.y);
  await page.mouse.move(700, 530, { steps: 20 });
  await page.waitForTimeout(2500);
  const end = (Date.now() - t0) / 1000;

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "hero-video.json"), JSON.stringify({ start, end }, null, 2));
  await page.close();
  const video = page.video();
  if (video) await video.saveAs(join(OUT, "hero-raw.webm"));
});

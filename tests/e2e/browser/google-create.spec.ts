// Google Ads (simulated): one creation flow per campaign type through the real "New campaign" wizard
// (Search is covered in google.spec.ts). Each flow publishes and checks the campaign is listed.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { fastForward, onboard, shot, watchErrors } from "./helpers.ts";

const wizard = (page: Page) => page.locator("#google-main main").first();
const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true }).click();
const stepHeading = (page: Page) => wizard(page).getByRole("heading", { level: 2 }).first();

async function start(page: Page, objective: RegExp, type: string) {
  await page.goto("/google/aw/campaigns/new");
  await page.getByRole("button", { name: objective }).click();
  await page.getByRole("button", { name: new RegExp(`^${type} [A-Z]`) }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`New campaign · ${type}`) })).toBeVisible();
}

/** Click Next until the step heading is `name`. */
async function nextUntil(page: Page, name: string | RegExp, max = 8) {
  for (let i = 0; i < max; i++) {
    const h = await stepHeading(page).innerText();
    if (typeof name === "string" ? h === name : name.test(h)) return;
    await next(page);
    try {
      await expect(stepHeading(page)).not.toHaveText(h, { timeout: 5000 });
    } catch {
      const errors = await wizard(page).getByRole("alert").allInnerTexts();
      throw new Error(`Stuck on step "${h}": ${errors.join(" | ") || "no error shown"}\n${await wizard(page).ariaSnapshot()}`);
    }
  }
  await expect(stepHeading(page)).toHaveText(name);
}

/** Open a media picker button (Images, Logos, Videos...), choose items by accessible-name prefix, save. */
async function pick(page: Page, button: string, items: RegExp[]) {
  await wizard(page).getByRole("button", { name: button, exact: true }).first().click();
  const d = page.locator("dialog[open]");
  for (const it of items) await d.getByRole("button", { name: it }).first().click();
  await d.getByRole("button", { name: /^Save/ }).click();
  await expect(d).toHaveCount(0);
}

async function budget(page: Page, amount: string) {
  const input = wizard(page).locator("input[placeholder='0.00']").first();
  await input.fill(amount);
  await input.blur();
}

async function publish(page: Page, name: RegExp, shotName: string) {
  await expect(page.getByText("Your campaign is ready to publish")).toBeVisible();
  await shot(page, shotName, false);
  await page.getByRole("button", { name: "Publish campaign" }).click();
  await expect(page.getByText("You've published your campaign")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Go to campaigns" }).click();
  await expect(page.getByRole("link", { name })).toBeVisible();
}

test("Google: Performance Max (Sales) with an asset group", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await start(page, /^Sales Drive/, "Performance Max");
  await nextUntil(page, "Asset group");
  const w = wizard(page);
  const headlines = w.getByPlaceholder("Headline", { exact: true });
  await headlines.nth(0).fill("Rain Shells");
  await headlines.nth(1).fill("Recycled Puffers");
  await headlines.nth(2).fill("Free Returns Always");
  await w.getByPlaceholder("Long headline", { exact: true }).first().fill("Waterproof outerwear made from recycled bottles, with free returns");
  const descs = w.getByPlaceholder("Description", { exact: true });
  await descs.nth(0).fill("Recycled rain shells. Free returns.");
  await descs.nth(1).fill("Portland-made outerwear and organic basics. Free shipping over $75.");
  await pick(page, "Images", [/^Hiker in a sage rain shell/, /^Northloop outerwear laid flat/]);
  await pick(page, "Logos", [/^Northloop logo/]);
  await w.getByRole("button", { name: "+ rain jacket", exact: true }).click();
  await nextUntil(page, "Budget");
  await budget(page, "50");
  await nextUntil(page, "Review");
  await publish(page, /^Performance Max-Sales-1$/, "60-google-pmax-review");
  errs.assertNone();
});

test("Google: Demand Gen with an image ad", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await start(page, /^Create a campaign without guidance/, "Demand Gen");
  await nextUntil(page, "Budget and dates");
  await budget(page, "40");
  await nextUntil(page, "Ads");
  const w = wizard(page);
  await pick(page, "Images", [/^Hiker in a sage rain shell/]);
  await pick(page, "Logos", [/^Northloop logo/]);
  await w.getByPlaceholder("Headline", { exact: true }).first().fill("Rain Shells Built to Last");
  await w.getByPlaceholder("Description", { exact: true }).first().fill("Recycled rain shells that pack down to nothing. Free returns.");
  await nextUntil(page, "Review");
  await publish(page, /^Demand Gen-1$/, "61-google-demandgen-review");
  errs.assertNone();
});

test("Google: Display with a responsive display ad", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await start(page, /^Create a campaign without guidance/, "Display");
  await nextUntil(page, "Budget");
  await budget(page, "25");
  await nextUntil(page, "Ads");
  const w = wizard(page);
  await pick(page, "Images", [/^Hiker in a sage rain shell/, /^Northloop outerwear laid flat/]);
  await pick(page, "Logos", [/^Northloop logo/]);
  await w.getByPlaceholder("Headline", { exact: true }).first().fill("Rain Shells Built to Last");
  await w.getByLabel("Long headline").fill("Recycled rain shells from Portland, with free returns");
  await w.getByPlaceholder("Description", { exact: true }).first().fill("Packable, seam-sealed rain jackets made from recycled fabric.");
  await nextUntil(page, "Review");
  await publish(page, /^Display-1$/, "62-google-display-review");
  errs.assertNone();
});

test("Google: Video (YouTube) with a skippable in-stream ad", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await start(page, /^Create a campaign without guidance/, "Video");
  await wizard(page).getByLabel("Target CPM").fill("8");
  await nextUntil(page, "Budget and dates");
  await budget(page, "30");
  await nextUntil(page, "Ads");
  await wizard(page).getByRole("radio", { name: /^Skippable in-stream ad/ }).check();
  await wizard(page).getByRole("button", { name: "Videos", exact: true }).click();
  await page.locator("dialog[open]").getByRole("button", { name: /^Northloop \| 30s brand spot/ }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await nextUntil(page, "Review");
  await publish(page, /^Video-1$/, "63-google-video-review");
  errs.assertNone();
});

test("Merchant Center: account, website products, link to Google Ads, then a Shopping campaign", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await page.goto("/google/merchant");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/google\/merchant\/overview/);
  // Fix the account issues first: products from a website need a verified and claimed site.
  const fixes = page.getByRole("button", { name: "Fix" });
  while (await fixes.count()) {
    const n = await fixes.count();
    await fixes.first().click();
    await expect(fixes).toHaveCount(n - 1);
  }
  await expect(page.getByText("No account issues")).toBeVisible();
  await page.getByRole("button", { name: /^Add products from your website/ }).first().click();
  await expect(page.getByText("Importing products from your website").first()).toBeVisible();
  await page.getByRole("link", { name: "View all products" }).click();
  await expect(page.getByRole("tab", { name: /^All\s*10$/ })).toBeVisible();
  await shot(page, "64-merchant-products", false);
  await page.goto("/google/merchant/settings/apps-services");
  await page.getByRole("button", { name: "Link account" }).click();
  await expect(page.getByText(/Pending: .*accept in Google Ads/)).toBeVisible();
  // The Google Ads side approves the request (Admin > Linked accounts).
  await page.goto("/google/aw/linkedaccounts");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await shot(page, "65-google-linked-accounts", false);

  await page.goto("/google/aw/campaigns/new");
  await page.getByRole("button", { name: /^Create a campaign without guidance/ }).click();
  await page.getByRole("button", { name: /^Shopping Promote/ }).click();
  await page.getByLabel("Merchant Center account").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await nextUntil(page, "Budget");
  await budget(page, "40");
  await nextUntil(page, "Review");
  await publish(page, /^Shopping-1$/, "66-google-shopping-review");
  await fastForward(page, "day");
  errs.assertNone();
});

test("Google: App campaign (installs) for a mobile app", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Tempowyn");
  await page.goto("/google/aw/campaigns/new");
  await page.getByRole("button", { name: /^App promotion/ }).click();
  await page.getByRole("button", { name: /^App Drive app installs/ }).click();
  await page.getByPlaceholder("Enter the app name, package name or publisher").fill("Tempowyn");
  await page.getByRole("button", { name: /^T Tempowyn com\.tempowyn\.app/ }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await nextUntil(page, "Budget and bidding");
  await wizard(page).getByLabel("Target cost per install").fill("3");
  await budget(page, "60");
  await nextUntil(page, "Ad group");
  await wizard(page).getByPlaceholder("Headline", { exact: true }).first().fill("Run Your First 5K");
  await wizard(page).getByPlaceholder("Description", { exact: true }).first().fill("Couch to 5K plans with a coach in your ear. Free for 7 days.");
  await nextUntil(page, "Review");
  await publish(page, /^App-App promotion-1$/, "67-google-app-review");
  errs.assertNone();
});

test("Google: Local Services (pay per lead) for a local plumber", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Brazoswick Plumbing");
  await start(page, /^Leads Get/, "Local Services");
  await wizard(page).getByRole("button", { name: "Link Business Profile" }).click();
  await nextUntil(page, "Budget and bidding");
  await wizard(page).getByLabel("Weekly budget").fill("700");
  await nextUntil(page, "Review");
  await publish(page, /^Local Services-Leads-1$/, "68-google-local-services-review");
  errs.assertNone();
});

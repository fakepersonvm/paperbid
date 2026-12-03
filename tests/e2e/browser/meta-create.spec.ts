// Meta Ads (simulated): one creation flow per remaining objective (Sales manual is in meta.spec.ts):
// Advantage+ sales, Leads with an instant form, and App promotion. Each publishes from the editor.
import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { test, expect } from "./fixtures.ts";
import { connectDataset, fastForward, onboard, settle, shot, watchErrors } from "./helpers.ts";

async function create(page: Page, objective: string, setup?: RegExp) {
  await page.goto("/meta/adsmanager/manage/campaigns");
  await page.getByRole("button", { name: "Create", exact: true }).first().click();
  await page.getByRole("radio", { name: objective }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  if (setup) {
    await page.getByRole("button", { name: setup }).click();
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/edit/);
}

async function brandAd(page: Page, image: RegExp, text: string, headline: string) {
  await page.getByRole("button", { name: "Add media" }).click();
  await page.getByRole("tab", { name: /Brand assets/ }).click();
  await page.locator("dialog[open]").getByRole("button", { name: image }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Primary text 1").fill(text);
  await page.getByLabel("Primary text 1").blur();
  await page.getByLabel("Headline 1").fill(headline);
  await page.getByLabel("Headline 1").blur();
}

async function publish(page: Page, campaign: RegExp, shotName: string) {
  await expect(page.getByText("All edits saved")).toBeVisible();
  const errors = page.getByText(/^\d+ errors?$/);
  if (await errors.count()) throw new Error(`Editor has errors:\n${await page.locator("body").ariaSnapshot()}`);
  await shot(page, shotName, false);
  await page.getByRole("button", { name: "Publish", exact: true }).last().click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.getByText("Review and publish").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/campaigns/, { timeout: 30_000 });
  await expect(page.getByRole("row", { name: campaign })).toContainText(/In review|Learning|Active/);
}

test("Meta: Advantage+ sales campaign", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await connectDataset(page, "Northloop Website", "https://northloopwear.com");
  await create(page, "Sales", /^Advantage\+ sales campaign/);
  await page.getByRole("button", { name: /^New Sales Ad Set/ }).click();
  await page.getByLabel("Dataset", { exact: true }).selectOption({ index: 1 });
  await page.getByRole("button", { name: /^New Sales Ad Draft/ }).click();
  await brandAd(page, /^Hiker in a sage rain shell/, "Built for Portland rain. Recycled shells that pack down to nothing.", "Shop the Cascade Rain Shell");
  await publish(page, /Sales Campaign/, "70-meta-advantage-sales");
  errs.assertNone();
});

async function leadsCampaign(page: Page, shotName: string) {
  // Instant forms: build and publish a form (only published forms can run).
  await page.goto("/meta/instant_forms");
  await page.getByRole("button", { name: "Create form" }).first().click();
  await page.locator("dialog[open]").getByLabel("Form name").fill("Free quote");
  await page.locator("dialog[open]").getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Free quote" })).toBeVisible();
  await page.getByLabel("Link URL").fill("https://dustwrenclt.com/privacy");
  await page.getByLabel("Link URL").blur();
  await shot(page, "71-meta-instant-form", false);
  await page.getByRole("button", { name: "Publish" }).first().click();
  await page.goto("/meta/instant_forms");
  await expect(page.getByRole("row", { name: /Free quote/ })).toContainText(/Published|Active/);
  await create(page, "Leads", /^Manual leads campaign/);
  await page.getByRole("button", { name: /^New Leads Ad Set/ }).click();
  await page.getByRole("radio", { name: /^Instant forms/ }).first().check();
  await page.getByRole("button", { name: /^New Leads Ad Draft/ }).click();
  await brandAd(page, /^Two cleaners in teal aprons/, "Spotless home, zero hassle. Book a vetted, insured cleaner in 60 seconds.", "Get a free cleaning quote");
  await page.getByLabel("Instant form").selectOption({ label: "Free quote" });
  await publish(page, /New Leads Campaign/, shotName);
}

test("Meta: Leads campaign with an instant form", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Dustwren Cleaning");
  await leadsCampaign(page, "72-meta-leads-editor");
  errs.assertNone();
});

test("Meta: download leads from the forms library (by date range, then new leads only)", async ({ page }, info) => {
  test.setTimeout(400_000);
  const errs = watchErrors(page);
  await onboard(page, "Dustwren Cleaning");
  await leadsCampaign(page, "72b-meta-leads-download-editor");
  await fastForward(page, "week");
  await page.goto("/meta/instant_forms");
  const row = page.getByRole("row", { name: /Free quote/ });
  // Columns: Form name, Status, Type, Page, Leads, Created.
  await expect(row.locator("td").nth(4)).not.toHaveText("0");
  const openDialog = async () => {
    await row.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Download leads" }).click();
    const d = page.locator("dialog[open]");
    await expect(d.getByText("Download leads").first()).toBeVisible();
    return d;
  };
  let d = await openDialog();
  await expect(d.getByRole("radio", { name: /^Download new leads/ })).toBeVisible();
  await expect(d.getByText(/haven't downloaded leads from this form yet/)).toBeVisible();
  await d.getByRole("radio", { name: /^Download by date range/ }).check();
  await d.getByRole("combobox").selectOption("last_7d");
  await shot(page, "72c-meta-leads-download", false);
  const [dl] = await Promise.all([page.waitForEvent("download"), d.getByRole("button", { name: "Download CSV" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^Free_quote_leads_\d{4}-\d{2}-\d{2}\.csv$/);
  const file = info.outputPath(dl.suggestedFilename());
  await dl.saveAs(file);
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  expect(lines.length, "a header plus at least one lead").toBeGreaterThan(1);
  expect(lines[0]).toMatch(/^"?id"?,"?created_time"?/);
  expect(lines[0]).toMatch(/lead_status"?$/);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // "Download new leads" now counts from the last download: nothing new until more leads arrive.
  d = await openDialog();
  await d.getByRole("radio", { name: /^Download new leads/ }).check();
  await expect(d.getByText(/Leads received since your last download/)).toBeVisible();
  await expect(d.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  await d.getByRole("button", { name: "Cancel" }).click();
  errs.assertNone();
});

test("Meta: review coaching tip on a rejection the reviewer got wrong, gone once a review is requested", async ({ page }) => {
  test.setTimeout(300_000);
  const errs = watchErrors(page);
  await page.goto("/learn/meta-rejected-ad-appeal");
  await page.getByRole("button", { name: "Start scenario" }).click();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 90_000 });
  // The scenario's workspace is saved to IndexedDB on a debounce: write it before the full-page load below.
  await settle(page);
  await page.goto("/meta/account_quality");
  const item = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Daily greens - product" }) });
  await expect(item).toBeVisible();
  const tips = page.getByRole("complementary").filter({ hasText: "About this rejection" });
  // Coaching shows only for the reviewer's mistake, not for the ad that really broke a policy.
  await expect(tips).toHaveCount(1);
  await expect(item.getByRole("complementary")).toContainText("About this rejection");
  await shot(page, "76-meta-review-coaching", false);
  await item.getByRole("button", { name: "Request review" }).click();
  await expect(tips).toHaveCount(0);
  errs.assertNone();
});

test("Meta: catalog items from the product list and a scheduled data feed, then Advantage+ catalog ads", async ({ page }) => {
  test.setTimeout(300_000);
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await connectDataset(page, "Northloop Website", "https://northloopwear.com");
  await page.goto("/meta/commerce");
  await page.getByRole("button", { name: "Create catalog" }).first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.locator("a[href*='/meta/commerce/catalogs/']").first().click();
  await expect(page).toHaveURL(/\/meta\/commerce\/catalogs\/[^/]+/);
  const base = new URL(page.url()).pathname.split("/").slice(0, 5).join("/");
  // Items: generated from the business's product list, like a feed import.
  await page.goto(`${base}/items`);
  await page.getByRole("button", { name: "Add items" }).first().click();
  const add = page.locator("dialog[open]");
  await add.getByRole("button", { name: "Add items" }).first().click();
  await expect(add).toHaveCount(0);
  await expect(page.getByRole("row")).not.toHaveCount(0);
  // Data sources: a scheduled data feed upload.
  await page.goto(`${base}/data_sources`);
  await page.getByRole("button", { name: "Add items (data source)" }).click();
  const feed = page.locator("dialog[open]");
  await feed.getByLabel("Data source name").fill("Northloop product feed");
  await feed.getByLabel("Feed URL").fill("https://northloopwear.com/feeds/products.csv");
  await feed.getByLabel("Repeat").selectOption("hourly");
  await feed.getByRole("button", { name: "Add", exact: true }).click();
  await expect(feed).toHaveCount(0);
  const feedRow = page.getByRole("row", { name: /Northloop product feed/ });
  await expect(feedRow).toContainText("Data feed (scheduled)");
  await fastForward(page, "hour");
  await fastForward(page, "hour");
  await expect(feedRow.locator("td").nth(3)).not.toHaveText("0");
  await shot(page, "77-meta-catalog-feed", false);
  // A product set (all items) for the ad set to show.
  await page.goto(`${base}/sets`);
  await page.getByRole("button", { name: "Create set" }).first().click();
  const set = page.locator("dialog[open]");
  await set.getByLabel("Set name").fill("All products");
  await set.getByRole("button", { name: "Create", exact: true }).click();
  await expect(set).toHaveCount(0);
  await expect(page.getByText("All products").first()).toBeVisible();
  // A Sales campaign that uses the catalog: Advantage+ catalog ads.
  await create(page, "Sales", /^Manual sales campaign/);
  await page.getByRole("switch", { name: "Catalog" }).click();
  await expect(page.getByRole("switch", { name: "Catalog" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: /^New Sales Ad Set/ }).click();
  await page.getByLabel("Dataset", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("Product set", { exact: true }).selectOption({ label: "All products" });
  await page.getByRole("button", { name: /^New Sales Ad Draft/ }).click();
  await page.getByRole("radio", { name: /^Advantage\+ catalog ads/ }).check();
  await expect(page.getByLabel("Catalog media style")).toBeVisible();
  await page.getByLabel("Primary text 1").fill("Rain-ready layers, picked for you.");
  await page.getByLabel("Primary text 1").blur();
  await page.getByLabel("Headline 1").fill("Shop Northloop");
  await page.getByLabel("Headline 1").blur();
  await publish(page, /New Sales Campaign/, "78-meta-catalog-ads-editor");
  errs.assertNone();
});

test("Meta: App promotion campaign", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Tempowyn");
  // Business settings > Apps: register the app the campaign promotes.
  await page.goto("/meta/business_settings/apps");
  await page.getByRole("button", { name: "Add" }).click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("App name").fill("Tempowyn: Run Coach");
  await d.getByRole("button", { name: "Add app" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText("Tempowyn: Run Coach").first()).toBeVisible();
  await create(page, "App promotion", /^Manual app promotion campaign/);
  await page.getByRole("button", { name: /^New App promotion Ad Set/ }).click();
  await expect(page.getByLabel("App", { exact: true })).toHaveValue(/.+/);
  await page.getByRole("button", { name: /^New App promotion Ad Draft/ }).click();
  await brandAd(page, /Tempowyn logo/, "Couch to 5K with a coach in your ear. Your first run starts today.", "Try Tempowyn free for 7 days");
  await publish(page, /New App promotion Campaign/, "73-meta-app-editor");
  errs.assertNone();
});

test("Meta media library: create a reusable ad creative", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await page.goto("/meta/media_library");
  await page.getByRole("button", { name: "Add brand assets" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: /^Hiker in a sage rain shell/ }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "Close" }).click().catch(() => undefined);
  await page.getByRole("tab", { name: /Ad creatives/ }).click();
  await page.getByRole("button", { name: "Create ad creative" }).first().click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("Ad creative name").fill("Rain shell, square");
  await d.getByRole("listbox", { name: "Media library" }).getByRole("option").first().click();
  await d.getByLabel("Primary text").fill("Recycled rain shells that pack down to nothing.");
  await d.getByLabel("Website URL").fill("https://northloopwear.com/rain");
  await d.getByRole("button", { name: "Create", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText("Rain shell, square").first()).toBeVisible();
  await shot(page, "75b-meta-ad-creatives", false);
  errs.assertNone();
});

test("Meta: excluding a manual placement turns on limited spending, managed per placement", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await create(page, "Traffic");
  await page.getByRole("button", { name: /^New Traffic Ad Set/ }).click();
  await page.getByRole("radio", { name: /^Manual placements/ }).check();
  await page.getByRole("checkbox", { name: /^Facebook Marketplace/ }).uncheck();
  const box = page.getByTestId("limited-spend");
  const all = box.getByRole("checkbox", { name: /^Allow limited spending to excluded placements/ });
  await expect(all).toBeChecked();
  await box.getByRole("button", { name: "Manage excluded placements" }).click();
  const one = box.getByRole("list", { name: "Excluded placements" }).getByRole("checkbox", { name: /^Facebook Marketplace/ });
  await expect(one).toBeChecked();
  await one.uncheck();
  await expect(all).not.toBeChecked();
  await all.check();
  await expect(one).toBeChecked();
  errs.assertNone();
});

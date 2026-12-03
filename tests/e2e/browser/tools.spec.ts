// Tools beyond campaign creation: Events Manager test events (Conversions API), automated rules,
// experiments on both platforms (in scenario worlds that already have campaigns), billing on both
// platforms, and Google advertiser + financial services verification.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { connectDataset, onboard, settle, shot, watchErrors } from "./helpers.ts";

/** Start a guided scenario from its brief and wait for the world to be ready (and saved). */
async function startScenario(page: Page, id: string, platform: "meta" | "google") {
  await page.goto(`/learn/${id}`);
  await page.getByRole("button", { name: "Start scenario" }).click();
  await expect(page).toHaveURL(new RegExp(`/${platform}/`), { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 60_000 });
  await settle(page);
}

test("Events Manager: Test events with a browser event and a Conversions API server event", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await connectDataset(page, "Northloop Website", "https://northloopwear.com");
  await page.getByRole("button", { name: "Test events" }).click();
  await expect(page).toHaveURL(/\/test_events/);
  await page.getByRole("button", { name: "Start testing" }).click();
  await expect(page.getByText(/^TEST\d+$/)).toBeVisible();
  await page.getByRole("button", { name: "Send browser event" }).click();
  // Server events: submit the prefilled Graph payload (POST /<dataset>/events).
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText(/events_received/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Received events" })).toBeVisible();
  await expect(page.getByText("Waiting for activity")).toHaveCount(0);
  await shot(page, "74-meta-test-events", false);
  // A broken payload gets a Graph-style error, not a crash.
  await page.getByLabel("Conversions API payload").fill('{"data": []}');
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText(/\(#100\)|Invalid parameter/).first()).toBeVisible();
  errs.assertNone();
});

test("Meta automated rule: create a rule and see it listed", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");
  await page.goto("/meta/adsmanager/rules");
  await page.getByRole("button", { name: "Create rule" }).first().click();
  const d = page.locator("dialog[open]");
  await d.getByLabel("Rule name").fill("Turn off ad sets with no results");
  await d.getByRole("button", { name: "Create", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText("Turn off ad sets with no results").first()).toBeVisible();
  await shot(page, "75-meta-rules", false);
  errs.assertNone();
});

test("Meta A/B test on existing ad sets (scenario world), and a reload keeps the world", async ({ page }) => {
  const errs = watchErrors(page);
  await startScenario(page, "meta-advantage-plus-vs-manual", "meta");
  await page.reload();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 30_000 });
  await page.goto("/meta/experiments/new");
  await page.getByRole("checkbox", { name: /^Outdoor \+ hiking/ }).check();
  await page.getByRole("checkbox", { name: /^Clothing \+ shopping/ }).check();
  await page.getByLabel("Test name").fill("Interests: outdoor vs clothing");
  await page.getByRole("button", { name: /^(Publish|Create|Publish test|Create test)$/ }).last().click();
  await expect(page).toHaveURL(/\/meta\/experiments\/(?!new)/);
  await expect(page.getByText("Interests: outdoor vs clothing").first()).toBeVisible();
  await shot(page, "76-meta-ab-test", false);
  errs.assertNone();
});

test("Google custom experiment on a Search campaign (scenario world)", async ({ page }) => {
  const errs = watchErrors(page);
  await startScenario(page, "google-wasted-search-terms", "google");
  await page.goto("/google/aw/experiments/new");
  await page.getByRole("button", { name: /^Custom experiment Test bidding/ }).click();
  await page.getByLabel("Experiment name").fill("Phrase match trial");
  await page.getByLabel("Base campaign").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save and edit trial" }).click();
  await page.goto("/google/aw/experiments");
  await expect(page.getByText("Phrase match trial").first()).toBeVisible();
  await shot(page, "77-google-experiments", false);
  errs.assertNone();
});

test("Billing: Meta add funds, Google billing pages, advertiser and financial services verification", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Mesavane Home Lending");
  // Meta: prepaid ledger shows the opening paper money; adding funds adds a row.
  await page.goto("/meta/billing_hub");
  await expect(page.getByRole("row", { name: /Funds added \(opening paper money\)/ })).toBeVisible();
  await page.getByRole("button", { name: "Add funds" }).first().click();
  const d = page.locator("dialog[open]");
  await d.getByRole("textbox").first().fill("250");
  await d.getByRole("button", { name: /^(Add funds|Add|Continue|Review)$/ }).last().click();
  await expect(page.getByText("$10,250.00").first()).toBeVisible();
  await shot(page, "78-meta-billing", false);

  // Google: summary, transactions and settings render.
  for (const p of ["summary", "transactions", "settings", "documents"]) {
    await page.goto(`/google/aw/billing/${p}`);
    await expect(page.locator("#google-main h1").first()).toBeVisible();
  }
  // Advertiser verification, then financial services verification (a lender).
  await page.goto("/google/aw/billing/verification");
  await page.getByLabel("Legal name of your organization").fill("Mesavane Home Lending LLC");
  const verify = page.locator("section, div").filter({ has: page.getByRole("heading", { name: "Start verification" }) }).last();
  for (let i = 0; i < 4 && (await verify.getByRole("button", { name: "Continue" }).count()); i++) await verify.getByRole("button", { name: "Continue" }).click();
  const submitVerification = verify.getByRole("button", { name: /^Submit/ });
  if (await submitVerification.count()) await submitVerification.click();
  await expect(page.getByText(/Not started/).first()).toBeVisible(); // financial services is still not started
  await page.getByRole("button", { name: "Start financial services verification" }).click();
  await page.getByLabel("Legal name of the regulated business").fill("Mesavane Home Lending LLC");
  await page.getByLabel("Regulator or licensing authority").fill("Financial Conduct Authority");
  await page.getByLabel("License or registration number").fill("FRN 123456");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText("Under review").first()).toBeVisible();
  await expect(page.getByText("Countries: United Kingdom")).toBeVisible();
  await shot(page, "79-google-verification", false);
  errs.assertNone();
});

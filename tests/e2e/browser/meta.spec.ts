// Landing -> onboarding -> Meta Ads (simulated): dataset in Events Manager, Sales campaign with an
// ad set and ad, publish, fast-forward 7 days, read results and statuses in Ads Manager.
import { test, expect } from "./fixtures.ts";
import { writeFileSync } from "node:fs";
import { fastForward, onboard, readState, shot, watchErrors } from "./helpers.ts";

test("landing page and onboarding with a fictional brand", async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("sandbox");
  await expect(page.getByText(/not affiliated with, endorsed by or sponsored by Meta Platforms/).first()).toBeVisible();
  await expect(page.getByText(/Paper money only/).first()).toBeVisible();
  await shot(page, "01-landing");
  await page.locator("#start").click();
  await expect(page).toHaveURL(/\/onboarding/);
  await shot(page, "02-onboarding-brand", false);
  await onboard(page, "Brindlebowl", { chaos: "Realistic" });
  await shot(page, "03-onboarding-done");
  await page.getByRole("button", { name: "Go to Home" }).click();
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByRole("button", { name: /Paper money: \$20,000/ })).toBeVisible();
  await shot(page, "04-home");
  errs.assertNone();
});

test("Meta: Sales campaign, publish, fast-forward, results in Ads Manager", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");

  // Events Manager: a website dataset with the Meta Pixel and Conversions API.
  await page.goto("/meta/events_manager/connect");
  await page.getByRole("button", { name: /^Web/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Dataset name").fill("Northloop Website");
  await page.getByLabel("Website URL").fill("https://northloopwear.com");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Conversions API and Meta Pixel").click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page.getByText("Your dataset is set up")).toBeVisible();
  await page.goto("/meta/events_manager");
  await expect(page.getByText("Northloop Website").first()).toBeVisible();
  await shot(page, "10-meta-events-manager", false);

  // Ads Manager: + Create -> Sales -> Manual sales campaign.
  await page.goto("/meta");
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/campaigns/);
  await expect(page.getByText("Meta Ads (simulated)").first()).toBeVisible();
  await page.getByRole("button", { name: "Create", exact: true }).first().click();
  await page.getByRole("radio", { name: "Sales" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^Manual sales campaign/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/edit/);
  await expect(page.getByLabel("Campaign name")).toHaveValue("New Sales Campaign");
  await shot(page, "11-meta-editor-campaign", false);

  // Ad set: pick the dataset (Purchase is tracked).
  await page.getByRole("button", { name: /^New Sales Ad Set/ }).click();
  const dataset = page.getByLabel("Dataset", { exact: true });
  await dataset.selectOption({ index: 1 });
  await shot(page, "12-meta-editor-adset");

  // Ad: brand image, primary text, headline.
  await page.getByRole("button", { name: /^New Sales Ad Draft/ }).click();
  await page.getByRole("button", { name: "Add media" }).click();
  await page.getByRole("tab", { name: /Brand assets/ }).click();
  await page.getByRole("button", { name: /^Hiker in a sage rain shell/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Primary text 1").fill("Built for Portland rain. Recycled shells that pack down to nothing. Free returns.");
  await page.getByLabel("Primary text 1").blur();
  await page.getByLabel("Headline 1").fill("Shop the Cascade Rain Shell");
  await page.getByLabel("Headline 1").blur();
  await expect(page.getByText("All edits saved")).toBeVisible();
  await expect(page.getByText(/\d+ errors?$/)).toHaveCount(0);
  await shot(page, "13-meta-editor-ad");

  // Publish from the editor footer, then confirm in the Review and publish dialog.
  await page.getByRole("button", { name: "Publish", exact: true }).last().click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog.getByText("Review and publish").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page).toHaveURL(/\/meta\/adsmanager\/manage\/campaigns/, { timeout: 30_000 });

  await page.goto("/meta/adsmanager/manage/campaigns");
  const row = page.getByRole("row", { name: /New Sales Campaign/ });
  await expect(row).toContainText(/In review|Learning|Active/);
  await shot(page, "14-meta-published", false);

  // Fast-forward a week: review completes, delivery starts, results land.
  await fastForward(page, "week");
  await page.getByRole("button", { name: "Refresh" }).click();
  if (process.env.E2E_DUMP) writeFileSync(process.env.E2E_DUMP, JSON.stringify(await readState(page)));
  await expect(row).toContainText(/Learning|Active/);
  await expect(row).toContainText("Website purchases");
  const spentText = await row.innerText();
  expect(spentText).toMatch(/\$\d{2,3}\.\d{2}/);
  await shot(page, "15-meta-campaigns-after-7d");

  // Ad sets and ads tabs.
  await page.getByRole("tab", { name: /^Ad sets/ }).click();
  await expect(page.getByRole("row", { name: /New Sales Ad Set/ })).toContainText(/Learning|Active/);
  await shot(page, "16-meta-adsets-after-7d", false);
  await page.getByRole("tab", { name: /^Ads/ }).click();
  await expect(page.getByRole("row", { name: /New Sales Ad/ }).first()).toContainText(/Active|Learning/);
  await shot(page, "17-meta-ads-after-7d", false);

  // Purchases were reported (tracked event + a week of delivery at $20/day).
  await page.getByRole("tab", { name: /^Campaigns/ }).click();
  const results = Number(/([\d,]+)\s*Website purchases/.exec(await row.innerText())?.[1]?.replace(/,/g, "") ?? "0");
  expect(results).toBeGreaterThan(0);

  // Home dashboard agrees with Ads Manager.
  await page.goto("/home");
  await expect(page.getByText("Meta Ads (simulated)").first()).toBeVisible();
  await page.waitForTimeout(2000); // chart entry animation
  await shot(page, "18-home-after-meta");
  errs.assertNone();
});

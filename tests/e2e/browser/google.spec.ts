// Google Ads (simulated): Search campaign with keywords and a responsive search ad through the
// real "New campaign" flow, fast-forward a week, then read campaign, keyword and search term stats.
import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { writeFileSync } from "node:fs";
import { fastForward, onboard, readState, shot, watchErrors } from "./helpers.ts";

const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true }).click();

test("Google: Search campaign with keywords + RSA, fast-forward, search terms and keyword stats", async ({ page }) => {
  const errs = watchErrors(page);
  await onboard(page, "Northloop");

  await page.goto("/google");
  await expect(page).toHaveURL(/\/google\/aw\/overview/);
  await expect(page.getByText("(simulated)").first()).toBeVisible();
  await shot(page, "20-google-overview", false);

  await page.goto("/google/aw/campaigns/new");
  await page.getByRole("button", { name: /^Website traffic/ }).click();
  await page.getByRole("button", { name: /^Search Reach people/ }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // 1 Bidding: focus on clicks (Maximize clicks).
  await page.locator("main select").first().selectOption("CLICKS");
  await expect(page.getByText("Get as many clicks as possible within your budget.")).toBeVisible();
  await next(page);
  // 2 Campaign settings, 3 AI Max: defaults.
  await expect(page.getByRole("heading", { name: "Campaign settings" }).first()).toBeVisible();
  await next(page);
  await expect(page.getByText("AI Max for Search campaigns")).toBeVisible();
  await next(page);

  // 4 Keywords and ads.
  await page.locator("main textarea").first().fill('"rain jacket"\n[womens rain jacket]\n[mens rain jacket]\n"recycled puffer jacket"\nwaterproof jacket');
  await expect(page.getByText("5 keywords")).toBeVisible();
  await page.locator("main input[placeholder='https://www.example.com']").nth(1).fill("https://northloopwear.com/rain");
  const headlines = ["Northloop Rain Shells", "Recycled, Packable Jackets", "Free Returns, Ships Fast", "Seam-Sealed Rain Jackets"];
  for (const [i, h] of headlines.slice(0, 3).entries()) await page.locator(`[placeholder='Headline ${i + 1}']`).fill(h);
  await page.locator("[placeholder='Description 1']").fill("Portland-made rain shells from recycled fabrics. Light, packable and fully seam sealed.");
  await page.locator("[placeholder='Description 2']").fill("Shop women's and men's rain jackets. Free shipping over $75 and free returns.");
  await shot(page, "21-google-keywords-and-ads");
  await next(page);
  // 5 Assets: optional.
  await next(page);
  // 6 Budget: custom $40/day.
  await page.locator("main input[placeholder='0.00']").fill("40");
  await page.locator("main input[placeholder='0.00']").blur();
  await next(page);
  // 7 Review.
  await expect(page.getByText("Your campaign is ready to publish")).toBeVisible();
  await expect(page.getByText("$40.00/day")).toBeVisible();
  await expect(page.getByText("No policy issues found in your ad text")).toBeVisible();
  await shot(page, "22-google-review");
  await page.getByRole("button", { name: "Publish campaign" }).click();
  await expect(page.getByText("You've published your campaign")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("link", { name: "Go to campaigns" }).click();
  await expect(page.getByRole("link", { name: "Search-Website traffic-1" })).toBeVisible();

  await fastForward(page, "week");
  if (process.env.E2E_DUMP) writeFileSync(`${process.env.E2E_DUMP}-${test.info().repeatEachIndex}.json`, JSON.stringify(await readState(page)));
  await page.goto("/google/aw/campaigns");
  const row = page.getByRole("row", { name: /Search-Website traffic-1/ });
  await expect(row).toContainText(/Eligible|Limited by budget|Learning/);
  await expect(row).toContainText("$40.00/day");
  await shot(page, "23-google-campaigns-after-7d", false);
  // Interactions = clicks for Search (implied metric).
  const clicksCard = await page.getByRole("button", { name: /^Clicks/ }).first().innerText();
  const clicks = Number(/([\d,]+)/.exec(clicksCard)?.[1]?.replace(/,/g, ""));
  if (!(clicks > 0)) {
    // Rare zero-delivery seen once in a full run: keep the world for diagnosis.
    await test.info().attach("state.json", { body: JSON.stringify(await readState(page)), contentType: "application/json" });
  }
  expect(clicks).toBeGreaterThan(0);

  // Edit side panel: rename the campaign from the campaigns table.
  await page.getByRole("button", { name: "Edit Search-Website traffic-1" }).click();
  const panel = page.getByRole("dialog", { name: "Edit campaign" });
  await expect(panel.getByLabel("Campaign name")).toHaveValue("Search-Website traffic-1");
  await shot(page, "23b-google-edit-panel", false);
  await panel.getByLabel("Campaign name").fill("Search - Rain jackets");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "Search - Rain jackets" })).toBeVisible();

  await page.goto("/google/aw/keywords");
  const kw = page.getByRole("row", { name: /"rain jacket"/ });
  await expect(kw).toContainText("Phrase match");
  await expect(kw).toContainText(/\$\d+\.\d{2}/);
  await expect(page.getByRole("row", { name: /Total: Keywords/ })).toBeVisible();
  await shot(page, "24-google-keywords-after-7d", false);

  await page.goto("/google/aw/searchterms");
  await expect(page.getByRole("columnheader", { name: "Search term" })).toBeVisible();
  const termRows = page.getByRole("row").filter({ hasText: "Search - Rain jackets" });
  expect(await termRows.count()).toBeGreaterThan(3);
  await expect(page.getByText(/Phrase match|Exact match|AI Max/).first()).toBeVisible();
  await shot(page, "25-google-search-terms-after-7d", false);
  errs.assertNone();
});

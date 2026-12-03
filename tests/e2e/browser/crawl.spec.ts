// Visits every static route (after onboarding; empty states must render too), then every dynamic route
// with real ids created during the test (scenario worlds plus entities made through the UI), with chaos
// at "Realistic". Fails on uncaught errors, console errors or Next error pages. Also checks phone and
// tablet widths for horizontal scroll, and that injected API errors render as readable messages.
// Regenerate the static list when routes change:
//   find apps/web/src/app -name page.tsx | grep -v "\[" ...
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures.ts";
import { fastForward, onboard, readState, setChaos, settle, shot, watchErrors } from "./helpers.ts";

const ROUTES = [
  "/",
  "/google",
  "/google/aw/accountaccess",
  "/google/aw/accountsettings",
  "/google/aw/adgroups",
  "/google/aw/adgroups/new",
  "/google/aw/adpreview",
  "/google/aw/ads",
  "/google/aw/ads/edit",
  "/google/aw/ads/new",
  "/google/aw/adschedule",
  "/google/aw/assetgroups",
  "/google/aw/assetgroups/edit",
  "/google/aw/assetgroups/new",
  "/google/aw/assetlibrary",
  "/google/aw/assets",
  "/google/aw/assets/new",
  "/google/aw/auctioninsights",
  "/google/aw/audiencemanager",
  "/google/aw/audiences",
  "/google/aw/audiences/new",
  "/google/aw/bidstrategies",
  "/google/aw/bidstrategies/advanced",
  "/google/aw/billing",
  "/google/aw/billing/documents",
  "/google/aw/billing/promotions",
  "/google/aw/billing/settings",
  "/google/aw/billing/summary",
  "/google/aw/billing/transactions",
  "/google/aw/billing/verification",
  "/google/aw/brandlists",
  "/google/aw/campaigns",
  "/google/aw/campaigns/new",
  "/google/aw/changehistory",
  "/google/aw/channels",
  "/google/aw/contentsuitability",
  "/google/aw/conversions",
  "/google/aw/conversions/customgoals",
  "/google/aw/conversions/detail",
  "/google/aw/conversions/new",
  "/google/aw/conversions/settings",
  "/google/aw/datamanager",
  "/google/aw/demographics",
  "/google/aw/devices",
  "/google/aw/exclusionlists",
  "/google/aw/experiments",
  "/google/aw/experiments/new",
  "/google/aw/goals",
  "/google/aw/googletag",
  "/google/aw/insights",
  "/google/aw/keywordplanner",
  "/google/aw/keywordplanner/forecast",
  "/google/aw/keywordplanner/ideas",
  "/google/aw/keywordplanner/plans",
  "/google/aw/keywords",
  "/google/aw/keywords/negative",
  "/google/aw/keywords/new",
  "/google/aw/labels",
  "/google/aw/landingpages",
  "/google/aw/leads",
  "/google/aw/linkedaccounts",
  "/google/aw/locations",
  "/google/aw/notifications",
  "/google/aw/onboarding",
  "/google/aw/overview",
  "/google/aw/placements",
  "/google/aw/policymanager",
  "/google/aw/productgroups",
  "/google/aw/products",
  "/google/aw/recommendations",
  "/google/aw/reporteditor",
  "/google/aw/searchterms",
  "/google/aw/settings",
  "/google/aw/sharedbudgets",
  "/google/merchant",
  "/google/merchant/marketing/promotions",
  "/google/merchant/overview",
  "/google/merchant/performance",
  "/google/merchant/products",
  "/google/merchant/products/detail",
  "/google/merchant/products/needs-attention",
  "/google/merchant/settings/apps-services",
  "/google/merchant/settings/business-info",
  "/google/merchant/settings/data-sources",
  "/google/merchant/settings/shipping-returns",
  "/home",
  "/learn",
  "/meta",
  "/meta/account_quality",
  "/meta/ads_library",
  "/meta/adsmanager/account_overview",
  "/meta/adsmanager/audiences",
  "/meta/adsmanager/history",
  "/meta/adsmanager/manage/ads",
  "/meta/adsmanager/manage/adsets",
  "/meta/adsmanager/manage/campaigns",
  "/meta/adsmanager/manage/edit",
  "/meta/adsmanager/opportunities",
  "/meta/adsmanager/reporting",
  "/meta/adsmanager/rules",
  "/meta/adsmanager/settings",
  "/meta/all_tools",
  "/meta/billing",
  "/meta/billing_hub",
  "/meta/business_settings",
  "/meta/commerce",
  "/meta/events_manager",
  "/meta/events_manager/connect",
  "/meta/events_manager/custom_conversions",
  "/meta/experiments",
  "/meta/experiments/new",
  "/meta/instant_forms",
  "/meta/leads_center",
  "/meta/media_library",
  "/meta/notifications",
  "/onboarding",
  "/settings",
];

// Ids that don't exist must show a not-found state, not crash.
const MISSING = ["/meta/experiments/000", "/meta/instant_forms/000", "/meta/commerce/catalogs/000", "/meta/events_manager/datasets/000", "/meta/adsmanager/reporting/000", "/learn/no-such-scenario"];


async function crawl(page: Page, routes: string[], prefix: string) {
  const failures: string[] = [];
  for (const route of routes) {
    const errs = watchErrors(page);
    const res = await page.goto(route, { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const body = await page.locator("body").innerText();
    const status = res?.status() ?? 0;
    const crashed = /Application error|Unhandled Runtime Error|This page couldn.t load|Something went wrong!|\[object Object\]/i.test(body);
    if (status >= 500 || crashed || errs.errors.length) failures.push(`${route} [${status}] ${crashed ? "crashed " : ""}${errs.errors.join(" | ").slice(0, 400)}`);
    page.removeAllListeners("pageerror");
    page.removeAllListeners("console");
    await shot(page, `${prefix}${route.replace(/[/?=&]/g, "_") || "_root"}`, false);
  }
  expect(failures, failures.join("\n")).toEqual([]);
}

async function startScenario(page: Page, id: string) {
  await page.goto(`/learn/${id}`);
  await page.getByRole("button", { name: "Start scenario" }).click();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 60_000 });
  await settle(page);
}

test("every static route renders without errors (desktop)", async ({ page }) => {
  test.setTimeout(600_000);
  await onboard(page, "Greenquell Labs");
  await crawl(page, [...ROUTES, ...MISSING], "crawl");
});

type MetaIds = { meta: { datasets: Record<string, unknown>; catalogs: Record<string, unknown>; leadForms: Record<string, unknown>; experiments: Record<string, unknown>; savedReports: Record<string, unknown> } };

test("dynamic Meta routes with real ids, chaos Realistic", async ({ page }) => {
  test.setTimeout(600_000);
  await startScenario(page, "meta-advantage-plus-vs-manual");
  await setChaos(page, "Off");
  // Entities the scenario world doesn't have yet, made through the UI (chaos Off so a transient
  // error can't skip one; the chaos test below covers error rendering).
  await page.goto("/meta/commerce");
  await page.getByRole("button", { name: "Create catalog" }).first().click();
  await page.locator("dialog[open]").getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.goto("/meta/instant_forms");
  await page.getByRole("button", { name: "Create form" }).first().click();
  await page.locator("dialog[open]").getByLabel("Form name").fill("Fit quiz");
  await page.locator("dialog[open]").getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fit quiz" })).toBeVisible();
  await page.goto("/meta/experiments/new");
  await page.getByRole("checkbox", { name: /^Outdoor \+ hiking/ }).check();
  await page.getByRole("checkbox", { name: /^Travel \+ beaches/ }).check();
  await page.getByRole("button", { name: /^(Publish|Create|Publish test|Create test)$/ }).last().click();
  await expect(page).toHaveURL(/\/meta\/experiments\/(?!new)/);
  await page.goto("/meta/adsmanager/reporting");
  await page.getByRole("button", { name: "Create report" }).first().click();
  await page.getByLabel("Report name").fill("Weekly purchases");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/meta\/adsmanager\/reporting\/rpt_/);
  // Then a week at "Realistic": incidents, banners and transient errors may show up while crawling.
  await setChaos(page, "Realistic");
  await fastForward(page, "week");

  const s = await readState<MetaIds>(page);
  const one = (o: Record<string, unknown>, what: string) => {
    const id = Object.keys(o ?? {})[0];
    expect(id, `a ${what} exists`).toBeTruthy();
    return id!;
  };
  const dataset = one(s.meta.datasets, "dataset");
  const catalog = one(s.meta.catalogs, "catalog");
  const DYNAMIC = [
    ...["payment_activity", "payment_methods", "payment_settings"].map((t) => `/meta/billing_hub/${t}`),
    ...["info", "people", "ad_accounts", "pages", "instagram_accounts", "apps", "datasets", "catalogs", "domains", "brand_safety", "ad_authorizations"].map((t) => `/meta/business_settings/${t}`),
    `/meta/events_manager/datasets/${dataset}`,
    ...["overview", "test_events", "diagnostics", "history", "settings"].map((t) => `/meta/events_manager/datasets/${dataset}/${t}`),
    `/meta/commerce/catalogs/${catalog}`,
    `/meta/instant_forms/${one(s.meta.leadForms, "lead form")}`,
    `/meta/experiments/${one(s.meta.experiments, "experiment")}`,
    `/meta/adsmanager/reporting/${one(s.meta.savedReports, "saved report")}`,
    "/meta/adsmanager/manage/campaigns",
    "/meta/adsmanager/manage/adsets",
    "/meta/adsmanager/manage/ads",
    "/meta/account_quality",
    "/meta/notifications",
  ];
  // Every catalog tab the catalog page links to.
  await page.goto(`/meta/commerce/catalogs/${catalog}`);
  const tabs = await page.locator(`a[href*='/meta/commerce/catalogs/${catalog}/']`).evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
  await crawl(page, [...DYNAMIC, ...new Set(tabs)], "dyn");
});

type GoogleIds = { google: { campaigns: Record<string, unknown>; adGroups: Record<string, { campaignId: string }> } };

test("dynamic Google and Learn routes with real ids, chaos Realistic", async ({ page }) => {
  test.setTimeout(600_000);
  await startScenario(page, "google-wasted-search-terms");
  await setChaos(page, "Realistic");
  await fastForward(page, "week");
  const s = await readState<GoogleIds>(page);
  const [campaignId] = Object.keys(s.google.campaigns);
  const adGroupId = Object.entries(s.google.adGroups).find(([, g]) => g.campaignId === campaignId)?.[0];
  expect(campaignId && adGroupId).toBeTruthy();
  const scoped = (path: string) => `${path}?campaignId=${campaignId}`;
  const inGroup = (path: string) => `${path}?campaignId=${campaignId}&adGroupId=${adGroupId}`;
  await page.goto("/learn");
  const learnLinks = [...new Set(await page.locator("a[href^='/learn/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")!)))].filter((h) => /^\/learn\/[a-z0-9-]+$/.test(h));
  expect(learnLinks.length).toBeGreaterThanOrEqual(16);
  const DYNAMIC = [
    ...["overview", "adgroups", "ads", "keywords", "keywords/negative", "searchterms", "settings", "auctioninsights", "landingpages", "changehistory", "recommendations", "insights", "locations", "adschedule", "devices", "demographics", "audiences", "assets"].map((p) => scoped(`/google/aw/${p}`)),
    ...["ads", "keywords", "searchterms", "audiences", "assets"].map((p) => inGroup(`/google/aw/${p}`)),
    ...learnLinks,
    "/learn/google-wasted-search-terms/report",
  ];
  await crawl(page, DYNAMIC, "dyn");
});

test("chaos at its highest: injected API errors show as readable messages, never crashes", async ({ page }) => {
  test.setTimeout(300_000);
  const errs = watchErrors(page);
  await startScenario(page, "meta-advantage-plus-vs-manual");
  await setChaos(page, "Chaos");
  await page.goto("/meta/adsmanager/manage/adsets");
  const toggle = page.getByRole("switch", { name: /Outdoor \+ hiking/ });
  const errorMessage = page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /error|try again|temporarily|unavailable|too many|couldn.t|limit|retry/i });
  let failures = 0;
  for (let i = 0; i < 24; i++) {
    const before = await toggle.getAttribute("aria-checked");
    const shown = await errorMessage.count();
    await toggle.click();
    // Either the switch flips, or a new error message explains why it didn't.
    await expect(async () => {
      const after = await toggle.getAttribute("aria-checked");
      if (after === before && (await errorMessage.count()) <= shown) throw new Error("no change and no error shown");
    }).toPass({ timeout: 15_000 });
    if ((await toggle.getAttribute("aria-checked")) === before) {
      failures++;
      const text = (await errorMessage.last().innerText()).trim();
      expect(text).not.toMatch(/\[object Object\]|\bundefined\b|\bnull\b/);
      expect(text.length).toBeGreaterThan(10);
      if (failures === 1) await shot(page, "80-chaos-error", false);
    }
    await page.waitForTimeout(150);
  }
  // At a 10% injected error rate, 24 attempts in this fixed world include at least one error.
  expect(failures).toBeGreaterThan(0);
  errs.assertNone();
});

test("phone width: landing, onboarding, home, Ads Manager, Google Ads have no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await onboard(page, "Dustwren Cleaning");
  const problems: string[] = [];
  for (const route of ["/", "/onboarding", "/home", "/settings", "/learn", "/meta/adsmanager/manage/campaigns", "/google/aw/overview"]) {
    await page.goto(route, { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await shot(page, `mobile${route.replace(/\//g, "_") || "_root"}`, false);
    if (overflow > 1) problems.push(`${route} scrolls horizontally by ${overflow}px`);
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

test("tablet widths 768 and 1024: key pages have no horizontal scroll", async ({ page }) => {
  test.setTimeout(300_000);
  await onboard(page, "Northloop");
  const pages = ["/", "/home", "/learn", "/settings", "/meta/adsmanager/manage/campaigns", "/meta/events_manager", "/meta/billing_hub", "/google/aw/overview", "/google/aw/campaigns", "/google/aw/campaigns/new", "/google/aw/keywords", "/google/merchant"];
  const problems: string[] = [];
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of pages) {
      await page.goto(route, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await shot(page, `tablet${width}${route.replace(/\//g, "_") || "_root"}`, false);
      if (overflow > 1) problems.push(`${width}px ${route} scrolls horizontally by ${overflow}px`);
    }
  }
  expect(problems, problems.join("\n")).toEqual([]);
});

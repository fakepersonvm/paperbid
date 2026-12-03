// OWNER: scenarios team.
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { CheckSpec, ScenarioDef, SetupWorld } from "../types.ts";
import { rules, SOURCES } from "./common.ts";
import { validGtin } from "../../market/index.ts";

/** A mistyped GTIN: same digits with a wrong check digit, which Merchant Center disapproves as "Incorrect value [gtin]". */
function mistypedGtin(gtin: string | null): string {
  const base = gtin && /^\d{8,14}$/.test(gtin) ? gtin : "0850012345678";
  for (let d = 1; d < 10; d++) {
    const g = base.slice(0, -1) + String((Number(base.at(-1)) + d) % 10);
    if (!validGtin(g)) return g;
  }
  return base.slice(0, -1);
}

function merchantProducts(c: { state: SetupWorld["state"]; run: { refs: Record<string, string> } }) {
  const mid = c.run.refs.merchant;
  return Object.values(c.state.google.merchant.products).filter((p) => p.merchantId === mid);
}

/** Share of the in-stock catalog approved for Shopping ads. Deleted products count as not approved: deleting a
 * disapproved best seller removes the warning, not the problem. */
const approvedShare: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const ps = merchantProducts(c).filter((p) => p.availability !== "out_of_stock");
    const catalog = Math.max(ps.length, Number(c.run.refs.inStockCount ?? 0));
    if (!catalog) return { score: 0, detail: "No products in Merchant Center" };
    const ok = ps.filter((p) => p.status.shoppingAds === "APPROVED" || p.status.shoppingAds === "LIMITED").length;
    const share = ok / catalog;
    const gone = catalog - ps.length;
    return { score: share >= 0.95 ? 1 : Math.max(0, (share - 0.5) / 0.45), value: share, detail: `${ok} of ${catalog} in-stock products approved for Shopping ads${gone ? ` (${gone} deleted)` : ""}` };
  },
};

/** The three disapproved best sellers were fixed (not deleted). */
const fixedTopSellers: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const keys = ["productGtin", "productPrice", "productImage"].map((r) => c.run.refs[r]!);
    const ps = keys.map((k) => c.state.google.merchant.products[k]);
    const fixed = ps.filter((p) => p && (p.status.shoppingAds === "APPROVED" || p.status.shoppingAds === "LIMITED" || (p.status.shoppingAds === "UNDER_REVIEW" && !p.issues.some((i) => i.severity === "DISAPPROVED")))).length;
    const deleted = ps.filter((p) => !p).length;
    return { score: fixed / 3, value: fixed, detail: `${fixed}/3 best sellers fixed${deleted ? `, ${deleted} deleted` : ""}` };
  },
};

export const googlePmaxFeed: ScenarioDef = {
  id: "google-pmax-feed-disapprovals",
  version: 4,
  title: "Performance Max with a broken feed",
  platforms: ["google"],
  difficulty: "advanced",
  estMinutes: 30,
  skills: ["Performance Max", "Merchant Center", "Product disapprovals", "Feed quality", "ROAS"],
  brandTemplateId: "brindlebowl",
  brief: {
    summary: "Brindlebowl's best sellers were disapproved in Merchant Center and Performance Max is limping. Fix the feed.",
    role: "You run ecommerce marketing at Brindlebowl.",
    context:
      "A feed update two weeks ago broke three best sellers: one got a mistyped GTIN, one shows a different price on the website than in the feed, and one uploaded an 80×80 thumbnail as its main image. Performance Max still spends, but on the leftovers, and return on ad spend dropped.",
    problem: "\"Our top products disappeared from Shopping. ROAS tanked. I need them back.\"",
    constraints: ["14 sim days.", "Keep Performance Max running.", "No new money."],
    facts: [
      { label: "Target ROAS (conv. value / cost)", value: "≥ 2.0x" },
      { label: "Where to look", value: "Merchant Center > Products > Needs attention" },
    ],
    startHere: { label: "Open Merchant Center products", href: "/google/merchant/products" },
  },
  setup: {
    seed: 5505,
    startAt: "2027-04-05T09:00:00.000Z",
    historyDays: 14,
    steps: [
      googleAccount({ name: "Brindlebowl", funds: 20000, conversions: [{ key: "purchase", name: "Purchase", category: "PURCHASE" }] }),
      {
        note: "Merchant Center account, linked, with the brand catalog",
        run(w) {
          const b = w.state.brands[w.ref("brand")]!;
          const { merchantId } = w.cmd<{ merchantId: string }>("google.merchant.account.create", { name: "Brindlebowl", businessName: b.name, website: b.website });
          w.refs.merchant = merchantId;
          w.tryCmd("google.merchant.website.verifyAndClaim", { merchantId });
          w.tryCmd("google.merchant.businessInfo.update", { merchantId, shippingConfigured: true, returnPolicyConfigured: true, phoneVerified: true });
          w.cmd("google.merchant.link.request", { merchantId, customerId: w.ref("google") });
          w.cmd("google.merchant.link.accept", { customerId: w.ref("google"), merchantId });
          const { dataSourceId } = w.cmd<{ dataSourceId: string }>("google.merchant.dataSource.create", { merchantId, name: "Primary feed" });
          w.refs.dataSource = dataSourceId;
          w.cmd("google.merchant.product.importFromBrand", { merchantId, dataSourceId });
          // Make every product clean first, so only the three planted issues matter.
          const catalog = new Map((b.catalog ?? []).map((p) => [p.sku, p]));
          for (const p of Object.values(w.state.google.merchant.products)) {
            if (p.merchantId !== merchantId) continue;
            const src = catalog.get(p.offerId);
            w.tryCmd("google.merchant.product.update", { key: p.key, changes: { gtin: src?.gtin ?? p.gtin, image: { width: 1200, height: 1200, hasPromotionalOverlay: false } } });
          }
        },
      },
      { advanceDays: 1 },
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "PERFORMANCE_MAX",
          objective: "SALES",
          name: "PMax - All products",
          budget: { amount: 200 },
          bidding: { type: "MAXIMIZE_CONVERSION_VALUE" },
          performanceMax: { merchant: { merchantId: "$merchant" } },
          assetGroups: [
            {
              name: "All products",
              finalUrls: ["https://brindlebowlkitchen.com"],
              assets: {
                headlines: ["Fresh Dog Food Delivered", "50% Off Your First Box", "Human-Grade Ingredients"],
                longHeadlines: ["Fresh, human-grade dog food portioned for your dog and delivered"],
                descriptions: ["Skip or cancel anytime.", "Real chicken, real veggies, nothing you can't pronounce. Delivered fresh."],
                businessName: "Brindlebowl",
                images: [
                  { fieldType: "MARKETING_IMAGE", image: { width: 1200, height: 628, fileSizeBytes: 200000, mimeType: "image/jpeg", alt: "Dog eating fresh food" } },
                  { fieldType: "SQUARE_MARKETING_IMAGE", image: { width: 1200, height: 1200, fileSizeBytes: 200000, mimeType: "image/jpeg", alt: "Fresh food box" } },
                ],
                logos: [{ image: { width: 1200, height: 1200, fileSizeBytes: 100000, mimeType: "image/png", alt: "Brindlebowl logo" } }],
                videos: [],
              },
            },
          ],
        },
        save: { campaign: "id" },
      },
      approveSetupAds(),
      { advanceDays: 4 },
      {
        note: "The broken feed update: three best sellers break",
        run(w) {
          const mid = w.ref("merchant");
          const ps = Object.values(w.state.google.merchant.products)
            .filter((p) => p.merchantId === mid && p.availability !== "out_of_stock")
            .sort((a, b) => b.price - a.price);
          const [a, b, c] = ps;
          if (!a || !b || !c) throw new Error("Not enough products for the PMax feed scenario");
          w.refs.inStockCount = String(ps.length);
          w.refs.productGtin = a.key;
          w.refs.productPrice = b.key;
          w.refs.productImage = c.key;
          w.cmd("google.merchant.product.update", { key: a.key, changes: { gtin: mistypedGtin(a.gtin) } });
          w.cmd("google.merchant.product.update", { key: b.key, changes: { landingPagePrice: Math.round((b.price + 6) * 100) / 100 } });
          w.cmd("google.merchant.product.update", { key: c.key, changes: { image: { width: 80, height: 80, hasPromotionalOverlay: false } } });
        },
      },
    ],
  },
  timeLimitDays: 14,
  goals: [
    // Graded on the 7 days that end 2 days before the deadline: conversions are reported on the click date and keep
    // arriving for days (conversion lag), so the newest days always read low.
    { id: "roas", label: "ROAS (conv. value / cost), 7 days ending 2 days before the deadline", metric: { metric: "roas", scope: { platform: "google" }, window: { kind: "last", days: 7, skipLastDays: 2 } }, op: ">=", target: 2.0, format: "ratio", partialFrom: 1.0 },
    { id: "value", label: "Conv. value, 7 days ending 2 days before the deadline", metric: { metric: "conversion_value", scope: { platform: "google" }, window: { kind: "last", days: 7, skipLastDays: 2 } }, op: ">=", target: 2600, format: "money", partialFrom: 1000 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "approved", category: "outcome", label: "95%+ of in-stock products approved", weight: 3, check: approvedShare, pass: "The feed is healthy again.", fail: "Products are still disapproved, so Performance Max can't show them in Shopping." },
    { id: "roas", category: "outcome", label: "ROAS ≥ 2.0x in the final week", weight: 2.5, check: { type: "goal", goalId: "roas" }, pass: "Best sellers back in rotation, return restored.", fail: "Return on ad spend is still low." },
    { id: "value", category: "outcome", label: "Conversion value recovered", weight: 1.5, check: { type: "goal", goalId: "value" }, pass: "Revenue recovered.", fail: "Revenue is still down." },
    { id: "fixed", category: "process", label: "Fixed the three best sellers (not deleted)", weight: 2.5, check: fixedTopSellers, pass: "Fixed each issue at the source: GTIN, price and image.", fail: "Each disapproval has a specific fix: correct the GTIN, make the feed price match the page, upload a 1200×1200 image." },
    { id: "kept", category: "process", label: "Kept Performance Max running", weight: 1, check: { type: "pausedEverything", platform: "google", maxHours: 0 }, pass: "No downtime while fixing.", fail: "Pausing PMax throws away its learning." },
  ],
  hints: [
    { title: "Start in Merchant Center", body: "Products > Needs attention groups items by issue: Incorrect value [gtin], Mismatched value (page crawl) [price] and Image too small [image link]." },
    { title: "Fix at the source", body: "Edit each product: correct the GTIN (the brand catalog has the right one), set the feed price to the price shown on the landing page, and replace the image with one at least 100×100 (ideally 1200×1200). Fixed items are re-reviewed." },
    { title: "Leave PMax alone", body: "Performance Max picks the products back up once they're approved. Changing budget or bidding now muddies the result.", cost: 4 },
  ],
  debrief: {
    diagnosis: "Performance Max was healthy; the feed wasn't. Three best sellers were disapproved in Merchant Center (incorrect GTIN, price mismatch, image too small), so PMax could only advertise lower-value products.",
    steps: [
      "Merchant Center > Products > Needs attention: read each item's issue.",
      "Incorrect GTIN: enter the manufacturer GTIN exactly (the last digit is a check digit). Price mismatch: make the feed price match the landing page. Image too small: upload a larger image.",
      "Wait for re-review (usually within a few days in the sim), then watch Shopping/PMax pick them up.",
      "Don't pause PMax or change its bidding while the feed recovers.",
    ],
    pitfalls: [
      "Deleting the products: you lose their history.",
      "Raising the PMax budget to compensate.",
      "Setting identifier_exists to false on branded products to dodge the GTIN rule: limits performance.",
    ],
    realWorld: "Merchant Center item issues (Incorrect value [gtin], Mismatched value (page crawl) [price], Image too small [image link]) disapprove products, while a merely missing GTIN only limits performance for Shopping ads, and Performance Max retail campaigns can only show approved products. Judge the recovery a few days after the fix: Google reports conversions on the click date, so the latest days keep filling in.",
    sources: [SOURCES.googleMerchantStatus, SOURCES.googlePmax],
  },
};

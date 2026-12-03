// OWNER: scenarios team. Scripted playthroughs used by scenarios.test.ts (not loaded at runtime).
// Each scenario gets a "good" run (what the debrief recommends) and a "bad" run (the classic mistake),
// driven through the public engine API (apply/advance/query) with the API actor, like an agent would.

import { advance, apply, createWorkspace, query } from "../core/engine.ts";
import type { CommandResult, SimState } from "../core/types.ts";
import type { ScenarioGrade } from "./types.ts";

export interface Play {
  s: SimState;
  refs: Record<string, string>;
  ok<T = Record<string, unknown>>(type: string, payload: unknown): T;
  run(type: string, payload: unknown): CommandResult;
  q<T = unknown>(name: string, params?: unknown): T;
  days(n: number): void;
  hours(n: number): void;
}

export function startScenario(scenarioId: string, seed?: number): Play {
  const r = apply<{ refs: Record<string, string> }>(createWorkspace({ seed: 1 }), { type: "scenario.start", payload: { scenarioId, ...(seed !== undefined ? { seed } : {}) } });
  if (!r.ok) throw new Error(`scenario.start ${scenarioId}: ${JSON.stringify(r.error)}`);
  const p: Play = {
    s: r.state,
    refs: r.data!.refs,
    ok<T>(type: string, payload: unknown): T {
      const x = apply<T>(p.s, { type, payload, actor: "api" });
      p.s = x.state;
      if (!x.ok) throw new Error(`${type}: ${JSON.stringify(x.error)}`);
      return x.data as T;
    },
    run(type: string, payload: unknown) {
      const x = apply(p.s, { type, payload, actor: "api" });
      p.s = x.state;
      return x;
    },
    q<T>(name: string, params: unknown = {}): T {
      return query<T>(p.s, name, params);
    },
    days(n: number) {
      p.s = advance(p.s, 24 * n);
    },
    hours(n: number) {
      p.s = advance(p.s, n);
    },
  };
  return p;
}

/** Finish: submit if still running, return the grade. */
export function finish(p: Play): ScenarioGrade {
  if (p.s.scenario?.status === "active") p.ok("scenario.submit", {});
  return p.s.scenario!.grade!;
}

const daysLeft = (p: Play) => Math.max(0, Math.round((Date.parse(p.s.scenario!.deadline) - Date.parse(p.s.now)) / 86_400_000));
const runOut = (p: Play) => p.days(daysLeft(p) + 1);

const metaAd = (p: Play, adSetId: string, name: string, img: string, text: string, headline: string, url: string) =>
  p.ok<{ id: string }>("meta.ad.create", { adSetId, name, creative: { media: [{ kind: "image", id: p.refs[img] }], primaryTexts: [text], headlines: [headline], destination: { url } } }).id;

/** The account's `n` best ads by cost per purchase over the last 14 days (ads with a few purchases first), the way a
 * buyer picks winners from the Ads tab. */
function bestMetaAds(p: Play, n: number): string[] {
  const r = p.q<{ rows: { adId: string | null; values: Record<string, number | string | null> }[] }>("meta.insights", { accountId: p.refs.meta, level: "ad", datePreset: "last_14d", fields: ["spend", "purchases"] });
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  return r.rows
    .filter((x) => x.adId)
    .map((x) => ({ id: x.adId!, cpa: num(x.values.spend) / Math.max(1, num(x.values.purchases)), enough: num(x.values.purchases) >= 3 }))
    .sort((a, b) => Number(b.enough) - Number(a.enough) || a.cpa - b.cpa)
    .slice(0, n)
    .map((x) => x.id);
}

// ---------------------------------------------------------------------------------------------

type Script = (p: Play) => void;

export const PLAYTHROUGHS: Record<string, { good: Script; bad: Script }> = {
  "meta-first-sales-campaign": {
    good(p) {
      const r = p.ok<{ adSetId: string }>("meta.campaign.createWithChildren", {
        accountId: p.refs.meta,
        campaign: { objective: "OUTCOME_SALES", name: "Sales - Broad", advantagePlusSetup: true, budget: { type: "DAILY", amount: 200 } },
        adSet: { name: "US - Advantage+", conversionEvent: { datasetId: p.refs.metaDataset, eventName: "Purchase" } },
        ad: { name: "Hero", creative: { media: [{ kind: "image", id: p.refs.img_hero }], primaryTexts: ["Rain shells that survive a Portland winter, made from 38 recycled bottles each. Free returns, always."], headlines: ["Waterproof. Recycled. Yours."], destination: { url: "https://northloopwear.com/rain" } } },
      });
      metaAd(p, r.adSetId, "Lifestyle", "img_lifestyle", "\"Wore it on a 9-day trek in Patagonia. Bone dry.\" - Maya R., verified buyer", "Free Returns on Every Order", "https://northloopwear.com");
      metaAd(p, r.adSetId, "Story", "img_story", "Rain shells that survive a Portland winter. Free returns, always.", "The Jacket for Every Forecast", "https://northloopwear.com/rain");
      runOut(p);
    },
    bad(p) {
      const r = p.ok<{ adSetId: string }>("meta.campaign.createWithChildren", {
        accountId: p.refs.meta,
        campaign: { objective: "OUTCOME_TRAFFIC", name: "Traffic", advantagePlusSetup: false },
        adSet: { name: "Hikers", budget: { type: "DAILY", amount: 60 } },
        ad: { name: "Hero", creative: { media: [{ kind: "image", id: p.refs.img_hero }], primaryTexts: ["Rain shells."], headlines: ["Shop"], destination: { url: "https://northloopwear.com" } } },
      });
      for (let d = 0; d < 12; d++) {
        p.days(1);
        p.ok("meta.adset.update", { adSetId: r.adSetId, changes: { budget: { type: "DAILY", amount: d % 2 ? 60 : 120 } } });
      }
      runOut(p);
    },
  },

  "meta-learning-limited": {
    good(p) {
      // The debrief: one broad ad set at the full $500/day with the best-performing creatives (half of the ten) moved
      // into it, so delivery still has several to choose from.
      const id = p.ok<{ id: string }>("meta.adset.create", { campaignId: p.refs.campaign, name: "US - Advantage+ audience", budget: { type: "DAILY", amount: 500 }, conversionEvent: { datasetId: p.refs.metaDataset, eventName: "Purchase" } }).id;
      for (const adId of bestMetaAds(p, 5)) p.ok("meta.entities.duplicate", { level: "ad", id: adId, targetAdSetId: id, statusOption: "INHERITED" });
      p.ok("meta.entities.setStatus", { level: "adset", ids: [1, 2, 3, 4, 5].map((i) => p.refs[`adSet${i}`]), status: "PAUSED" });
      runOut(p);
    },
    bad(p) {
      for (let i = 1; i <= 5; i++) p.ok("meta.adset.update", { adSetId: p.refs[`adSet${i}`], changes: { budget: { type: "DAILY", amount: 200 } } });
      p.days(4);
      for (let i = 1; i <= 5; i++) p.ok("meta.adset.update", { adSetId: p.refs[`adSet${i}`], changes: { audience: { ageMin: 30, ageMax: 50 } } });
      runOut(p);
    },
  },

  "meta-cpa-spike-after-edits": {
    good(p) {
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { audience: { advantageAudience: true, ageMin: 18, ageMax: 65, detailedTargeting: [] } } });
      runOut(p);
    },
    bad(p) {
      const budgets = [400, 600, 300, 600, 350, 600, 400, 650, 300];
      for (const b of budgets) {
        p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: b } } });
        p.days(1);
      }
      runOut(p);
    },
  },

  "meta-creative-fatigue": {
    good(p) {
      metaAd(p, p.refs.adSet, "Catering - lifestyle", "img_lifestyle", "Holiday party coming up? Our taco bar feeds 15 to 150, setup included.", "Holiday Catering for 15+", "https://zarzalitoatx.com/catering");
      metaAd(p, p.refs.adSet, "Patio - story", "img_story", "Voted a South Austin favorite three years running. Come see why.", "South Austin Tex-Mex", "https://zarzalitoatx.com");
      metaAd(p, p.refs.adSet, "Queso - promo", "img_promo", "Free queso on online orders over $40. Ready in 20 minutes.", "Free Queso Over $40", "https://zarzalitoatx.com/order");
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { audience: { advantageAudience: true, minAgeControl: 21, ageMin: 21, ageMax: 65, locations: { include: [{ key: "city:2357536", name: "Austin", type: "city", countryCode: "US", radius: 12, radiusUnit: "mile" }] } } } });
      p.days(2);
      p.ok("meta.entities.setStatus", { level: "ad", ids: [p.refs.adOld], status: "PAUSED" });
      runOut(p);
    },
    bad(p) {
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: 300 } } });
      runOut(p);
    },
  },

  "meta-rejected-ad-appeal": {
    good(p) {
      p.ok("meta.ad.requestReview", { adId: p.refs.adMistake });
      p.ok("meta.ad.update", { adId: p.refs.adViolation, changes: { creative: { primaryTexts: ["Magnesium glycinate, made for a calm evening routine. One scoop in warm water."], headlines: ["Meet Calm Magnesium"] } } });
      p.days(1);
      // A reviewer can get the fixed version wrong too: compliant copy gets a review request.
      if (p.s.meta.ads[p.refs.adViolation!]!.review.status === "REJECTED") p.ok("meta.ad.requestReview", { adId: p.refs.adViolation });
      // Review requests take up to two days, and a reviewer can deny one wrongly. Meta's answer to a denied request is
      // "edit the ad and publish it again", which sends it back for a fresh review.
      const headlines: Record<string, string[]> = { adMistake: ["Greens You'll Actually Drink", "Daily Greens, Simplified", "One Scoop of Daily Greens"], adViolation: ["Meet Calm Magnesium Tonight", "Calm Magnesium, Every Evening", "An Evening Magnesium Ritual"] };
      for (let round = 0; round < 3 && daysLeft(p) > 1; round++) {
        p.days(round === 0 ? 2 : 1);
        for (const ref of ["adMistake", "adViolation"]) {
          const ad = p.s.meta.ads[p.refs[ref]!]!;
          if (ad.review.status === "REJECTED") p.ok("meta.ad.update", { adId: ad.id, changes: { creative: { headlines: [headlines[ref]![round]!] } } });
        }
      }
      runOut(p);
    },
    bad(p) {
      p.ok("meta.ad.requestReview", { adId: p.refs.adMistake });
      p.ok("meta.ad.requestReview", { adId: p.refs.adViolation });
      runOut(p);
    },
  },

  "meta-special-ad-category": {
    good(p) {
      p.ok("meta.entities.setStatus", { level: "campaign", ids: [p.refs.campaign], status: "PAUSED" });
      const r = p.ok<{ adSetId: string }>("meta.campaign.createWithChildren", {
        accountId: p.refs.meta,
        campaign: { objective: "OUTCOME_LEADS", name: "Home loans - Leads (SAC)", specialAdCategories: ["FINANCIAL_PRODUCTS_SERVICES", "HOUSING"], specialAdCategoryCountries: ["US"], advantagePlusSetup: false },
        adSet: { name: "Phoenix +15 mi", conversionLocation: "WEBSITE", performanceGoal: "OFFSITE_CONVERSIONS", budget: { type: "DAILY", amount: 120 }, conversionEvent: { datasetId: p.refs.metaDataset, eventName: "Lead" }, audience: { locations: { include: [{ key: "city:2471217", name: "Phoenix", type: "city", countryCode: "US", radius: 15, radiusUnit: "mile" }] } } },
        ad: { name: "Compare lenders", creative: { media: [{ kind: "image", id: p.refs.img_hero }], primaryTexts: ["Shopping for a home in Phoenix? We compare 40+ wholesale lenders so you don't have to."], headlines: ["Compare 40+ Mortgage Lenders"], destination: { url: "https://mesavanelendingaz.com/rates" } } },
      });
      metaAd(p, r.adSetId, "First-time buyers", "img_lifestyle", "First-time buyer? Ask us about Arizona down payment assistance programs.", "FHA, VA & Conventional Loans", "https://mesavanelendingaz.com/first-time-buyers");
      // A compliant ad the reviewer rejected anyway is worth appealing (unlike the original two).
      p.days(1);
      for (const ad of Object.values(p.s.meta.ads)) {
        if (ad.adSetId === r.adSetId && ad.review.status === "REJECTED") p.ok("meta.ad.requestReview", { adId: ad.id });
      }
      runOut(p);
    },
    bad(p) {
      p.run("meta.ad.requestReview", { adId: p.refs.ad1 });
      p.run("meta.ad.requestReview", { adId: p.refs.ad2 });
      runOut(p);
    },
  },

  "meta-advantage-plus-vs-manual": {
    good(p) {
      const r = p.ok<{ campaignId: string; adSetId: string }>("meta.campaign.createWithChildren", {
        accountId: p.refs.meta,
        campaign: { objective: "OUTCOME_SALES", name: "Advantage+ Sales", advantagePlusSetup: true, budget: { type: "DAILY", amount: 150 } },
        adSet: { name: "Advantage+ audience", conversionEvent: { datasetId: p.refs.metaDataset, eventName: "Purchase" } },
        ad: { name: "Hero", creative: { media: [{ kind: "image", id: p.refs.img_hero }], primaryTexts: ["Rain shells that survive a Portland winter, made from 38 recycled bottles each. Free returns, always."], headlines: ["Waterproof. Recycled. Yours."], destination: { url: "https://northloopwear.com/rain" } } },
      });
      metaAd(p, r.adSetId, "Lifestyle", "img_lifestyle", "\"Wore it on a 9-day trek in Patagonia. Bone dry.\" - Maya R., verified buyer", "Free Returns on Every Order", "https://northloopwear.com");
      p.ok("meta.entities.setStatus", { level: "adset", ids: [p.refs.adSet2, p.refs.adSet3], status: "PAUSED" });
      p.ok("meta.adset.update", { adSetId: p.refs.adSet1, changes: { budget: { type: "DAILY", amount: 150 } } });
      const start = p.s.now;
      const end = new Date(Date.parse(start) + 10 * 86_400_000).toISOString();
      const exp = p.run("meta.experiment.create", { accountId: p.refs.meta, name: "Advantage+ vs manual", type: "AB_TEST", variable: "CAMPAIGN_COMPARISON", cells: [{ name: "Manual", campaignIds: [p.refs.campaign] }, { name: "Advantage+", campaignIds: [r.campaignId] }], keyMetric: "cost_per_purchase", startTime: start, endTime: end });
      p.days(11);
      // Act on the result: move the money to Advantage+ only when the test found it the winner. When the manual setup
      // won, or the test was too close to call, there's no evidence for switching, so keep the proven setup.
      const res = exp.ok ? p.q<{ winner: { name: string } | null }>("meta.experiment.results", { experimentId: (exp.data as { id: string }).id }) : null;
      if (res?.winner?.name !== "Advantage+") {
        // Turn Advantage+ off and bring back the full manual campaign (~$300/day).
        p.ok("meta.entities.setStatus", { level: "campaign", ids: [r.campaignId], status: "PAUSED" });
        p.ok("meta.entities.setStatus", { level: "adset", ids: [p.refs.adSet2, p.refs.adSet3], status: "ACTIVE" });
        p.ok("meta.adset.update", { adSetId: p.refs.adSet1, changes: { budget: { type: "DAILY", amount: 120 } } });
        runOut(p);
        return;
      }
      // Advantage+ won: turn the manual campaign off and scale Advantage+ in steps of 20% or less.
      p.ok("meta.entities.setStatus", { level: "campaign", ids: [p.refs.campaign], status: "PAUSED" });
      for (const amount of [180, 215, 255]) {
        p.ok("meta.campaign.update", { campaignId: r.campaignId, changes: { budget: { type: "DAILY", amount } } });
        p.days(2);
      }
      runOut(p);
    },
    bad(p) {
      runOut(p);
    },
  },

  "meta-scaling-without-reset": {
    good(p) {
      let b = 150;
      for (let i = 0; i < 6; i++) {
        b = Math.floor(b * 1.2);
        p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: b } } });
        p.days(2);
      }
      runOut(p);
    },
    bad(p) {
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: 450 } } });
      p.days(3);
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: 250 } } });
      p.days(3);
      p.ok("meta.adset.update", { adSetId: p.refs.adSet, changes: { budget: { type: "DAILY", amount: 500 } } });
      runOut(p);
    },
  },

  "google-first-search-campaign": {
    good(p) {
      const h = (xs: string[]) => xs;
      const ad = (url: string, extra: string[]) => ({
        type: "RESPONSIVE_SEARCH_AD",
        finalUrls: [url],
        headlines: h(["Cocina Zarzalito South Austin", "Tacos in 20 Minutes", "Free Queso Over $40", "South Austin Tex-Mex", "Order Online for Pickup", "Smoked Brisket Tacos", ...extra]),
        descriptions: ["Smoked brisket tacos, real-deal queso and a patio made for long lunches.", "Order online for pickup or delivery in South Austin. Ready in about 20 minutes."],
      });
      p.ok("google.campaign.create", {
        customerId: p.refs.google,
        type: "SEARCH",
        objective: "SALES",
        name: "Search - Austin",
        budget: { amount: 100 },
        bidding: { type: "MAXIMIZE_CONVERSIONS" },
        locations: [{ geoTargetConstantId: 1026201 }],
        geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE", negativeGeoTargetType: "PRESENCE" },
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
        negativeKeywords: ["recipe", "how to make", "calories", "nutrition", "jobs", "hiring"].map((text) => ({ text, matchType: "BROAD" })),
        adGroups: [
          { name: "Tacos & delivery", keywordText: '"tacos near me"\n"taco delivery"\n"mexican food delivery"\n"best tacos austin"\n[tacos south austin]', ads: [ad("https://zarzalitoatx.com/order", ["Best Tacos in South Austin", "Taco Delivery Near You", "Mexican Food Delivery"])] },
          { name: "Catering", keywordText: '"taco catering"\n"mexican catering austin"\n"taco bar catering"\n"catering near me"', ads: [ad("https://zarzalitoatx.com/catering", ["Taco Catering in Austin", "Holiday Catering for 15+", "Taco Bar Catering"])] },
          { name: "Queso & brunch", keywordText: '"queso austin"\n"tex mex brunch"\n"brunch south austin"', ads: [ad("https://zarzalitoatx.com", ["Real-Deal Queso", "Tex-Mex Brunch in Austin", "Brunch in South Austin"])] },
        ],
      });
      runOut(p);
    },
    bad(p) {
      p.ok("google.campaign.create", {
        customerId: p.refs.google,
        type: "SEARCH",
        objective: "SALES",
        name: "Campaign 1",
        budget: { amount: 100 },
        bidding: { type: "MAXIMIZE_CLICKS" },
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: true },
        adGroups: [{ name: "Ad group 1", keywordText: "tacos\nmexican food\nqueso\ncatering\nbrunch\nmargaritas", ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: ["https://zarzalitoatx.com"], headlines: ["Cocina Zarzalito", "Order Today", "Great Food"], descriptions: ["Come eat with us.", "Order online today."] }] }],
      });
      runOut(p);
    },
  },

  "google-wasted-search-terms": {
    good(p) {
      const words = ["jobs", "job", "salary", "clerk", "resume", "certification", "course", "training", "template", "excel", "free", "definition", "what is", "interview questions", "class"];
      p.ok("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: p.refs.campaign, keywords: words.map((text) => ({ text, matchType: "BROAD" })) });
      runOut(p);
    },
    bad(p) {
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "PAUSED" });
      p.days(3);
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "ENABLED" });
      runOut(p);
    },
  },

  "google-quality-score-fixes": {
    good(p) {
      const groups: Array<[string, string, string, string[]]> = [
        ["Fresh dog food", "https://brindlebowlkitchen.com/fresh-dog-food", '"fresh dog food"\n"fresh dog food delivery"\n"human grade dog food"\n"dog food delivery"', ["Fresh Dog Food Delivered", "Human Grade Dog Food", "Fresh Dog Food Delivery", "Dog Food Delivery"]],
        ["Treats", "https://brindlebowlkitchen.com/treats", '"dog treats"\n"natural dog treats"', ["Natural Dog Treats", "Healthy Dog Treats", "Dog Treats Made Fresh"]],
        ["Puppy food", "https://brindlebowlkitchen.com/puppy", '"puppy food"\n"best puppy food"', ["Fresh Puppy Food", "Best Puppy Food", "Puppy Food Delivered"]],
        ["Healthy & grain free", "https://brindlebowlkitchen.com/grain-free", '"grain free dog food"\n"healthy dog food"\n"dog food for allergies"\n"dog food subscription"', ["Grain Free Dog Food", "Healthy Dog Food", "Dog Food for Allergies", "Dog Food Subscription"]],
      ];
      for (const [name, url, kws, heads] of groups) {
        p.ok("google.adGroup.create", { campaignId: p.refs.campaign, name, keywordText: kws, ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: [url], headlines: [...heads, "50% Off Your First Box", "Human-Grade Ingredients", "Skip or Cancel Anytime", "Vet-Formulated Recipes", "Real Chicken, Real Veggies"], descriptions: [`${heads[0]} by Brindlebowl. Real chicken and veggies, portioned for you.`.slice(0, 90), "50% off your first box plus free shipping. Skip or cancel anytime."] }] });
      }
      const catchAll = Object.values(p.s.google.adGroups).find((g) => g.campaignId === p.refs.campaign && g.name === "All keywords")!;
      p.ok("google.adGroup.setStatus", { ids: [catchAll.id], status: "PAUSED" });
      runOut(p);
    },
    bad(p) {
      const b = p.s.google.campaigns[p.refs.campaign]!.budgetId;
      p.ok("google.budget.update", { budgetId: b, amount: 250 });
      runOut(p);
    },
  },

  "google-limited-by-budget-vs-bids": {
    good(p) {
      p.ok("google.budget.update", { budgetId: p.refs.budgetBroad, amount: 60 });
      p.ok("google.budget.update", { budgetId: p.refs.budgetExact, amount: 140 });
      runOut(p);
    },
    bad(p) {
      p.ok("google.budget.update", { budgetId: p.refs.budgetExact, amount: 120 });
      runOut(p);
    },
  },

  "google-pmax-feed-disapprovals": {
    good(p) {
      const brand = p.s.brands[p.refs.brand]!;
      const gtinOf = (key: string) => brand.catalog?.find((x) => x.sku === p.s.google.merchant.products[key]!.offerId)?.gtin ?? null;
      p.ok("google.merchant.product.update", { key: p.refs.productGtin, changes: { gtin: gtinOf(p.refs.productGtin!) } });
      const pr = p.s.google.merchant.products[p.refs.productPrice!]!;
      p.ok("google.merchant.product.update", { key: p.refs.productPrice, changes: { price: pr.landingPagePrice ?? pr.price } });
      p.ok("google.merchant.product.update", { key: p.refs.productImage, changes: { image: { width: 1200, height: 1200, hasPromotionalOverlay: false } } });
      runOut(p);
    },
    bad(p) {
      p.ok("google.merchant.product.delete", { keys: [p.refs.productGtin, p.refs.productPrice, p.refs.productImage] });
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "PAUSED" });
      p.days(2);
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "ENABLED" });
      runOut(p);
    },
  },

  "google-tcpa-too-aggressive": {
    good(p) {
      p.ok("google.campaign.setBidding", { campaignId: p.refs.campaign, bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: null } });
      runOut(p);
    },
    bad(p) {
      const targets = [40, 80, 30, 90, 50];
      for (const t of targets) {
        p.ok("google.campaign.setBidding", { campaignId: p.refs.campaign, bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: t } });
        p.days(2);
      }
      runOut(p);
    },
  },

  "google-bfcm-pacing": {
    good(p) {
      p.ok("google.budget.update", { budgetId: p.refs.budget, amount: 200 });
      p.days(9); // to Wednesday Nov 25, 09:00
      p.ok("google.budget.update", { budgetId: p.refs.budget, amount: 1000 });
      p.days(6); // to Tuesday Dec 1, 09:00
      p.ok("google.budget.update", { budgetId: p.refs.budget, amount: 150 });
      runOut(p);
    },
    bad(p) {
      runOut(p);
    },
  },

  "google-conversion-tracking-broken": {
    good(p) {
      p.ok("google.tag.install", { customerId: p.refs.google, method: "MANUAL" });
      runOut(p);
    },
    bad(p) {
      p.ok("google.campaign.setBidding", { campaignId: p.refs.campaign, bidding: { type: "MAXIMIZE_CLICKS" } });
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "PAUSED" });
      p.days(2);
      p.ok("google.campaign.setStatus", { ids: [p.refs.campaign], status: "ENABLED" });
      runOut(p);
    },
  },
};

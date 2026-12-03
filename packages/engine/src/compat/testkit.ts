// OWNER: api-compat. Test fixture for the compat tests (not used at runtime): a workspace with a
// Google Search campaign and a Meta Sales campaign built through engine commands, then run for a week.

import { advance, apply, createWorkspace } from "../core/engine.ts";
import type { SimState } from "../core/types.ts";

export interface CompatWorld {
  state: SimState;
  googleId: string;
  metaId: string;
  google: { campaignId: string; adGroupId: string; adId: string; keywordIds: string[]; budgetId: string };
  meta: { campaignId: string; adSetId: string; adId: string; pageId: string; datasetId: string; imageHash: string };
}

let cached: CompatWorld | null = null;

/** Built once per process (deterministic); callers get a structuredClone so tests can't interfere. */
export function compatWorld(): CompatWorld {
  if (!cached) cached = build();
  return structuredClone(cached);
}

function build(): CompatWorld {
  // Accounts run on UTC days here so the API-shape tests can name fixed dates; core/clock.test.ts covers zones.
  let s = createWorkspace({ seed: 41 });
  const ok = <T = Record<string, unknown>>(type: string, payload: unknown): T => {
    const r = apply<T>(s, { type, payload, actor: "api" });
    if (!r.ok) throw new Error(`${type}: ${JSON.stringify(r.error)}`);
    s = r.state;
    return r.data as T;
  };
  ok("settings.update", { chaosLevel: 0 });
  ok("brand.addFictional", { templateId: "northloop" });
  const googleId = ok<{ id: string }>("account.create", { platform: "google", name: "Northloop Ads", brandId: "northloop", startingFunds: 5000, timezone: "UTC" }).id;
  const tag = apply(s, { type: "google.tag.install", payload: { customerId: googleId, method: "MANUAL" } });
  if (tag.ok) s = tag.state;
  ok("google.conversionAction.create", { customerId: googleId, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const camp = ok<{ id: string; budgetId: string; adGroupIds: string[]; adIds: string[]; keywordIds: string[] }>("google.campaign.create", {
    customerId: googleId,
    type: "SEARCH",
    objective: "SALES",
    name: "Jackets",
    budget: { amount: 60 },
    bidding: { type: "MAXIMIZE_CLICKS" },
    adGroups: [
      {
        name: "Rain jackets",
        keywordText: '[rain jacket]\n"womens rain jacket"\npuffer jacket',
        ads: [
          {
            type: "RESPONSIVE_SEARCH_AD",
            finalUrls: ["https://northloopwear.com"],
            headlines: ["Recycled Rain Jackets", "Shop Northloop Outerwear", "Free Returns On Orders", "Puffer Jackets For Winter", "Waterproof Rain Shells"],
            descriptions: ["Weatherproof jackets made from recycled fabrics. Free returns.", "Shop rain shells, puffers and fleece built to last."],
            path1: "jackets",
          },
        ],
      },
    ],
  });
  const metaId = ok<{ id: string }>("account.create", { platform: "meta", name: "Northloop Meta", brandId: "northloop", startingFunds: 5000, timezone: "UTC" }).id;
  ok("meta.adAccount.updateSettings", { accountId: metaId });
  const settings = s.meta.accounts[metaId]!;
  const datasetId = ok<{ id: string }>("meta.dataset.create", { businessId: settings.businessId, name: "Main dataset", websiteUrl: "https://shop.example.com", accountIds: [metaId] }).id;
  ok("meta.dataset.setupConnection", { datasetId, method: "pixel" });
  ok("meta.dataset.setupConnection", { datasetId, method: "conversions_api" });
  ok("meta.dataset.setTrackedEvents", { datasetId, events: [{ eventName: "Purchase", browser: true, server: true, deduplication: true, matchKeys: ["em", "fbp"] }] });
  ok("meta.adAccount.updateSettings", { accountId: metaId, defaultDatasetId: datasetId });
  const imageHash = ok<{ hash: string }>("meta.media.uploadImage", { accountId: metaId, name: "hero", src: "/brands/test/hero.svg", width: 1080, height: 1080, bytes: 40000 }).hash;
  const m = ok<{ campaignId: string; adSetId: string; adId: string }>("meta.campaign.createWithChildren", {
    accountId: metaId,
    campaign: { objective: "OUTCOME_SALES", name: "Sales test" },
    adSet: { name: "US broad", budget: { type: "DAILY", amount: 50 } },
    ad: { name: "Ad 1", creative: { media: [{ kind: "image", id: imageHash }], primaryTexts: ["Warm, packable jackets."], headlines: ["Shop now"], destination: { url: "https://northloop.example.com/jackets" } } },
  });
  s = advance(s, 24 * 8);
  return {
    state: s,
    googleId,
    metaId,
    google: { campaignId: camp.id, adGroupId: camp.adGroupIds[0]!, adId: camp.adIds[0]!, keywordIds: camp.keywordIds, budgetId: camp.budgetId },
    meta: { ...m, pageId: settings.defaultPageId!, datasetId, imageHash },
  };
}

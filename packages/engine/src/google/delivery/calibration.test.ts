// OWNER: google-delivery. Search calibration against the vertical benchmarks the fictional brands are built from
// (market/benchmarks.ts: LocaliQ/WordStream 2025-2026 Google Ads benchmarks). A well-built Search campaign (relevant
// phrase keywords, an Excellent RSA that uses them, Maximize conversions, a budget that is a constraint but not a
// starvation diet) should land near benchmark CTR with mostly top-of-page impressions. Budget-limited Maximize
// conversions keeps bidding for the auctions it values instead of shading down to bottom-of-page slots
// (SMART_BIDDING.convLambdaFloor), which is what keeps Impr. (Top) % and CTR realistic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "../../core/engine.ts";
import { FICTIONAL_BRANDS } from "../../market/index.ts";
import { VERTICALS } from "../../market/benchmarks.ts";
import type { VerticalId } from "../../market/types.ts";
import { addSearchCampaign, workspaceWithGoogle } from "./fixtures.ts";

interface KD {
  text: string;
  branded?: boolean;
  waste?: string;
  lpRelevance: number;
  intent: string;
  monthlyVolume: number;
}

function measure(brandId: string, seed: number) {
  const { state, customerId } = workspaceWithGoogle({ brand: brandId, seed });
  const brand = state.brands[
    state.accounts[customerId]!.brandId
  ]! as unknown as {
    vertical: VerticalId;
    website: string;
    google: { keywords: KD[] };
  };
  const bench = VERTICALS[brand.vertical].google;
  const kws = brand.google.keywords
    .filter(
      (k) =>
        !k.branded &&
        !k.waste &&
        k.lpRelevance >= 0.6 &&
        k.intent !== "informational",
    )
    .sort((a, b) => b.monthlyVolume - a.monthlyVolume)
    .slice(0, 6);
  // Roughly 60 benchmark clicks a day: enough to learn, still limited by budget for the bigger keyword sets.
  const r = addSearchCampaign(state, customerId, {
    budget: Math.round(bench.cpc * 60),
    bidding: "MAXIMIZE_CONVERSIONS",
    keywords: kws.map((k) => ({ text: k.text, matchType: "PHRASE" })),
    partners: false,
  });
  const ad = state.google.ads[r.adId] as unknown as {
    adStrength: string;
    headlines: Array<{ text: string; pinnedField: null }>;
    finalUrls: string[];
  };
  ad.adStrength = "EXCELLENT";
  ad.headlines = [
    ...kws.map((k) => k.text.slice(0, 30)),
    "Free Shipping",
    "Shop Now",
    "Top Rated",
  ].map((text) => ({ text, pinnedField: null }));
  ad.finalUrls = [brand.website];
  const s = advance(state, 24 * 14);
  const from = new Date(Date.parse(s.now) - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const t = { impressions: 0, clicks: 0, spend: 0, top: 0 };
  for (const row of s.stats) {
    if (
      row.platform !== "google" ||
      row.segment ||
      (row.keys?.grain ?? "base") !== "base" ||
      row.date < from
    )
      continue;
    t.impressions += row.metrics.impressions ?? 0;
    t.clicks += row.metrics.clicks ?? 0;
    t.spend += row.metrics.spend ?? 0;
    t.top += row.metrics.top_impressions ?? 0;
  }
  return {
    ctr: t.clicks / t.impressions,
    cpc: t.spend / t.clicks,
    top: t.top / t.impressions,
    bench,
  };
}

for (const b of FICTIONAL_BRANDS) {
  for (const seed of [11, 22])
    test(`Search calibration near vertical benchmarks: ${b.id} (seed ${seed})`, () => {
      const m = measure(b.id, seed);
      const ctrX = m.ctr / m.bench.ctr;
      assert.ok(
        ctrX >= 0.5 && ctrX <= 1.6,
        `CTR ${(m.ctr * 100).toFixed(2)}% vs benchmark ${(m.bench.ctr * 100).toFixed(1)}% (${ctrX.toFixed(2)}x)`,
      );
      assert.ok(m.top >= 0.5, `Impr. (Top) % ${(m.top * 100).toFixed(0)}%`);
      // CPC follows each brand's Keyword Planner top-of-page bids (market data). Niche keyword sets (plumbing, cleaning,
      // mortgages) run somewhat above their all-keyword vertical averages, but within 1.6x (KeywordPlan.bidCalibration).
      // Remitrove's AP automation keywords are the priciest niche (see brands/remitrove.ts): within 2.5x of the B2B average.
      const cpcX = m.cpc / m.bench.cpc;
      const maxX = b.id === "remitrove" ? 2.5 : 1.6;
      assert.ok(
        cpcX >= 0.4 && cpcX <= maxX,
        `CPC $${m.cpc.toFixed(2)} vs benchmark $${m.bench.cpc} (${cpcX.toFixed(2)}x)`,
      );
    });
}

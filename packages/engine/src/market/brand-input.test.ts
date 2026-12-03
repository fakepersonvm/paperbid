// brand.add must never accept a profile that later bricks advance() (review finding: partial
// funnel/creatives objects replaced whole defaults and every later tick threw).
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace } from "../core/engine.ts";
import { createRng } from "../core/rng.ts";
import type { SimState } from "../core/types.ts";
import { FICTIONAL_BRANDS, asFullBrand, validateProfiles } from "./index.ts";
import { reviewAd } from "../policy/index.ts";

const BASE = { name: "Acme Widgets", vertical: "dtc_apparel", aov: 50, website: "https://acmewidgets.example", description: "Widgets for every job." };

function addBrand(extra: Record<string, unknown>, actor: "user" | "api" = "user") {
  let s = createWorkspace({ seed: 11 });
  s = apply(s, { type: "settings.update", payload: { chaosLevel: 0 } }).state;
  return apply<{ id: string }>(s, { type: "brand.add", payload: { brand: { ...BASE, ...extra } }, actor });
}

/** Spin up a Meta + Google account on the brand with a live campaign and advance 3 days. */
function runWith(s: SimState, brandId: string): SimState {
  const ok = (type: string, payload: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- results of arbitrary commands
    const r = apply<any>(s, { type, payload, actor: "system" });
    s = r.state;
    return r.ok ? r.data : null;
  };
  const meta = ok("account.create", { platform: "meta", name: "M", brandId, startingFunds: 5000 })?.id;
  const img = ok("meta.media.uploadImage", { accountId: meta, name: "x", src: "/brands/_generic/product.svg", width: 1080, height: 1080, bytes: 60000 })?.hash;
  ok("meta.campaign.createWithChildren", { accountId: meta, campaign: { objective: "OUTCOME_TRAFFIC", name: "T", advantagePlusSetup: true, budget: { type: "DAILY", amount: 50 } }, adSet: { name: "AS" }, ad: { name: "A1", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Quality widgets."], headlines: ["Acme"], destination: { url: "https://acmewidgets.example" } } } });
  ok("account.create", { platform: "google", name: "G", brandId, startingFunds: 5000 });
  return advance(s, 72);
}

test("brand.add rejects malformed partial profiles with a field path", () => {
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ funnel: { purchaseRate: 5 } }, /^brand\.funnel\.purchaseRate$/],
    [{ funnel: { steps: [{ event: "Purchase", rate: 7 }] } }, /^brand\.funnel\.steps\.0\./],
    [{ funnel: { steps: [] } }, /^brand\.funnel\.steps$/],
    [{ funnel: { metaCvr: 0.9 } }, /^brand\.funnel\.metaCvr$/],
    [{ creatives: { images: 5 } }, /^brand\.creatives\.images$/],
    [{ creatives: { images: [] } }, /^brand\.creatives\.images$/],
    [{ meta: { byPlacement: { facebook_feed: { cpm: "9" } } } }, /^brand\.meta\.byPlacement\.facebook_feed\.cpm$/],
    [{ seasonality: { monthly: [1, 2] } }, /^brand\.seasonality\.monthly$/],
    [{ identity: { colors: { primary: "red" } } }, /^brand\.identity\.colors\.primary$/],
    [{ policy: { riskyPhrases: "free" } }, /^brand\.policy\.riskyPhrases$/],
    [{ conversionLag: { byDay: [0, 0] } }, /^brand\.conversionLag\.byDay$/],
    [{ fnnel: {} }, /^brand\.fnnel$/],
  ];
  for (const [extra, field] of cases) {
    const r = addBrand(extra);
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.equal(r.error!.code, "invalid_parameter");
    assert.match(r.error!.field ?? "", field, `${JSON.stringify(extra)} -> ${r.error!.field}`);
  }
});

test("partial profiles deep-merge onto vertical defaults", () => {
  const r = addBrand({ funnel: { metaCvr: 0.03 }, meta: { creativeFatigue: { frequencyThreshold: 4 } }, identity: { colors: { primary: "#112233" } }, seasonality: { hourly: Array(24).fill(1) } });
  assert.equal(r.ok, true, r.error?.message);
  const b = asFullBrand(r.state.brands[r.data!.id]!);
  assert.equal(b.funnel.metaCvr, 0.03);
  assert.ok(b.funnel.steps.find((s) => s.event === "Purchase"), "default steps kept");
  assert.equal(b.funnel.steps.find((s) => s.event === "Purchase")!.rate, 0.03, "default steps follow the provided metaCvr");
  assert.equal(b.meta.creativeFatigue.frequencyThreshold, 4);
  assert.ok(b.meta.creativeFatigue.ctrDecayPerFrequency > 0, "sibling fields kept");
  assert.ok(Object.keys(b.meta.byPlacement).length >= 10);
  assert.equal(b.identity.colors.primary, "#112233");
  assert.match(b.identity.colors.secondary, /^#/);
  assert.ok(Math.abs(b.seasonality.hourly.reduce((a, x) => a + x, 0) - 1) < 0.01, "hourly shares renormalized");
  assert.equal(validateProfiles(b), null);
});

test("fuzz: random brand.add partials either fail cleanly or keep the clock running", () => {
  const rng = createRng(20261130);
  const junk = (): unknown => rng.pick([5, -1, 0.5, 7, "x", null, true, [], [1, 2], {}, { rate: 9 }, [{ event: "Purchase", rate: 0.4, googleCategory: "PURCHASE" }]]);
  const profiles: Record<string, string[]> = {
    funnel: ["steps", "metaCvr", "searchCvr", "brandSearchCvr", "callShare", "downstream", "purchaseRate"],
    creatives: ["images", "primaryTexts", "headlines", "descriptions", "ctas", "callouts", "sitelinks"],
    meta: ["baseCpm", "baseCtr", "ageGender", "interests", "byPlacement", "byObjective", "creativeFatigue", "countries"],
    seasonality: ["monthly", "weekday", "hourly", "events", "q4Sensitivity"],
    conversionLag: ["byDay", "medianDays", "sameSessionShare"],
    identity: ["businessName", "colors", "logo", "domain"],
    policy: ["riskyPhrases", "notes", "metaSpecialAdCategories", "risk"],
    landingPage: ["quality", "loadTimeSec", "bounceRate", "url"],
    economics: ["grossMargin", "ltv", "repeatRate", "targetRoas"],
  };
  let accepted = 0;
  for (let i = 0; i < 40; i++) {
    const extra: Record<string, Record<string, unknown>> = {};
    for (const [profile, fields] of Object.entries(profiles)) {
      if (!rng.chance(0.35)) continue;
      extra[profile] = {};
      for (const f of fields) if (rng.chance(0.3)) extra[profile]![f] = junk();
    }
    const r = addBrand(extra);
    if (!r.ok) {
      assert.equal(r.error!.code, "invalid_parameter", r.error!.message);
      continue;
    }
    accepted++;
    const after = runWith(r.state, r.data!.id);
    assert.equal(after.now > r.state.now, true);
    assert.ok(!after.notifications.some((n) => n.title === "Simulation error"), `tick error for ${JSON.stringify(extra)}: ${after.notifications.find((n) => n.title === "Simulation error")?.body}`);
  }
  assert.ok(accepted > 0, "some partials are valid and run");
});

test("a FullBrand round-trips through brand.add (web BYO sends completeBrand output)", () => {
  for (const tpl of FICTIONAL_BRANDS) {
    const { id: _id, market: _m, ...brand } = structuredClone(tpl) as Record<string, unknown>;
    void _id;
    void _m;
    const r = addBrand({ ...brand, name: `${tpl.name} copy` }, "api");
    assert.equal(r.ok, true, `${tpl.id}: ${r.error?.message}`);
  }
});

test("no fictional brand's own safe copy trips its riskyPhrases or the policy reviewer's brand phrase check", () => {
  for (const b of FICTIONAL_BRANDS) {
    const risky = b.policy.riskyPhrases.map((p) => p.toLowerCase());
    const c = b.creatives;
    const safe = [...c.primaryTexts, ...c.headlines, ...c.descriptions].filter((x) => !x.policyRisk).map((x) => x.text);
    const all = [...safe, ...c.longHeadlines, ...c.callouts, ...c.sitelinks.flatMap((s) => [s.text, s.description1, s.description2])];
    for (const t of all) {
      const hit = risky.find((p) => new RegExp(`(?<![a-z0-9])${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(t.toLowerCase()));
      assert.equal(hit, undefined, `${b.id}: "${t}" matches its own risky phrase "${hit}"`);
    }
    for (const platform of ["meta", "google"] as const) {
      const out = reviewAd({ platform, brand: b as never, primaryTexts: platform === "meta" ? safe.slice(0, 3) : undefined, headlines: c.headlines.filter((x) => !x.policyRisk).map((x) => x.text).slice(0, 5), descriptions: c.descriptions.filter((x) => !x.policyRisk).map((x) => x.text).slice(0, 2), callouts: platform === "google" ? c.callouts : undefined, targeting: { ageMin: 21, locations: ["US"] } }, createRng(1), { now: "2026-11-30T09:00:00.000Z", noFalsePositives: true });
      assert.ok(!out.findings.some((f) => /brand_risk_phrase/.test(f.policyId)), `${b.id}/${platform}: ${out.findings.map((f) => f.policyId).join(",")}`);
    }
  }
});

test("no fictional brand's safe ad copy trips Google's capitalization editorial rule", async () => {
  for (const b of FICTIONAL_BRANDS) {
    const c = b.creatives;
    const heads = c.headlines.filter((x) => !x.policyRisk && x.text.length <= 30).map((x) => x.text);
    const descs = c.descriptions.filter((x) => !x.policyRisk && x.text.length <= 90).map((x) => x.text);
    const out = reviewAd({ platform: "google", brand: b as never, headlines: heads, descriptions: descs, callouts: c.callouts }, createRng(1), { now: "2026-11-30T09:00:00.000Z", noFalsePositives: true });
    assert.ok(!out.findings.some((f) => f.policyId === "google.editorial.capitalization"), `${b.id}: ${out.findings.filter((f) => f.policyId === "google.editorial.capitalization").flatMap((f) => f.triggers.map((t) => t.excerpt)).join(", ")}`);
  }
});

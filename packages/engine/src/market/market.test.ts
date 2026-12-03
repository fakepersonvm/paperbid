import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { advance, apply, createWorkspace, query } from "../core/engine.ts";
import type { SimState } from "../core/types.ts";
import { VOLUME_BUCKETS } from "./benchmarks.ts";
import {
  FICTIONAL_BRANDS,
  META_TARGETING_CATALOG,
  competitorsFor,
  dailySearchVolume,
  estimateMetaAudience,
  getKeywordData,
  keywordIdeas,
  marketConditions,
  queryVariantsFor,
  retailCalendar,
  thanksgiving,
  validGtin,
} from "./index.ts";

const VOLUME_CHECK = new Set(VOLUME_BUCKETS);

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "../../../../apps/web/public");

function withBrand(templateId: string, seed = 7): SimState {
  const r = apply(createWorkspace({ seed }), { type: "brand.addFictional", payload: { templateId } });
  assert.equal(r.ok, true, r.error?.message);
  return r.state;
}

test("ten fictional brands with unique ids across the required verticals", () => {
  assert.equal(FICTIONAL_BRANDS.length, 10);
  assert.equal(new Set(FICTIONAL_BRANDS.map((b) => b.id)).size, 10);
  const verticals = new Set(FICTIONAL_BRANDS.map((b) => b.vertical));
  for (const v of ["dtc_apparel", "supplements", "home_services", "b2b_saas", "mobile_app", "restaurant", "mortgage", "online_course", "pet_subscription", "cleaning_service"]) assert.ok(verticals.has(v), v);
});

test("keyword universes are 150-300 sane keywords per brand", () => {
  for (const b of FICTIONAL_BRANDS) {
    const kws = b.google.keywords;
    assert.ok(kws.length >= 150 && kws.length <= 300, `${b.id} has ${kws.length} keywords`);
    assert.equal(new Set(kws.map((k) => k.text)).size, kws.length, `${b.id} duplicate keywords`);
    for (const k of kws) {
      assert.ok(VOLUME_CHECK.has(k.monthlyVolume), `${b.id} "${k.text}" volume ${k.monthlyVolume} not a Keyword Planner bucket`);
      assert.ok(k.lowTopBid > 0 && k.lowTopBid <= k.highTopBid, `${b.id} "${k.text}" bids`);
      assert.ok(k.competitionIndex >= 0 && k.competitionIndex <= 100);
      assert.ok(k.lpRelevance >= 0 && k.lpRelevance <= 1);
      assert.ok(k.expectedCtr > 0 && k.expectedCtr < 0.6);
      assert.ok(k.text.split(" ").length <= 8, k.text);
      for (const v of k.variants) assert.ok(v.relevance >= 0 && v.relevance <= 1 && v.share > 0);
    }
    assert.ok(kws.some((k) => k.branded), `${b.id} has brand keywords`);
    assert.ok(kws.some((k) => k.competitorBrand), `${b.id} has competitor keywords`);
    assert.ok(kws.some((k) => k.variants.some((v) => v.relevance < 0.3)), `${b.id} has waste variants`);
    assert.ok(b.google.suggestedNegatives.length > 3);
  }
});

test("brand profiles are internally consistent", () => {
  for (const b of FICTIONAL_BRANDS) {
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    assert.ok(Math.abs(sum(b.conversionLag.byDay) - 1) < 0.01, `${b.id} lag sums to 1`);
    assert.ok(Math.abs(sum(b.seasonality.hourly) - 1) < 0.01, `${b.id} hourly sums to 1`);
    assert.equal(b.seasonality.monthly.length, 12);
    assert.equal(b.seasonality.weekday.length, 7);
    assert.ok(Math.abs(sum(b.meta.ageGender.flatMap((c) => [c.female, c.male])) - 1) < 0.01, `${b.id} age/gender sums to 1`);
    assert.ok(b.meta.interests.length >= 3, `${b.id} interests`);
    assert.ok(b.meta.baseCpm > 3 && b.meta.baseCpm < 40);
    assert.ok(Object.keys(b.meta.byPlacement).length >= 15);
    assert.ok(b.economics.breakEvenCpa > 0);
    assert.ok(b.funnel.metaCvr > 0 && b.funnel.metaCvr < 0.5);
    assert.ok(b.funnel.searchCvr > 0 && b.funnel.searchCvr < 0.5);
    assert.ok(b.competitors.length >= 3);
    assert.ok(b.creatives.primaryTexts.some((c) => c.policyRisk), `${b.id} has a policy-risk teaching example`);
    for (const h of b.creatives.headlines) if (!h.policyRisk) assert.ok(h.text.length <= 40, `${b.id} headline too long: ${h.text}`);
    for (const d of b.creatives.descriptions) assert.ok(d.text.length <= 90, `${b.id} description too long: ${d.text}`);
    for (const l of b.creatives.longHeadlines) assert.ok(l.length <= 90, `${b.id} long headline too long`);
    for (const p of b.catalog) if (p.gtin) assert.ok(validGtin(p.gtin), `${b.id} ${p.sku} gtin ${p.gtin}`);
    assert.ok(JSON.stringify(b).length < 300_000, `${b.id} brand JSON stays small`);
  }
});

test("bundled creative assets exist for every referenced image", () => {
  for (const b of FICTIONAL_BRANDS) {
    const paths = new Set([b.identity.logo, ...b.catalog.map((p) => p.image), ...b.creatives.images.map((i) => i.path)]);
    for (const p of paths) assert.ok(existsSync(join(PUBLIC, p)), `missing ${p}`);
  }
  for (const f of ["logo", "hero", "lifestyle", "story", "banner", "promo", "product"]) assert.ok(existsSync(join(PUBLIC, "brands/_generic", f + ".svg")));
});

test("policy profiles flag the risky verticals", () => {
  const mortgage = FICTIONAL_BRANDS.find((b) => b.id === "mesavane-home-lending")!;
  assert.deepEqual([...mortgage.policy.metaSpecialAdCategories].sort(), ["FINANCIAL_PRODUCTS_SERVICES", "HOUSING"]);
  assert.equal(FICTIONAL_BRANDS.find((b) => b.id === "greenquell-labs")!.policy.risk, "high");
});

test("targeting catalog ids are unique and ranges valid", () => {
  assert.equal(new Set(META_TARGETING_CATALOG.map((c) => c.id)).size, META_TARGETING_CATALOG.length);
  for (const c of META_TARGETING_CATALOG) assert.ok(c.sizeLower > 0 && c.sizeLower < c.sizeUpper);
});

test("brand.addFictional is deterministic and seeds today's conditions", () => {
  const a = withBrand("northloop", 3);
  const b = withBrand("northloop", 3);
  assert.deepEqual(a.brands.northloop, b.brands.northloop);
  assert.equal(a.brands.northloop!.market!.history.length, 1);
  assert.equal(a.brands.northloop!.market!.history[0]!.date, "2026-11-30");
  const dup = apply(a, { type: "brand.addFictional", payload: { templateId: "northloop" } });
  assert.equal(dup.ok, false);
  assert.equal(dup.error?.code, "already_exists");
  const bad = apply(a, { type: "brand.addFictional", payload: { templateId: "nope" } });
  assert.equal(bad.error?.code, "not_found");
  const renamed = apply(a, { type: "brand.addFictional", payload: { templateId: "northloop", id: "northloop-2", name: "Northloop Kids" } });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.state.brands["northloop-2"]!.name, "Northloop Kids");
});

test("daily tick evolves market history deterministically", () => {
  const s0 = withBrand("brindlebowl", 11);
  const s1 = advance(s0, 24 * 10);
  const s2 = advance(s0, 24 * 10);
  assert.deepEqual(s1.brands["brindlebowl"]!.market, s2.brands["brindlebowl"]!.market);
  const hist = s1.brands["brindlebowl"]!.market!.history;
  assert.equal(hist.length, 11);
  assert.deepEqual(hist.map((h) => h.date).slice(0, 3), ["2026-11-30", "2026-12-01", "2026-12-02"]);
  const other = advance(withBrand("brindlebowl", 12), 24 * 10).brands["brindlebowl"]!.market!.history;
  assert.notDeepEqual(hist.map((h) => h.meta.cpmIndex), other.map((h) => h.meta.cpmIndex));
  // history stays bounded
  const long = advance(s0, 24 * 120);
  assert.ok(long.brands["brindlebowl"]!.market!.history.length <= 120);
});

test("retail calendar models BFCM and Q1 dip", () => {
  assert.equal(thanksgiving(2026), "2026-11-26");
  assert.equal(thanksgiving(2027), "2027-11-25");
  assert.ok(retailCalendar("2026-11-27").events.includes("Black Friday"));
  assert.ok(retailCalendar("2026-11-30").events.includes("Cyber Monday"));
  assert.ok(retailCalendar("2026-11-27").cost > 1.7);
  assert.ok(retailCalendar("2027-01-10").cost < 0.9);
  assert.ok(retailCalendar("2026-10-20").events.some((e) => e.includes("election")));
});

test("Cyber Monday pressure: ecommerce CPMs high, B2B less, January cheap", () => {
  const s = withBrand("northloop");
  const saas = apply(s, { type: "brand.addFictional", payload: { templateId: "remitrove" } }).state;
  const cm = marketConditions(saas, "meta", "2026-11-30", "northloop");
  const cmSaas = marketConditions(saas, "meta", "2026-11-30", "remitrove");
  assert.equal(cm.realized, true);
  assert.ok(cm.costIndex > 1.4, `cyber monday CPM index ${cm.costIndex}`);
  assert.ok(cmSaas.costIndex < cm.costIndex);
  assert.ok(cmSaas.costIndex > 1.05, "B2B still feels shared-auction pressure");
  const jan = marketConditions(saas, "meta", "2027-01-12", "northloop");
  assert.equal(jan.realized, false);
  assert.ok(jan.costIndex < 0.95, `january CPM index ${jan.costIndex}`);
  const google = marketConditions(saas, "google", "2026-11-30", "northloop");
  assert.ok(google.costIndex > 1 && google.costIndex < cm.costIndex, "Google CPC pressure is milder");
  assert.ok(google.volumeIndex > 1.5, "Cyber Monday search demand");
  const avg = marketConditions(saas, "meta", "2026-11-30");
  assert.equal(avg.brandId, null);
  const none = marketConditions(createWorkspace(), "meta", "2026-11-27");
  assert.ok(none.costIndex > 1.5);
});

test("getKeywordData: known, syntax, long tail, waste, branded, off-topic", () => {
  const b = FICTIONAL_BRANDS.find((x) => x.id === "northloop")!;
  const known = getKeywordData(b, "rain jacket");
  assert.equal(known.estimated, false);
  assert.equal(known.monthlyVolume, 74000);
  assert.equal(getKeywordData(b, "[Rain Jacket]").monthlyVolume, 74000);
  const tail = getKeywordData(b, "lightweight recycled rain jacket for travel");
  assert.equal(tail.estimated, true);
  assert.ok(tail.monthlyVolume < known.monthlyVolume);
  assert.ok(tail.lpRelevance > 0.5);
  const waste = getKeywordData(b, "rain jacket sewing pattern");
  assert.ok(waste.lpRelevance < 0.3, `waste relevance ${waste.lpRelevance}`);
  assert.ok(waste.waste);
  const brand = getKeywordData(b, "northloop jacket");
  assert.equal(brand.branded, true);
  assert.ok(brand.cvrMult > 2);
  const off = getKeywordData(b, "quantum chromodynamics lecture");
  assert.ok(off.lpRelevance <= 0.1 && off.confidence < 0.2);
  const comp = getKeywordData(b, "corvatch outfitters parka");
  assert.equal(comp.competitorBrand, "kestrel-outfitters");
  // deterministic
  assert.deepEqual(getKeywordData(b, "waterproof hiking shell"), getKeywordData(b, "waterproof hiking shell"));
});

test("queryVariantsFor: shares sum to 1, broad is a superset with waste", () => {
  const b = FICTIONAL_BRANDS.find((x) => x.id === "brazoswick-plumbing")!;
  const exact = queryVariantsFor(b, "water heater repair", "exact");
  const phrase = queryVariantsFor(b, "water heater repair", "phrase");
  const broad = queryVariantsFor(b, "water heater repair", "broad");
  for (const set of [exact, phrase, broad]) {
    const total = set.variants.reduce((a, v) => a + v.share, 0);
    assert.ok(Math.abs(total - 1) < 0.01, `${set.matchType} shares ${total}`);
    assert.equal(set.variants[0]!.query, "water heater repair");
  }
  assert.ok(exact.variants.every((v) => v.minMatch === "exact"));
  assert.ok(phrase.variants.length > exact.variants.length);
  assert.ok(broad.variants.length > phrase.variants.length);
  assert.ok(broad.variants.some((v) => v.relevance < 0.3 && v.waste), "broad match leaks into waste");
  assert.ok(broad.monthlyReach >= phrase.monthlyReach && phrase.monthlyReach >= exact.monthlyReach);
  assert.ok(exact.variants[0]!.share > broad.variants[0]!.share);
});

test("keywordIdeas returns related keywords first", () => {
  const b = FICTIONAL_BRANDS.find((x) => x.id === "remitrove")!;
  const ideas = keywordIdeas(b, ["ap automation"], { limit: 20 });
  assert.ok(ideas.length > 5);
  assert.ok(ideas.slice(0, 5).every((i) => i.text.includes("ap") || i.text.includes("accounts payable") || i.text.includes("invoice")), ideas.slice(0, 5).map((i) => i.text).join(", "));
  assert.ok(ideas.every((i) => !i.branded));
});

test("estimateMetaAudience: ranges, narrowing, too narrow, special ad categories", () => {
  const b = FICTIONAL_BRANDS.find((x) => x.id === "northloop")!;
  const broad = estimateMetaAudience(b, { locations: { countries: ["US"] } });
  assert.ok(broad.estimate > 150_000_000 && broad.status === "broad");
  assert.ok(broad.lower <= broad.estimate && broad.estimate <= broad.upper);
  const interest = estimateMetaAudience(b, { locations: { countries: ["US"] }, ageMin: 25, ageMax: 44, genders: ["female"], interests: ["Sustainable fashion", "Hiking"] });
  assert.ok(interest.estimate < broad.estimate / 5);
  assert.ok(interest.affinity > 1);
  const narrowed = estimateMetaAudience(b, { locations: { regions: ["US-VT"] }, ageMin: 60, ageMax: 62, genders: [2], interests: ["Sustainable fashion"], narrowing: [["Marathon"], ["Copywriting"]] });
  assert.ok(narrowed.estimate < interest.estimate);
  assert.equal(narrowed.status, "too_narrow");
  const mortgage = FICTIONAL_BRANDS.find((x) => x.id === "mesavane-home-lending")!;
  const sac = estimateMetaAudience(mortgage, { locations: { radiusMiles: 5 }, ageMin: 30, ageMax: 45, genders: ["male"], exclusions: ["Real estate"], specialAdCategories: ["FINANCIAL_PRODUCTS_SERVICES", "HOUSING"] });
  assert.deepEqual([...sac.restricted].sort(), ["age", "exclusions", "gender", "radius"]);
  assert.ok(sac.warnings.length >= 4);
  const adv = estimateMetaAudience(b, { locations: { countries: ["US"] }, interests: ["Sustainable fashion"], advantagePlusAudience: true });
  assert.ok(adv.estimate > interest.estimate);
  const ig = estimateMetaAudience(b, { locations: { countries: ["US"] }, placements: ["instagram_feed", "instagram_reels"] });
  assert.ok(ig.estimate < broad.estimate);
});

test("competitorsFor lists platform competitors with pressure", () => {
  const s = advance(withBrand("remitrove"), 24 * 20);
  const b = s.brands.remitrove!;
  const g = competitorsFor(b, "google");
  assert.equal(g.length, 3);
  assert.ok(g.every((c) => c.pressure >= 0 && c.pressure <= 1 && c.impressionShareHint > 0));
  assert.ok(g[0]!.pressure >= g[1]!.pressure);
});

test("brand.add builds a full brand from minimal BYO input", () => {
  const s = createWorkspace({ seed: 2 });
  const r = apply(s, {
    type: "brand.add",
    payload: {
      brand: {
        name: "Denver Drain Pros",
        vertical: "Plumbing",
        website: "https://denverdrainpros.example",
        description: "Drain cleaning and water heaters in Denver.",
        aov: 350,
        google: { keywords: [{ text: "plumber denver", monthlyVolume: 2900, lowTopBid: 9, highTopBid: 35, competition: "HIGH" }, { text: "drain cleaning denver", monthlyVolume: 720 }] },
      },
    },
  });
  assert.equal(r.ok, true, r.error?.message);
  const b = r.state.brands["denver-drain-pros"]!;
  assert.equal(b.vertical, "home_services");
  assert.equal(b.source, "byo");
  assert.equal(b.google!.keywords.length, 2);
  assert.ok(b.google!.keywords[0]!.variants.length > 0);
  assert.ok(b.meta!.interests.length > 0);
  assert.ok(b.funnel!.steps.length > 0);
  assert.equal(b.market!.history.length, 1);
  // second with same name gets a suffix
  const r2 = apply(r.state, { type: "brand.add", payload: { brand: { name: "Denver Drain Pros", vertical: "plumbing", website: "", description: "", aov: 300 } } });
  assert.equal(r2.ok, true);
  assert.ok(r2.state.brands["denver-drain-pros-2"]);
  // template keywords used when none given, minus template place names
  const kw = r2.state.brands["denver-drain-pros-2"]!.google!.keywords;
  assert.ok(kw.length > 50);
  assert.ok(!kw.some((k) => /woodlands|conroe|tomball|houston/.test(k.text)));
  assert.ok(query(r2.state, "brand.get", { brandId: "denver-drain-pros-2" }));
});

test("brand.add validation errors", () => {
  const s = createWorkspace();
  const bad = (brand: unknown) => apply(s, { type: "brand.add", payload: { brand } });
  assert.equal(bad({ name: "X", vertical: "saas", website: "nope", description: "", aov: 10 }).ok, false);
  assert.equal(bad({ name: "X", vertical: "saas", website: "", description: "", aov: -5 }).ok, false);
  assert.equal(bad({ name: "", vertical: "saas", website: "", description: "", aov: 5 }).ok, false);
  const inverted = bad({ name: "X", vertical: "saas", website: "", description: "", aov: 5, google: { keywords: [{ text: "a", lowTopBid: 5, highTopBid: 1 }] } });
  assert.equal(inverted.ok, false);
  assert.equal(inverted.error?.field, "brand.google.keywords");
  const ok = apply(s, { type: "brand.add", payload: { brand: { id: "acme", name: "Acme", vertical: "saas", website: "", description: "", aov: 5 } } });
  assert.equal(ok.ok, true);
  assert.equal(apply(ok.state, { type: "brand.add", payload: { brand: { id: "acme", name: "Acme", vertical: "saas", website: "", description: "", aov: 5 } } }).error?.code, "already_exists");
});

test("brand.update and brand.remove", () => {
  let s = withBrand("dustwren-cleaning");
  const u = apply(s, { type: "brand.update", payload: { brandId: "dustwren-cleaning", aov: 200, landingPage: { quality: 9 } } });
  assert.equal(u.ok, true);
  assert.equal(u.state.brands["dustwren-cleaning"]!.economics!.aov, 200);
  assert.equal(u.state.brands["dustwren-cleaning"]!.landingPage!.quality, 9);
  s = apply(u.state, { type: "account.create", payload: { platform: "google", name: "Tidy", brandId: "dustwren-cleaning" } }).state;
  assert.equal(apply(s, { type: "brand.remove", payload: { brandId: "dustwren-cleaning" } }).error?.code, "in_use");
  const fresh = withBrand("tempowyn");
  const rm = apply(fresh, { type: "brand.remove", payload: { brandId: "tempowyn" } });
  assert.equal(rm.ok, true);
  assert.equal(rm.state.brands.tempowyn, undefined);
});

test("queries respond", () => {
  const s = withBrand("cocina-zarzalito");
  assert.equal((query(s, "brand.templates") as unknown[]).length, 10);
  assert.equal((query(s, "brand.list") as unknown[]).length, 1);
  const c = query<{ meta: { costIndex: number }; upcoming: { name: string }[] }>(s, "market.conditions", { brandId: "cocina-zarzalito" });
  assert.ok(c.meta.costIndex > 0);
  assert.ok(c.upcoming.some((e) => e.name.includes("catering")));
  const kd = query<{ text: string }[]>(s, "market.keywordData", { brandId: "cocina-zarzalito", keywords: ["tacos near me", "vegan tacos"] });
  assert.equal(kd.length, 2);
  assert.ok(query(s, "market.queryVariants", { brandId: "cocina-zarzalito", keyword: "tacos near me", matchType: "broad" }));
  assert.ok(query(s, "market.audienceEstimate", { brandId: "cocina-zarzalito", targeting: { locations: { radiusMiles: 10 } } }));
  assert.ok((query(s, "market.targetingSearch", { q: "running" }) as unknown[]).length > 0);
  assert.equal((query(s, "market.competitors", { brandId: "cocina-zarzalito", platform: "meta" }) as unknown[]).length, 3);
  const slim = query<{ google: { keywords: unknown[] }; catalog?: unknown }>(s, "brand.get", { brandId: "cocina-zarzalito", omit: ["keywords", "catalog"] });
  assert.equal(slim.google.keywords.length, 0);
  assert.equal(slim.catalog, undefined);
  assert.equal(s.brands["cocina-zarzalito"]!.google!.keywords.length > 0, true, "query did not mutate state");
});

test("workspace with all brands stays small after 90 days", () => {
  let s = createWorkspace({ seed: 9 });
  for (const b of FICTIONAL_BRANDS.slice(0, 2)) s = apply(s, { type: "brand.addFictional", payload: { templateId: b.id } }).state;
  s = advance(s, 24 * 90);
  assert.ok(JSON.stringify(s.brands).length < 600_000, `brands JSON ${JSON.stringify(s.brands).length}`);
});

test("dailySearchVolume applies keyword seasonality once and day factors", () => {
  const s = withBrand("northloop");
  const b = s.brands.northloop!;
  const kw = b.google!.keywords.find((k) => k.text === "puffer jacket")!;
  const cm = dailySearchVolume(s, b, kw, "2026-11-30");
  const july = dailySearchVolume(s, b, kw, "2027-07-14");
  assert.ok(cm > july * 3, `puffer searches on Cyber Monday ${cm} vs July ${july}`);
  const avgDay = kw.monthlyVolume / 30.4;
  assert.ok(cm < avgDay * 8 && cm > avgDay, `cyber monday daily ${cm} vs avg ${avgDay}`);
  const plumber = withBrand("brazoswick-plumbing");
  const pc = marketConditions(plumber, "google", "2026-11-30", "brazoswick-plumbing");
  assert.ok(pc.volumeIndex < 1.9, `plumber demand doesn't follow retail Cyber Monday: ${pc.volumeIndex}`);
});

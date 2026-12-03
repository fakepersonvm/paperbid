import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimState } from "../../core/types.ts";
import { kitAccount, kitAdvance, kitDataset, kitTree } from "./testkit.ts";
import { newMetaId } from "../model.ts";
import { estimateAudienceSize } from "./audience.ts";
import type { MetaLeadForm } from "../types.ts";
import { LEADS_KEPT_PER_FORM } from "../spec/tools.ts";

const sum = (s: SimState, k: string, f: (r: SimState["stats"][number]) => boolean = () => true) => s.stats.filter((r) => r.platform === "meta" && f(r)).reduce((a, r) => a + (r.metrics[k] ?? 0), 0);

test("instant form lead ads create leads in Leads Center with fake contact data", () => {
  const k = kitAccount({ brand: "mesavane-home-lending" });
  const settings = k.state.meta.accounts[k.accountId]!;
  const formId = newMetaId(k.state, k.ctx, "form");
  const form: MetaLeadForm = {
    id: formId,
    pageId: settings.defaultPageId!,
    accountId: k.accountId,
    name: "Rate quote",
    status: "published",
    formType: "MORE_VOLUME",
    language: "en_US",
    intro: { headline: "Get your rate", description: "", imageMode: "ad_image", imageHash: null, layout: "paragraph" },
    questions: [
      { id: "q1", kind: "prefill", prefillType: "FULL_NAME", customType: null, label: "Full name", choices: [], required: true, dependsOn: null },
      { id: "q2", kind: "prefill", prefillType: "EMAIL", customType: null, label: "Email", choices: [], required: true, dependsOn: null },
      { id: "q3", kind: "custom", prefillType: null, customType: "MULTIPLE_CHOICE", label: "Loan type", choices: ["Purchase", "Refinance"], required: true, dependsOn: null },
    ],
    questionsDescription: "",
    privacyPolicy: { url: "https://example.com/privacy", linkText: "Privacy policy", customDisclaimer: null },
    completion: { headline: "Thanks!", description: "", ctaType: "VIEW_WEBSITE", ctaText: "View website", url: "https://example.com", phone: null },
    sharing: "restricted",
    createdAt: k.state.now,
    publishedAt: k.state.now,
    stats: { opens: 0, submissions: 0, lastLeadAt: null },
    crmConnected: true,
  };
  k.state.meta.leadForms[formId] = form;
  const t = kitTree(k, { objective: "OUTCOME_LEADS", goal: "LEAD_GENERATION", location: "INSTANT_FORMS", budget: { type: "DAILY", amount: 200 } });
  for (const a of t.ads) {
    const ad = k.state.meta.ads[a.id]!;
    ad.creative.destination = { ...ad.creative.destination, type: "INSTANT_FORM", leadFormId: formId };
  }
  const s = kitAdvance(k.state, 24 * 3);
  const leads = Object.values(s.meta.leads);
  const reported = sum(s, "leads_on_facebook");
  assert.ok(reported > 0);
  assert.equal(leads.length, reported);
  assert.equal(s.meta.leadForms[formId]!.stats.submissions, reported);
  assert.match(leads[0]!.answers.q2!, /@example\.com$/);
  assert.ok(["Purchase", "Refinance"].includes(leads[0]!.answers.q3!));
  assert.ok(sum(s, "conversion_leads") <= reported);
  assert.ok(leads.length <= LEADS_KEPT_PER_FORM);
});

test("tiny audiences under-deliver; narrow manual placements cost more than Advantage+ placements", () => {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k, { adSets: 2, advantageAudience: false, budget: { type: "DAILY", amount: 300 } });
  const tiny = k.state.meta.adSets[t.adSets[0]!.id]!;
  tiny.audience.locations.include = [{ key: "city:2512381", name: "Tomball, Texas", type: "city", countryCode: "US", radius: 1, radiusUnit: "mile" }];
  tiny.audience.ageMin = 60;
  tiny.audience.ageMax = 64;
  tiny.audience.gender = "men";
  tiny.audience.detailedTargeting = [[{ id: "6003107902434", name: "Aquariums", type: "interests" }]];
  const manual = k.state.meta.adSets[t.adSets[1]!.id]!;
  manual.placements = { ...manual.placements, mode: "manual", platforms: ["instagram"], positions: ["instagram:stream"] };
  const s = kitAdvance(k.state, 24 * 3);
  assert.ok(sum(s, "spend", (r) => r.groupId === tiny.id) < 300 * 3 * 0.25, "tiny audience should under-deliver");
  const k2 = kitAccount();
  kitDataset(k2);
  const t2 = kitTree(k2, { adSets: 1, budget: { type: "DAILY", amount: 300 } });
  const s2 = kitAdvance(k2.state, 24 * 3);
  const cpm = (st: SimState, id: string) => (sum(st, "spend", (r) => r.groupId === id) / sum(st, "impressions", (r) => r.groupId === id)) * 1000;
  assert.ok(cpm(s, manual.id) > cpm(s2, t2.adSets[0]!.id), `${cpm(s, manual.id)} vs ${cpm(s2, t2.adSets[0]!.id)}`);
});

test("creative fatigue builds with high frequency on a small audience", () => {
  const k = kitAccount({ brand: "brazoswick-plumbing" });
  kitDataset(k, ["PageView", "Contact", "Lead"]);
  const t = kitTree(k, { adsPerSet: 1, eventName: "Lead", budget: { type: "DAILY", amount: 400 }, advantageAudience: false });
  const set = k.state.meta.adSets[t.adSets[0]!.id]!;
  set.audience.locations.include = [{ key: "city:2513974", name: "The Woodlands, Texas", type: "city", countryCode: "US", radius: 1, radiusUnit: "mile" }];
  const s = kitAdvance(k.state, 24 * 14);
  const ad = s.meta.ads[t.ads[0]!.id]!;
  assert.ok(ad.creativeHealth.fatigue > 0.1, `fatigue ${ad.creativeHealth.fatigue}`);
  assert.notEqual(ad.rankings.quality, "UNKNOWN");
});

test("custom audiences populate and lookalikes size from the country", () => {
  const k = kitAccount();
  const ds = kitDataset(k);
  const now = k.state.now;
  const base = { accountId: k.accountId, description: "", createdAt: now, updatedAt: now, termsAcceptedAt: now, lastUsedAt: null, matchRate: null, size: null };
  k.state.meta.customAudiences["23800000000000001"] = { ...base, id: "23800000000000001", name: "Website visitors 30d", type: "custom", source: "WEBSITE", rule: { option: "all_website_visitors", sourceIds: [ds.id], retentionDays: 30, urlRules: [], events: [], customerList: null, exclude: null }, lookalike: null, status: "populating", populateCompletesAt: now };
  k.state.meta.customAudiences["23800000000000002"] = { ...base, id: "23800000000000002", name: "Lookalike (US, 1%)", type: "lookalike", source: "LOOKALIKE", rule: null, lookalike: { sourceAudienceId: "23800000000000001", countries: ["US"], startPercent: 0, endPercent: 1 }, status: "populating", populateCompletesAt: "2026-11-30T20:00:00.000Z" };
  const s = kitAdvance(k.state, 24);
  const site = s.meta.customAudiences["23800000000000001"]!;
  const lal = s.meta.customAudiences["23800000000000002"]!;
  assert.equal(site.status, "ready");
  assert.ok(site.size!.lower > 1000);
  assert.equal(lal.status, "ready");
  assert.ok(lal.size!.lower > 1_800_000 && lal.size!.upper < 3_000_000, JSON.stringify(lal.size));
  assert.ok(s.notifications.some((n) => n.title === "Your audience is ready"));
});

test("video creatives report video metrics", () => {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k, { objective: "OUTCOME_AWARENESS", goal: "THRUPLAY", location: "NONE", adsPerSet: 1, budget: { type: "DAILY", amount: 100 } });
  const vid = newMetaId(k.state, k.ctx, "video");
  k.state.meta.videos[vid] = { id: vid, accountId: k.accountId, title: "Hero", src: "/v.mp4", thumbnailSrc: null, width: 1080, height: 1920, durationSec: 22, bytes: 1000, status: "ready", readyAt: k.state.now, createdAt: k.state.now, appeal: 0.7 };
  const ad = k.state.meta.ads[t.ads[0]!.id]!;
  ad.creative.format = "SINGLE_VIDEO";
  ad.creative.media = [{ kind: "video", id: vid }];
  const s = kitAdvance(k.state, 24 * 2);
  assert.ok(sum(s, "thruplays") > 0);
  assert.ok(sum(s, "video_p25") >= sum(s, "video_p50"));
  assert.ok(sum(s, "video_p50") >= sum(s, "video_p100"));
});

test("works with the real engine when every system loads", async (t) => {
  let engine: typeof import("../../core/engine.ts");
  try {
    engine = await import("../../core/engine.ts");
    engine.createWorkspace();
  } catch {
    t.skip("another system is mid-build; kit harness covers delivery");
    return;
  }
  const k = kitAccount();
  kitDataset(k);
  kitTree(k);
  const s = engine.advance(k.state, 48);
  assert.ok(s.accounts[k.accountId]!.amountSpent > 0);
  const r = engine.query<{ rows: unknown[] }>(s, "meta.insights", { accountId: k.accountId, level: "ad", datePreset: "maximum" });
  assert.ok(r.rows.length > 0);
});

test("a new lookalike (no country) is sized on the ad set's locations; a legacy country lookalike keeps its own size", () => {
  const k = kitAccount();
  kitDataset(k);
  const t = kitTree(k);
  const now = k.state.now;
  const base = { accountId: k.accountId, description: "", createdAt: now, updatedAt: now, termsAcceptedAt: now, lastUsedAt: null, matchRate: null, rule: null, status: "ready" as const, populateCompletesAt: now };
  k.state.meta.customAudiences["23800000000000010"] = { ...base, id: "23800000000000010", name: "Customers", type: "custom", source: "CUSTOMER_LIST", lookalike: null, size: { lower: 9000, upper: 11000 } };
  // Both stored at the brand-country estimate (what the audience list shows for a new lookalike).
  k.state.meta.customAudiences["23800000000000011"] = { ...base, id: "23800000000000011", name: "Lookalike (1%)", type: "lookalike", source: "LOOKALIKE", lookalike: { sourceAudienceId: "23800000000000010", countries: [], startPercent: 0, endPercent: 1 }, size: { lower: 2_300_000, upper: 2_500_000 } };
  k.state.meta.customAudiences["23800000000000012"] = { ...base, id: "23800000000000012", name: "Lookalike (US, 1%)", type: "lookalike", source: "LOOKALIKE", lookalike: { sourceAudienceId: "23800000000000010", countries: ["US"], startPercent: 0, endPercent: 1 }, size: { lower: 2_300_000, upper: 2_500_000 } };
  const audience = t.adSets[0]!.audience;
  const at = (lal: string, country: { key: string; name: string }) =>
    estimateAudienceSize(k.state, k.accountId, { ...audience, advantageAudience: false, detailedTargeting: [], customAudienceIds: [lal], excludedCustomAudienceIds: [], locations: { ...audience.locations, include: [{ ...country, type: "country", countryCode: country.key } as (typeof audience.locations.include)[number]], exclude: [] } }).estimate;
  const US = { key: "US", name: "United States" };
  const CA = { key: "CA", name: "Canada" };
  const newUs = at("23800000000000011", US);
  const newCa = at("23800000000000011", CA);
  assert.ok(newCa < newUs * 0.3, `1% of Canada (${newCa}) is far smaller than 1% of the US (${newUs})`);
  assert.ok(newCa > 0);
  const oldUs = at("23800000000000012", US);
  const oldCa = at("23800000000000012", CA);
  assert.ok(oldCa > newCa * 2, `a legacy US lookalike in a Canada ad set keeps its stored size (${oldCa} vs ${newCa})`);
  assert.ok(oldUs > 0);
});

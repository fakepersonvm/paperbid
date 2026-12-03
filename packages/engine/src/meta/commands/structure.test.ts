import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "../../core/engine.ts";
import { addHours } from "../../core/time.ts";
import { world, withDataset, liveTraffic, testCtx } from "./test-helpers.ts";
import { MANUAL_PLACEMENTS_REMOVED_OBJECTIVES } from "../spec/placements.ts";
import { revealDueMetaReviews, metaReviewOutcome } from "./review.ts";
import { placementMix } from "../delivery/profile.ts";
import { brandForAccount } from "../delivery/cache.ts";
import { metaCommands, metaCommandQueries } from "./index.ts";

test("catalog: every command and query has a description and a unique name", () => {
  const names = new Set<string>();
  for (const c of [...metaCommands.map((x) => x.type), ...metaCommandQueries.map((x) => x.name)]) {
    assert.ok(!names.has(c), `duplicate ${c}`);
    names.add(c);
  }
  for (const c of metaCommands) {
    assert.ok(c.type.startsWith("meta."), c.type);
    assert.ok(c.description.length > 30, `${c.type} needs a description`);
  }
  for (const q of metaCommandQueries) assert.ok(q.description.length > 20, q.name);
  for (const t of ["meta.campaign.create", "meta.drafts.publish", "meta.audience.createLookalike", "meta.dataset.testEvents.send", "meta.experiment.create", "meta.rule.create", "meta.adAccount.setSpendingLimit", "meta.ad.requestReview", "meta.entities.setBudget"])
    assert.ok(names.has(t), t);
});

test("quick creation (UI): drafts with Ads Manager defaults", () => {
  const w = world();
  const r = w.ok<{ campaignId: string; adSetId: string; adId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_SALES" } });
  const c = w.s.meta.campaigns[r.campaignId]!;
  const s = w.s.meta.adSets[r.adSetId]!;
  const a = w.s.meta.ads[r.adId]!;
  assert.equal(c.name, "New Sales Campaign");
  assert.equal(s.name, "New Sales Ad Set");
  assert.equal(a.name, "New Sales Ad");
  assert.equal(c.publishedAt, null);
  assert.equal(c.advantagePlusSetup, true, "Advantage+ setup on by default for Sales");
  assert.equal(c.advantageCampaignBudget, true);
  assert.deepEqual(c.budget, { type: "DAILY", amount: 20 });
  assert.equal(s.budget, null, "CBO: budget at campaign level");
  assert.equal(s.conversionLocation, "WEBSITE");
  assert.equal(s.performanceGoal, "OFFSITE_CONVERSIONS");
  assert.equal(s.conversionEvent?.eventName, "Purchase");
  assert.equal(s.audience.advantageAudience, true);
  assert.equal(s.placements.mode, "advantage");
  assert.deepEqual(s.attribution, { model: "STANDARD", clickThroughDays: 7, engageThroughDays: 1, viewThroughDays: 1 });
  assert.ok(s.audienceSize && s.audienceSize.upper > 1_000_000, "audience size seeded");
  assert.equal(a.identity.pageId, w.pageId);
  assert.equal(a.creative.callToAction, "SHOP_NOW");
  assert.equal(a.creative.destination.url, w.s.brands[Object.keys(w.s.brands)[0]!]!.website);
  assert.equal(a.creative.enhancements.visual_touch_ups, true, "UI pre-checks default enhancements");
  const d = w.q<{ count: number }>("meta.drafts.list", { accountId: w.accountId });
  assert.equal(d.count, 3);
  const st = w.q<{ rows: { deliveryStatus: { label: string } }[] }>("meta.entities.list", { accountId: w.accountId, level: "campaign" });
  assert.equal(st.rows[0]!.deliveryStatus.label, "Draft");
});

test("publish is all-or-nothing and lists every error", () => {
  const w = world();
  const r = w.ok<{ adId: string; adSetId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_SALES" } });
  const v = w.q<{ ok: boolean; items: { id: string; errors: { field?: string; code: string }[] }[] }>("meta.drafts.validate", { accountId: w.accountId });
  assert.equal(v.ok, false);
  const adErrs = v.items.find((i) => i.id === r.adId)!.errors;
  assert.ok(adErrs.some((e) => e.field === "creative.media"), "needs media");
  const setErrs = v.items.find((i) => i.id === r.adSetId)!.errors;
  assert.ok(setErrs.some((e) => e.field === "conversionEvent.datasetId" && e.code === "invalid_parameter"), "needs dataset");
  const e = w.bad("meta.drafts.publish", { accountId: w.accountId });
  assert.equal(e.code, "publish_blocked");
  assert.match(e.message, /need your attention before you can publish/);
  assert.match(e.message, /Ad set "New Sales Ad Set": Select a dataset/);
  assert.equal(Object.values(w.s.meta.campaigns)[0]!.publishedAt, null, "nothing published");
});

test("UI publish flow: fix errors, publish, review submitted, learning starts", () => {
  const w = world();
  const ds = withDataset(w);
  const r = w.ok<{ campaignId: string; adSetId: string; adId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_SALES" } });
  assert.equal(w.s.meta.adSets[r.adSetId]!.conversionEvent?.datasetId, ds, "default dataset used");
  const img = w.image("hero");
  w.ok("meta.ad.update", { adId: r.adId, changes: { creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Cold-weather layers, built to last."], headlines: ["Northloop winter"] } } });
  const res = w.ok<{ published: unknown[]; reviewSubmitted: string[] }>("meta.drafts.publish", { accountId: w.accountId });
  assert.equal(res.published.length, 3);
  assert.deepEqual(res.reviewSubmitted, [r.adId]);
  const ad = w.s.meta.ads[r.adId]!;
  assert.equal(ad.review.status, "PENDING_REVIEW");
  assert.ok(ad.review.completesAt! > w.s.now);
  assert.ok(ad.creativeId && w.s.meta.creatives[ad.creativeId], "creative snapshot");
  assert.ok(ad.postId && w.s.meta.posts[ad.postId]?.kind === "ad", "dark post");
  const s = w.s.meta.adSets[r.adSetId]!;
  assert.equal(s.learning.phase, "learning");
  assert.equal(s.learning.startedAt, w.s.now);
  assert.equal(w.s.meta.campaigns[r.campaignId]!.advantageState.state, "ADVANTAGE_PLUS_SALES");
  assert.equal(w.q<{ count: number }>("meta.drafts.list", { accountId: w.accountId }).count, 0);
});

test("API actors write live with Graph-style errors; UI gets plain copy with fields", () => {
  const w = world();
  const eApi = w.bad("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_TRAFFIC" }, "api");
  assert.equal(eApi.message, "(#100) Please enter a campaign name.");
  assert.equal(eApi.field, "name");
  const { id } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_TRAFFIC", name: "API campaign" }, "api");
  assert.ok(w.s.meta.campaigns[id]!.publishedAt, "published immediately");
  assert.equal(w.s.meta.campaigns[id]!.advantagePlusSetup, false);
  const eUi = w.bad("meta.adset.create", { campaignId: id, budget: { type: "DAILY", amount: 0.5 } });
  assert.equal(eUi.message, "Your daily budget must be at least $1.00.");
  assert.equal(eUi.field, "budget.amount");
});

test("ad set validation: goals, budgets, schedule, special ad categories", () => {
  const w = world();
  const { id: cid } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_TRAFFIC", name: "T" }, "api");
  const base = { campaignId: cid, name: "S", budget: { type: "DAILY", amount: 10 } };
  assert.equal(w.bad("meta.adset.create", { ...base, performanceGoal: "OFFSITE_CONVERSIONS" }, "api").field, "performanceGoal");
  assert.equal(w.bad("meta.adset.create", { ...base, conversionLocation: "INSTANT_FORMS" }, "api").field, "conversionLocation");
  assert.equal(w.bad("meta.adset.create", { campaignId: cid, name: "S" }, "api").message, "(#100) Enter a daily or lifetime budget for your ad set.");
  assert.equal(w.bad("meta.adset.create", { ...base, budget: { type: "LIFETIME", amount: 100 } }, "api").field, "schedule.endTime");
  const end = addHours(w.s.now, 24 * 10);
  assert.match(w.bad("meta.adset.create", { ...base, budget: { type: "LIFETIME", amount: 5 }, schedule: { endTime: end } }, "api").message, /lifetime budget must be at least \$10\.00/);
  assert.equal(w.bad("meta.adset.create", { ...base, billingEvent: "LINK_CLICKS", budget: { type: "DAILY", amount: 3 }, performanceGoal: "LINK_CLICKS" }, "api").message, "(#100) Your daily budget must be at least $5.00.");
  assert.equal(w.bad("meta.adset.create", { ...base, dayparting: [{ days: [1], startMinute: 540, endMinute: 1020 }] }, "api").field, "dayparting");
  assert.equal(w.bad("meta.adset.create", { ...base, bidStrategy: "COST_CAP" }, "api").field, "bidAmount");
  assert.equal(w.bad("meta.adset.create", { ...base, bidStrategy: "LOWEST_COST_WITH_MIN_ROAS", roasGoal: 2 }, "api").code, "invalid_parameter");
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: true, minAgeControl: 30 } }, "api").field, "audience.minAgeControl");
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { detailedTargetingExclusions: [{ id: "6003277229526" }] } }, "api").field, "audience.detailedTargetingExclusions");
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { locations: { include: [] } } }, "api").field, "audience.locations.include");
  assert.equal(w.bad("meta.adset.create", { ...base, placements: { mode: "manual", positions: [] } }, "api").field, "placements.positions");
  assert.equal(w.bad("meta.adset.create", { ...base, schedule: { startTime: w.s.now, endTime: addHours(w.s.now, -5) } }, "api").field, "schedule.endTime");
  // EU targeting: DSA beneficiary/payer is prefilled from the Page name.
  const eu = w.ok<{ id: string }>("meta.adset.create", { ...base, audience: { locations: { include: [{ key: "DE" }] } } }, "api");
  assert.equal(w.s.meta.adSets[eu.id]!.dsaBeneficiary, w.s.meta.pages[w.pageId]!.name);
  // Sponsored messages are not available for Awareness: removed silently.
  const { id: aw } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_AWARENESS", name: "A" }, "api");
  const s2 = w.ok<{ id: string }>("meta.adset.create", { campaignId: aw, name: "S", budget: { type: "DAILY", amount: 5 }, placements: { mode: "manual", positions: ["facebook:feed", "messenger:sponsored_messages"] } }, "api");
  assert.deepEqual(w.s.meta.adSets[s2.id]!.placements.positions, ["facebook:feed"]);
});

test("special ad categories lock targeting; politics needs authorization and no EU", () => {
  const w = world("mesavane-home-lending");
  assert.equal(w.bad("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_LEADS", name: "H", specialAdCategories: ["HOUSING"] }, "api").field, "specialAdCategoryCountries");
  const { id } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_LEADS", name: "H", specialAdCategories: ["HOUSING", "FINANCIAL_PRODUCTS_SERVICES"], specialAdCategoryCountries: ["US"], advantagePlusSetup: false, advantageCampaignBudget: false }, "api");
  const base = { campaignId: id, name: "S", budget: { type: "DAILY", amount: 20 }, conversionLocation: "INSTANT_FORMS", audience: { advantageAudience: false } };
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, ageMin: 25 } }, "api").field, "audience.ageMin");
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, gender: "women" } }, "api").field, "audience.gender");
  assert.match(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, locations: { include: [{ key: "city:2471217", radius: 5 }] } } }, "api").message, /at least 15 miles/);
  assert.match(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, locations: { include: [{ key: "zip:85004" }] } } }, "api").message, /ZIP codes/);
  assert.match(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, detailedTargeting: [[{ id: "6003277229526", name: "Physical fitness" }]] } }, "api").message, /isn't available for ads in a special ad category/);
  w.ok("meta.adset.create", { ...base, audience: { advantageAudience: false, detailedTargeting: [[{ id: "6003020834693", name: "Real estate" }]], locations: { include: [{ key: "city:2471217", radius: 15 }] } } }, "api");
  // Custom audience exclusions aren't available either (Help Center 2220749868045706).
  const list = w.ok<{ id: string }>("meta.audience.createCustom", { accountId: w.accountId, name: "Customers", source: "CUSTOMER_LIST", rule: { customerList: { rows: 5000, identifiers: ["email"] } }, acceptTerms: true });
  w.s.meta.customAudiences[list.id]!.status = "ready";
  w.s.meta.customAudiences[list.id]!.size = { lower: 3000, upper: 3600 };
  const ex = w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, excludedCustomAudienceIds: [list.id] } }, "api");
  assert.equal(ex.field, "audience.excludedCustomAudienceIds");
  assert.match(ex.message, /Excluding custom audiences isn't available/);
  w.ok("meta.adset.create", { ...base, audience: { advantageAudience: false, customAudienceIds: [list.id] } }, "api");
  // Lookalike exclusions are blocked too, with or without Advantage+ audience.
  const lal = w.ok<{ ids: string[] }>("meta.audience.createLookalike", { accountId: w.accountId, sourceAudienceId: list.id, percents: [1] });
  w.s.meta.customAudiences[lal.ids[0]!]!.status = "ready";
  w.s.meta.customAudiences[lal.ids[0]!]!.size = { lower: 2_000_000, upper: 2_400_000 };
  assert.match(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: false, excludedCustomAudienceIds: [lal.ids[0]] } }, "api").message, /Excluding custom audiences isn't available/);
  assert.equal(w.bad("meta.adset.create", { ...base, audience: { advantageAudience: true, excludedCustomAudienceIds: [list.id] } }, "api").field, "audience.excludedCustomAudienceIds");
  // Objective / categories are immutable after publish
  assert.equal(w.bad("meta.campaign.update", { campaignId: id, changes: { specialAdCategories: [] } }, "api").message, "(#100) Special ad categories can't be changed after a campaign is published.");
  assert.equal(w.bad("meta.campaign.update", { campaignId: id, changes: { objective: "OUTCOME_SALES" } }, "api").field, "objective");
  // Politics
  assert.equal(w.bad("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_AWARENESS", name: "P", specialAdCategories: ["ISSUES_ELECTIONS_POLITICS"], specialAdCategoryCountries: ["US"] }, "api").code, "authorization_required");
  assert.match(w.bad("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_AWARENESS", name: "P", specialAdCategories: ["ISSUES_ELECTIONS_POLITICS"], specialAdCategoryCountries: ["FR"] }, "api").message, /European Union/);
});

test("ad validation: media, text limits, destination, CTA, carousel, ads per ad set", () => {
  const w = world();
  const t = liveTraffic(w);
  const img = w.image();
  const base = { adSetId: t.adSetId, name: "X", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Hello"], destination: { url: "https://northloop.example.com" } } };
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, media: [] } }, "api").field, "creative.media");
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, media: [{ kind: "image", id: "nope" }] } }, "api").message, "(#100) We couldn't find this image or video in your media library.");
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, primaryTexts: ["a", "b", "c", "d", "e", "f"] } }, "api").field, "creative.primaryTexts");
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, headlines: ["x".repeat(256)] } }, "api").field, "creative.headlines.0");
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, destination: { url: "notaurl" } } }, "api").field, "creative.destination.url");
  assert.match(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, callToAction: "CALL_NOW" } }, "api").message, /Call now/);
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, format: "CAROUSEL", carousel: { cards: [{ media: { kind: "image", id: img } }] } } }, "api").message, "(#100) Carousel ads need between 2 and 10 cards.");
  w.ok("meta.ad.create", { ...base, creative: { ...base.creative, format: "CAROUSEL", carousel: { cards: [{ media: { kind: "image", id: img }, headline: "A" }, { media: { kind: "image", id: img }, headline: "B" }] } } }, "api");
  // Over recommended length is a warning, not an error
  w.ok("meta.ad.create", { ...base, creative: { ...base.creative, primaryTexts: ["x".repeat(400)] } }, "user");
  // Videos must finish processing
  const v = w.ok<{ id: string }>("meta.media.uploadVideo", { accountId: w.accountId, title: "clip", src: "/brands/test/clip.mp4", width: 1080, height: 1920, durationSec: 15, bytes: 2_000_000 });
  assert.equal(w.bad("meta.ad.create", { ...base, creative: { ...base.creative, media: [{ kind: "video", id: v.id }] } }, "api").message, "(#100) Your video is still processing. Try again when it's ready.");
  // 50 ads per ad set
  for (let i = w.s.meta.ads ? Object.values(w.s.meta.ads).filter((a) => a.adSetId === t.adSetId).length : 0; i < 50; i++) w.ok("meta.ad.create", { ...base, name: `A${i}` }, "user");
  assert.equal(w.bad("meta.ad.create", { ...base, name: "A51" }, "user").code, "limit_reached");
});

test("drafts on published items: In draft, publish merges, discard drops", () => {
  const w = world();
  const t = liveTraffic(w);
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 80 } } });
  const s = w.s.meta.adSets[t.adSetId]!;
  assert.equal(s.budget!.amount, 50, "published value unchanged");
  assert.deepEqual(s.draft!.changes.budget, { type: "DAILY", amount: 80 });
  const list = w.q<{ items: { changes: { text: string }[]; significantEdits: string[] }[] }>("meta.drafts.list", { accountId: w.accountId });
  assert.equal(list.items[0]!.changes[0]!.text, "Budget: $50.00 daily -> $80.00 daily");
  assert.deepEqual(list.items[0]!.significantEdits, ["budget.amount"]);
  const v = w.q<{ items: { warnings: { message: string }[] }[] }>("meta.drafts.validate", { accountId: w.accountId });
  assert.ok(v.items[0]!.warnings.some((x) => /re-enter the learning phase/.test(x.message)));
  const rows = w.q<{ rows: { deliveryStatus: { inDraft: boolean }; entity: { budget: { amount: number } } }[] }>("meta.entities.list", { accountId: w.accountId, level: "adset" });
  assert.equal(rows.rows[0]!.deliveryStatus.inDraft, true);
  assert.equal(rows.rows[0]!.entity.budget.amount, 80, "tables show the draft overlay");
  // Reverting the value drops the draft
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 50 } } });
  assert.equal(w.s.meta.adSets[t.adSetId]!.draft, null);
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { name: "Renamed" } });
  w.ok("meta.drafts.discard", { accountId: w.accountId });
  assert.equal(w.s.meta.adSets[t.adSetId]!.name, "US broad");
  w.ok("meta.adset.update", { adSetId: t.adSetId, changes: { name: "Renamed" } });
  w.ok("meta.drafts.publish", { accountId: w.accountId, ids: [t.adSetId] });
  assert.equal(w.s.meta.adSets[t.adSetId]!.name, "Renamed");
  assert.equal(w.s.meta.adSets[t.adSetId]!.learning.resetCount, 0, "rename isn't significant");
  assert.equal(w.bad("meta.drafts.publish", { accountId: w.accountId }).message, "There are no drafts to publish.");
});

test("significant edits reset learning (budget > 20%, audience) and audience edits re-review ads", () => {
  const w = world();
  const t = liveTraffic(w);
  const s0 = w.s.meta.adSets[t.adSetId]!;
  assert.equal(s0.learning.phase, "learning");
  w.s = advance(w.s, 2);
  const small = w.ok<{ learningReset: string[] }>("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 55 } } }, "api");
  assert.deepEqual(small.learningReset, [], "+10% isn't significant");
  const big = w.ok<{ learningReset: string[]; significantEdits: string[] }>("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 90 } } }, "api");
  assert.deepEqual(big.learningReset, [t.adSetId]);
  const s1 = w.s.meta.adSets[t.adSetId]!;
  assert.equal(s1.learning.resetCount, 1);
  assert.equal(s1.learning.eventsSinceStart, 0);
  assert.equal(s1.learning.lastSignificantEditAt, w.s.now);
  const before = w.s.meta.ads[t.adId]!.review.reviewCount;
  const aud = w.ok<{ reviewSubmitted: string[] }>("meta.adset.update", { adSetId: t.adSetId, changes: { audience: { locations: { include: [{ key: "CA" }] } } } }, "api");
  assert.deepEqual(aud.reviewSubmitted, [t.adId]);
  assert.equal(w.s.meta.ads[t.adId]!.review.reviewCount, before + 1);
  assert.equal(w.s.meta.adSets[t.adSetId]!.audience.locations.include[0]!.name, "Canada");
  // budget type can't switch after publish
  assert.equal(w.bad("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "LIFETIME", amount: 500 }, schedule: { endTime: addHours(w.s.now, 24 * 30) } } }, "api").message, "(#100) You can't switch between a daily and lifetime budget after the ad set has been published.");
});

test("ad edits: creative change = new creative + re-review + learning reset; name change = nothing", () => {
  const w = world();
  const t = liveTraffic(w);
  const c0 = w.s.meta.ads[t.adId]!.creativeId;
  const r1 = w.ok<{ reviewSubmitted: string[]; learningReset: string[] }>("meta.ad.update", { adId: t.adId, changes: { name: "Renamed ad" } }, "api");
  assert.deepEqual(r1.reviewSubmitted, []);
  assert.deepEqual(r1.learningReset, []);
  const r2 = w.ok<{ reviewSubmitted: string[]; learningReset: string[] }>("meta.ad.update", { adId: t.adId, changes: { creative: { headlines: ["New headline"] } } }, "api");
  assert.deepEqual(r2.reviewSubmitted, [t.adId]);
  assert.deepEqual(r2.learningReset, [t.adSetId]);
  assert.notEqual(w.s.meta.ads[t.adId]!.creativeId, c0);
  assert.deepEqual(w.s.meta.creatives[c0!]!.adIds, []);
  // Adding a new ad to a live ad set is significant too
  const img = w.image();
  const r3 = w.ok<{ learningReset: string[] }>("meta.ad.create", { adSetId: t.adSetId, name: "Ad 2", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Hi"], destination: { url: "https://northloop.example.com" } } }, "api");
  assert.deepEqual(r3.learningReset, [t.adSetId]);
});

test("on/off toggle is immediate; 7-day pause resets learning; archive and delete cascade", () => {
  const w = world();
  const t = liveTraffic(w);
  w.ok("meta.entities.setStatus", { level: "adset", ids: [t.adSetId], status: "PAUSED" });
  assert.equal(w.s.meta.adSets[t.adSetId]!.status, "PAUSED");
  assert.equal(w.s.meta.adSets[t.adSetId]!.pausedAt, w.s.now);
  w.s = advance(w.s, 24 * 8);
  const on = w.ok<{ learningReset: string[] }>("meta.entities.setStatus", { level: "adset", ids: [t.adSetId], status: "ACTIVE" });
  assert.deepEqual(on.learningReset, [t.adSetId]);
  w.ok("meta.entities.archive", { level: "campaign", ids: [t.campaignId] });
  assert.equal(w.s.meta.ads[t.adId]!.status, "ARCHIVED");
  assert.equal(w.bad("meta.entities.setStatus", { level: "ad", ids: [t.adId], status: "ACTIVE" }).message, "This ad has been archived. Archived ads can't be edited.");
  assert.equal(w.bad("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 10 } } }, "api").code, "archived");
  w.ok("meta.entities.rename", { level: "adset", id: t.adSetId, name: "Archived but renamed" });
  w.ok("meta.entities.delete", { level: "campaign", ids: [t.campaignId] });
  assert.equal(w.s.meta.adSets[t.adSetId]!.status, "DELETED");
  assert.ok(w.s.meta.adSets[t.adSetId]!.deletedAt);
  // A never-published draft is removed entirely
  const d = w.ok<{ campaignId: string; adId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_TRAFFIC" } });
  w.ok("meta.entities.delete", { level: "campaign", ids: [d.campaignId] });
  assert.equal(w.s.meta.campaigns[d.campaignId], undefined);
  assert.equal(w.s.meta.ads[d.adId], undefined);
  assert.equal(w.bad("meta.entities.archive", { level: "campaign", ids: [w.ok<{ campaignId: string }>("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_TRAFFIC" } }).campaignId] }).title, "Can't archive a draft");
});

test("duplicate: naming, children, fresh state, target campaign rules", () => {
  const w = world();
  const t = liveTraffic(w);
  const d1 = w.ok<{ ids: string[]; created: { level: string; id: string }[]; reviewSubmitted: string[] }>("meta.entities.duplicate", { level: "campaign", id: t.campaignId }, "api");
  const c1 = w.s.meta.campaigns[d1.ids[0]!]!;
  assert.equal(c1.name, "Traffic test - Copy");
  assert.equal(c1.status, "PAUSED");
  assert.equal(c1.duplicatedFrom, t.campaignId);
  assert.equal(d1.created.length, 3);
  assert.equal(d1.reviewSubmitted.length, 1, "published copies go through review");
  const d2 = w.ok<{ ids: string[] }>("meta.entities.duplicate", { level: "campaign", id: t.campaignId, copies: 2 }, "user");
  assert.deepEqual(d2.ids.map((id) => w.s.meta.campaigns[id]!.name), ["Traffic test - Copy 2", "Traffic test - Copy 3"]);
  assert.equal(w.s.meta.campaigns[d2.ids[0]!]!.publishedAt, null, "UI copies are drafts");
  const sales = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_SALES", name: "S", advantagePlusSetup: false }, "api");
  assert.match(w.bad("meta.entities.duplicate", { level: "adset", id: t.adSetId, targetCampaignId: sales.id }, "api").message, /Traffic objective/);
  const ad = w.ok<{ ids: string[] }>("meta.entities.duplicate", { level: "ad", id: t.adId }, "api");
  const a1 = w.s.meta.ads[ad.ids[0]!]!;
  assert.equal(a1.review.reviewCount, 1);
  assert.equal(a1.adSetId, t.adSetId);
});

test("Advantage+ campaign budget toggle moves budgets; bulk budget edit", () => {
  const w = world();
  const t = liveTraffic(w, { budget: 30 });
  const img = w.image();
  const s2 = w.ok<{ id: string }>("meta.adset.create", { campaignId: t.campaignId, name: "Second", budget: { type: "DAILY", amount: 20 } }, "api");
  w.ok("meta.ad.create", { adSetId: s2.id, name: "a", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["x"], destination: { url: "https://northloop.example.com" } } }, "api");
  w.ok("meta.campaign.update", { campaignId: t.campaignId, changes: { advantageCampaignBudget: true } }, "api");
  const c = w.s.meta.campaigns[t.campaignId]!;
  assert.deepEqual(c.budget, { type: "DAILY", amount: 50 });
  assert.equal(w.s.meta.adSets[t.adSetId]!.budget, null);
  assert.equal(c.advantageState.budget, "ENABLED");
  assert.equal(w.bad("meta.adset.update", { adSetId: t.adSetId, changes: { budget: { type: "DAILY", amount: 10 } } }, "api").message, "(#100) Ad set budgets can't be used when Advantage+ campaign budget is on.");
  const bulk = w.ok<{ updated: { from: number; to: number }[]; learningReset: string[] }>("meta.entities.setBudget", { level: "campaign", ids: [t.campaignId], adjust: { type: "increase_percent", value: 50 } });
  assert.deepEqual(bulk.updated[0], { id: t.campaignId, from: 50, to: 75 });
  assert.equal(bulk.learningReset.length, 2, "CBO budget +50% resets learning for all ad sets");
  w.ok("meta.campaign.update", { campaignId: t.campaignId, changes: { advantageCampaignBudget: false } }, "api");
  assert.equal(w.s.meta.adSets[t.adSetId]!.budget!.amount, 37.5);
  assert.equal(w.s.meta.campaigns[t.campaignId]!.budget, null);
  assert.equal(w.bad("meta.entities.setBudget", { level: "campaign", ids: [t.campaignId], adjust: { type: "set", value: 10 } }).title, "Budget is set at the ad set level");
});

test("budget scheduling: daily only, no overlaps", () => {
  const w = world();
  const t = liveTraffic(w);
  const a = addHours(w.s.now, 24);
  const b = addHours(w.s.now, 48);
  const c = addHours(w.s.now, 36);
  w.ok("meta.budgetSchedule.set", { level: "adset", id: t.adSetId, schedules: [{ startTime: a, endTime: b, increaseType: "PERCENT", value: 50 }] }, "api");
  assert.equal(w.s.meta.adSets[t.adSetId]!.budgetSchedules.length, 1);
  assert.equal(w.bad("meta.budgetSchedule.set", { level: "adset", id: t.adSetId, schedules: [{ startTime: a, endTime: b, increaseType: "PERCENT", value: 50 }, { startTime: c, endTime: addHours(b, 24), increaseType: "AMOUNT", value: 10 }] }, "api").message, "(#100) Scheduled budget periods can't overlap.");
});

test("Advantage+ migration: levers on, learning restarts", () => {
  const w = world();
  withDataset(w);
  const img = w.image();
  const r = w.ok<{ campaignId: string; adSetId: string }>(
    "meta.campaign.createWithChildren",
    {
      accountId: w.accountId,
      campaign: { objective: "OUTCOME_SALES", name: "Manual sales", advantagePlusSetup: false, advantageCampaignBudget: false },
      adSet: { budget: { type: "DAILY", amount: 40 }, audience: { advantageAudience: false, ageMin: 25, ageMax: 44 } },
      ad: { name: "Ad", creative: { media: [{ kind: "image", id: img }], primaryTexts: ["Shop now"], destination: { url: "https://northloop.example.com" } } },
    },
    "api",
  );
  assert.equal(w.s.meta.campaigns[r.campaignId]!.advantageState.state, "DISABLED");
  // A legacy ad set from before the October 2026 change still has manual placements.
  w.s.meta.adSets[r.adSetId]!.placements = { ...w.s.meta.adSets[r.adSetId]!.placements, mode: "manual", platforms: ["facebook", "instagram"], positions: ["facebook:feed", "instagram:stream"] };
  const m = w.ok<{ campaignId: string; advantageState: { state: string } }>("meta.campaign.migrateToAdvantagePlus", { campaignId: r.campaignId, mode: "migrate" }, "api");
  assert.equal(m.advantageState.state, "ADVANTAGE_PLUS_SALES");
  const s = w.s.meta.adSets[r.adSetId]!;
  assert.equal(s.placements.mode, "advantage");
  assert.equal(s.audience.advantageAudience, true);
  assert.ok(s.learning.resetCount >= 1);
  assert.deepEqual(w.s.meta.campaigns[r.campaignId]!.budget, { type: "DAILY", amount: 40 });
  const { id: tr } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_TRAFFIC", name: "T" }, "api");
  assert.match(w.bad("meta.campaign.migrateToAdvantagePlus", { campaignId: tr, mode: "migrate" }, "api").message, /Sales, App promotion and Leads/);
});

test("review: rejection, reconstruction, request review, one appeal per version", () => {
  const w = world("greenquell-labs");
  const t = liveTraffic(w, { text: "Are you overweight? Hate your belly? Lose 20 lbs in 2 weeks guaranteed with our miracle pills!" });
  const ad = w.s.meta.ads[t.adId]!;
  assert.equal(ad.review.decision!.status, "REJECTED");
  assert.ok(ad.review.decision!.reasons.length > 0);
  assert.equal(w.bad("meta.ad.requestReview", { adId: t.adId }).code, "invalid_parameter", "can't appeal while still pending");
  const outcome = metaReviewOutcome(w.s, t.adId)!;
  assert.equal(outcome.decision, "rejected");
  assert.equal(outcome.reviewId, `rev_meta_${t.adId}_1`);
  revealDueMetaReviews(w.s, testCtx(w.s), addHours(w.s.now, 72));
  assert.equal(w.s.meta.ads[t.adId]!.review.status, "REJECTED");
  const rr = w.ok<{ review: { status: string; appeal: { status: string; completesAt: string } } }>("meta.ad.requestReview", { adId: t.adId });
  assert.equal(rr.review.status, "APPEAL_IN_REVIEW");
  assert.equal(rr.review.appeal.status, "in_review");
  revealDueMetaReviews(w.s, testCtx(w.s), addHours(w.s.now, 24 * 5));
  const after = w.s.meta.ads[t.adId]!.review;
  assert.ok(after.appeal!.status === "approved" || after.appeal!.status === "denied");
  if (after.status === "REJECTED") assert.ok(!w.run("meta.ad.requestReview", { adId: t.adId }).ok, "one review request per rejected version");
});

test("clean ads are approved and reconstruct to the same decision; determinism", () => {
  const a = world("northloop", 5);
  const ta = liveTraffic(a);
  const b = world("northloop", 5);
  const tb = liveTraffic(b);
  assert.equal(ta.adId, tb.adId);
  assert.deepEqual(a.s.meta.ads[ta.adId]!.review, b.s.meta.ads[tb.adId]!.review);
  assert.equal(metaReviewOutcome(a.s, ta.adId)!.decision, a.s.meta.ads[ta.adId]!.review.decision!.status === "REJECTED" ? "rejected" : a.s.meta.ads[ta.adId]!.review.decision!.status === "APPROVED" ? "approved" : "approved_limited");
});

test("account checks: no payment method blocks publish, disabled account blocks everything", () => {
  const w = world();
  const pm = w.s.meta.accounts[w.accountId]!.billing.paymentMethods[0]!.id;
  w.ok("meta.billing.removePaymentMethod", { accountId: w.accountId, paymentMethodId: pm });
  w.ok("meta.campaign.createWithChildren", { accountId: w.accountId, campaign: { objective: "OUTCOME_TRAFFIC" } });
  assert.equal(w.bad("meta.drafts.publish", { accountId: w.accountId }).code, "no_payment_method");
  w.s.accounts[w.accountId]!.status = "disabled";
  assert.equal(w.bad("meta.drafts.publish", { accountId: w.accountId }).code, "account_disabled");
});

test("queries: entity.get, activity, adPreview", () => {
  const w = world();
  const t = liveTraffic(w, { text: "x".repeat(200) });
  const g = w.q<{ level: string; children: string[]; deliveryStatus: { label: string } }>("meta.entity.get", { id: t.adSetId });
  assert.equal(g.level, "adset");
  assert.deepEqual(g.children, [t.adId]);
  w.ok("meta.entities.setStatus", { level: "ad", ids: [t.adId], status: "PAUSED" });
  const act = w.q<{ description: string }[]>("meta.activity", { accountId: w.accountId });
  assert.match(act[0]!.description, /Turned off 1 ad/);
  const p = w.q<{ primaryText: { truncated: boolean; seeMore: string }; callToAction: { label: string }; identity: { name: string } }>("meta.adPreview", { adId: t.adId, placement: "facebook:feed" });
  assert.equal(p.primaryText.truncated, true);
  assert.equal(p.primaryText.seeMore, "See more");
  assert.equal(p.callToAction.label, "Learn more");
  assert.equal(p.identity.name, w.s.meta.pages[w.pageId]!.name);
  const ig = w.q<{ primaryText: { seeMore: string }; warnings: string[] }>("meta.adPreview", { adId: t.adId, placement: "instagram:story" });
  assert.equal(ig.primaryText.seeMore, "more");
  assert.ok(ig.warnings.some((x) => /9:16/.test(x)));
});

test("Sales, Leads and App promotion ad sets can't choose placements manually; Awareness, Traffic and Engagement can; legacy ad sets keep theirs", () => {
  const w = world();
  withDataset(w);
  assert.deepEqual([...MANUAL_PLACEMENTS_REMOVED_OBJECTIVES].sort(), ["OUTCOME_APP_PROMOTION", "OUTCOME_LEADS", "OUTCOME_SALES"], "App promotion too (needs a registered app to reach this check)");
  for (const objective of ["OUTCOME_SALES", "OUTCOME_LEADS"]) {
    const { id } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective, name: objective, advantagePlusSetup: false, advantageCampaignBudget: false }, "api");
    const e = w.bad("meta.adset.create", { campaignId: id, name: "S", budget: { type: "DAILY", amount: 20 }, placements: { mode: "manual", positions: ["facebook:feed"] } }, "api");
    assert.equal(e.field, "placements.mode", objective);
    assert.match(e.message, /^\(#100\) You no longer choose placements manually/, "Graph-style error for API actors");
    assert.match(e.message, /placement exclusion for the (Sales|Leads) objective/);
  }
  for (const objective of ["OUTCOME_AWARENESS", "OUTCOME_TRAFFIC", "OUTCOME_ENGAGEMENT"]) {
    const { id } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective, name: objective }, "api");
    w.ok("meta.adset.create", { campaignId: id, name: "S", budget: { type: "DAILY", amount: 20 }, placements: { mode: "manual", positions: ["facebook:feed"] } }, "api");
  }
  // Grandfathered: an existing manual ad set can still be renamed, but not given new manual placements.
  const { id: sales } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective: "OUTCOME_SALES", name: "Legacy", advantagePlusSetup: false, advantageCampaignBudget: false }, "api");
  const { id: adSetId } = w.ok<{ id: string }>("meta.adset.create", { campaignId: sales, name: "Old", budget: { type: "DAILY", amount: 20 } }, "api");
  w.s.meta.adSets[adSetId]!.placements = { ...w.s.meta.adSets[adSetId]!.placements, mode: "manual", platforms: ["facebook"], positions: ["facebook:feed"] };
  w.ok("meta.adset.update", { adSetId, changes: { name: "Old (renamed)" } }, "api");
  assert.equal(w.bad("meta.adset.update", { adSetId, changes: { placements: { mode: "manual", positions: ["facebook:feed", "instagram:stream"] } } }, "api").field, "placements.mode");
  w.ok("meta.adset.update", { adSetId, changes: { placements: { mode: "advantage" } } }, "api");
});

test("account placement controls by objective: Sales exclusions keep Sales ad sets out of a placement, other objectives unaffected", () => {
  const w = world();
  withDataset(w);
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId, placementExclusionsByObjective: { OUTCOME_SALES: ["audience_network:classic", "facebook:right_hand_column"] } }, "api");
  assert.deepEqual(w.s.meta.accounts[w.accountId]!.placementExclusionsByObjective, { OUTCOME_SALES: ["audience_network:classic", "facebook:right_hand_column"] });
  const both = w.bad("meta.adAccount.updateSettings", { accountId: w.accountId, placementExclusionsByObjective: { OUTCOME_LEADS: ["facebook:feed", "instagram:stream"] } }, "api");
  assert.equal(both.field, "placementExclusionsByObjective.OUTCOME_LEADS");
  const brand = brandForAccount(w.s, w.accountId)!;
  const mixFor = (objective: string) => {
    const { id } = w.ok<{ id: string }>("meta.campaign.create", { accountId: w.accountId, objective, name: objective, advantagePlusSetup: false, advantageCampaignBudget: false }, "api");
    const { id: adSetId } = w.ok<{ id: string }>("meta.adset.create", { campaignId: id, name: "S", budget: { type: "DAILY", amount: 20 } }, "api");
    return placementMix(w.s, brand, w.s.meta.campaigns[id]!, w.s.meta.adSets[adSetId]!, { hasVideo: true, has916: true }).map((x) => x.position);
  };
  const sales = mixFor("OUTCOME_SALES");
  assert.ok(sales.length > 0);
  assert.ok(!sales.includes("audience_network:classic") && !sales.includes("facebook:right_hand_column"), "excluded for Sales");
  const traffic = mixFor("OUTCOME_TRAFFIC");
  assert.ok(traffic.includes("audience_network:classic") || traffic.includes("facebook:right_hand_column"), "Traffic campaigns keep them");
  // Clearing an objective's list removes it.
  w.ok("meta.adAccount.updateSettings", { accountId: w.accountId, placementExclusionsByObjective: { OUTCOME_SALES: [] } }, "api");
  assert.deepEqual(w.s.meta.accounts[w.accountId]!.placementExclusionsByObjective, {});
});

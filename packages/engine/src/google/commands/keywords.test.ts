import { test } from "node:test";
import assert from "node:assert/strict";
import { ASSET_GROUP, searchCampaign, world } from "./test-helpers.ts";
import { negativeBlocks, parseKeywordLines } from "./keywords.ts";

test("keyword notation: [exact], \"phrase\", broad; +BMM becomes broad; stored lowercase", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w, { adGroups: [{ name: "AG" }] });
  const r = w.ok<{ ids: string[] }>("google.keyword.add", { adGroupId: adGroupIds[0], text: "[Trail Shoes]\n\"Running Shoes\"\n+cheap +sneakers\n\n" });
  const kws = r.ids.map((id) => w.s.google.adGroupCriteria[id]!.target);
  assert.deepEqual(kws, [
    { kind: "KEYWORD", text: "trail shoes", matchType: "EXACT" },
    { kind: "KEYWORD", text: "running shoes", matchType: "PHRASE" },
    { kind: "KEYWORD", text: "cheap sneakers", matchType: "BROAD" },
  ]);
  assert.equal(parseKeywordLines("a\n\nb").length, 2);
});

test("keyword text rules and duplicates; partial failure adds the valid ones", () => {
  const w = world();
  const { adGroupIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  assert.equal(w.err("google.keyword.add", { adGroupId: ag, keywords: [{ text: "shoes!", matchType: "BROAD" }] }).platformCode, "CRITERION_ERROR.KEYWORD_HAS_INVALID_CHARS");
  assert.equal(w.err("google.keyword.add", { adGroupId: ag, keywords: [{ text: "a ".repeat(11).trim() }] }).platformCode, "CRITERION_ERROR.KEYWORD_HAS_TOO_MANY_WORDS");
  assert.equal(w.err("google.keyword.add", { adGroupId: ag, keywords: [{ text: "x".repeat(81) }] }).platformCode, "CRITERION_ERROR.KEYWORD_TEXT_TOO_LONG");
  const dup = w.err("google.keyword.add", { adGroupId: ag, keywords: [{ text: "Trail Running Shoes", matchType: "EXACT" }] });
  assert.equal(dup.message, "This keyword already exists in the ad group: [trail running shoes]");
  assert.equal(dup.field, "keywords.0.text");
  // Same text, different match type is fine.
  w.ok("google.keyword.add", { adGroupId: ag, keywords: [{ text: "trail running shoes", matchType: "PHRASE" }] });
  const pf = w.ok<{ ids: string[]; errors: Array<{ index: number; platformCode: string }> }>("google.keyword.add", { adGroupId: ag, partialFailure: true, keywords: [{ text: "hiking boots" }, { text: "bad@keyword" }, { text: "hiking boots" }, { text: "waterproof boots", cpcBid: 1.25 }] });
  assert.equal(pf.ids.length, 2);
  assert.deepEqual(pf.errors.map((e) => [e.index, e.platformCode]), [
    [1, "CRITERION_ERROR.KEYWORD_HAS_INVALID_CHARS"],
    [2, "AD_GROUP_CRITERION_ERROR.DUPLICATE_KEYWORD"],
  ]);
  assert.equal(w.s.google.adGroupCriteria[pf.ids[1]!]!.cpcBid, 1.25);
});

test("keywords not allowed in PMax/Demand Gen/App; content keywords on Display use broad", () => {
  const w = world();
  const dg = w.ok<{ adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 }, adGroups: [{ name: "AG" }] });
  assert.equal(w.err("google.keyword.add", { adGroupId: dg.adGroupIds[0], text: "shoes" }).message, "Demand Gen campaigns don't use keywords");
  const disp = w.ok<{ adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "D", budget: { amount: 20 }, bidding: { type: "MAXIMIZE_CLICKS" }, adGroups: [{ name: "AG" }] });
  assert.equal(w.err("google.keyword.add", { adGroupId: disp.adGroupIds[0], keywords: [{ text: "shoes", matchType: "EXACT" }] }).field, "keywords.0.matchType");
  const r = w.ok<{ ids: string[] }>("google.keyword.add", { adGroupId: disp.adGroupIds[0], text: "[running gear]" });
  assert.equal(w.s.google.adGroupCriteria[r.ids[0]!]!.target.kind === "KEYWORD" && (w.s.google.adGroupCriteria[r.ids[0]!]!.target as { matchType: string }).matchType, "BROAD");
});

test("keyword update: bid/URLs editable, text & match type immutable; status and remove", () => {
  const w = world();
  const { keywordIds } = searchCampaign(w);
  const id = keywordIds[0]!;
  w.ok("google.keyword.update", { criterionId: id, cpcBid: 2.5, finalUrls: ["https://northloop.example/trail"] });
  assert.equal(w.s.google.adGroupCriteria[id]!.cpcBid, 2.5);
  assert.equal(w.err("google.keyword.update", { criterionId: id, matchType: "BROAD" }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
  assert.equal(w.err("google.keyword.update", { criterionId: id, text: "other" }).field, "text");
  assert.equal(w.err("google.keyword.update", { criterionId: id, cpcBid: 0.001 }).platformCode, "BIDDING_ERROR.BID_TOO_SMALL");
  assert.match(w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid })[0]!.summary, /max\. CPC changed from None to \$2\.50/);
  w.ok("google.keyword.setStatus", { ids: [id], status: "PAUSED" });
  const rows = w.q<Array<{ id: string; statusLabel: string; formatted: string }>>("google.keywords.list", { customerId: w.cid });
  assert.equal(rows.find((r) => r.id === id)!.statusLabel, "Paused");
  assert.equal(rows.find((r) => r.id === id)!.formatted, "[trail running shoes]");
  w.ok("google.keyword.remove", { ids: [id] });
  assert.equal(w.q<unknown[]>("google.keywords.list", { customerId: w.cid }).length, 2);
  assert.equal(w.q<unknown[]>("google.keywords.list", { customerId: w.cid, statusFilter: "ALL" }).length, 3);
});

test("negative keyword semantics (no close variants)", () => {
  assert.equal(negativeBlocks({ text: "free", matchType: "BROAD" }, "free running shoes"), true);
  assert.equal(negativeBlocks({ text: "free shoes", matchType: "BROAD" }, "shoes for free"), true);
  assert.equal(negativeBlocks({ text: "free shoes", matchType: "PHRASE" }, "shoes for free"), false);
  assert.equal(negativeBlocks({ text: "running shoes", matchType: "PHRASE" }, "best running shoes"), true);
  assert.equal(negativeBlocks({ text: "running shoes", matchType: "EXACT" }, "best running shoes"), false);
  assert.equal(negativeBlocks({ text: "shoe", matchType: "BROAD" }, "running shoes"), false, "no plural close variant");
});

test("negatives at ad group, campaign, account and list level; conflict warnings", () => {
  const w = world();
  const { id, adGroupIds } = searchCampaign(w);
  const ag = adGroupIds[0]!;
  w.ok("google.negativeKeyword.add", { level: "AD_GROUP", ownerId: ag, keywords: [{ text: "free", matchType: "BROAD" }] });
  w.ok("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: id, text: "[cheap shoes]" });
  w.ok("google.negativeKeyword.add", { level: "ACCOUNT", ownerId: w.cid, text: "jobs" });
  assert.equal(w.err("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: id, text: "[cheap shoes]" }).platformCode, "LIST_OPERATION_ERROR.DUPLICATE_VALUES");
  const list = w.ok<{ id: string }>("google.negativeKeywordList.create", { customerId: w.cid, name: "Universal negatives", text: "careers\n\"used shoes\"", campaignIds: [id] });
  const r = w.ok<{ warnings: Array<{ level: string }> }>("google.keyword.add", { adGroupId: ag, text: "free trail shoes\nused shoes sale\njobs at northloop" });
  assert.deepEqual(r.warnings.map((x) => x.level).sort(), ["ACCOUNT", "AD_GROUP", "LIST"]);
  const negs = w.q<Array<{ level: string }>>("google.negativeKeywords.list", { customerId: w.cid, campaignId: id });
  assert.ok(["AD_GROUP", "CAMPAIGN", "LIST", "ACCOUNT"].every((l) => negs.some((n) => n.level === l)));
  assert.equal(w.err("google.negativeKeywordList.create", { customerId: w.cid, name: "universal NEGATIVES" }).platformCode, "SHARED_SET_ERROR.DUPLICATE_NAME");
  w.ok("google.negativeKeywordList.update", { listId: list.id, add: [{ text: "returns" }], remove: ["careers"] });
  const lists = w.q<Array<{ members: Array<{ formatted: string }>; campaigns: unknown[] }>>("google.sharedSets.list", { customerId: w.cid, type: "NEGATIVE_KEYWORDS" });
  assert.deepEqual(lists[0]!.members.map((m) => m.formatted).sort(), ['"used shoes"', "returns"]);
  assert.equal(lists[0]!.campaigns.length, 1);
  w.ok("google.negativeKeywordList.remove", { listId: list.id });
  assert.deepEqual(w.s.google.campaigns[id]!.sharedSetIds, []);
  const negIds = w.q<Array<{ id: string; level: string }>>("google.negativeKeywords.list", { customerId: w.cid }).filter((n) => n.level !== "LIST").map((n) => n.id);
  w.ok("google.negativeKeyword.remove", { ids: negIds });
  assert.equal(w.q<unknown[]>("google.negativeKeywords.list", { customerId: w.cid }).length, 0);
});

test("negative keyword list limit (20) and shared set type mismatch", () => {
  const w = world();
  for (let i = 0; i < 20; i++) w.ok("google.negativeKeywordList.create", { customerId: w.cid, name: `List ${i}` });
  assert.equal(w.err("google.negativeKeywordList.create", { customerId: w.cid, name: "List 21" }).message, "You can have up to 20 negative keyword lists");
  const dg = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 } });
  const listId = Object.values(w.s.google.sharedSets).find((s) => s.type === "NEGATIVE_KEYWORDS")!.id;
  assert.equal(w.err("google.campaign.setSharedSets", { campaignId: dg.id, add: [listId] }).platformCode, "CAMPAIGN_SHARED_SET_ERROR.SHARED_SET_ACCESS_DENIED");
});

test("PMax supports campaign negatives and brand exclusions; search term actions", () => {
  const w = world();
  const pm = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "PMax", budget: { amount: 80 }, assetGroups: [ASSET_GROUP] });
  w.ok("google.negativeKeyword.add", { level: "CAMPAIGN", ownerId: pm.id, text: "free" });
  const bl = w.ok<{ id: string }>("google.brandList.create", { customerId: w.cid, name: "Competitors", brands: [{ brandName: "Gaitlark" }, { brandName: "Trailcraft", entityId: null }] });
  assert.equal(w.err("google.brandList.update", { listId: bl.id, add: [{ brandName: "gaitlark" }] }).platformCode, "LIST_OPERATION_ERROR.DUPLICATE_VALUES");
  w.ok("google.campaign.setSharedSets", { campaignId: pm.id, add: [bl.id] });
  assert.deepEqual(w.s.google.campaigns[pm.id]!.performanceMax!.brandExclusionSetIds, [bl.id]);
  const s = searchCampaign(w, { name: "S" });
  const kw = w.ok<{ id: string }>("google.searchTerm.addAsKeyword", { adGroupId: s.adGroupIds[0], searchTerm: "waterproof trail shoes" });
  assert.equal(w.s.google.adGroupCriteria[kw.id]!.source, "SEARCH_TERMS_REPORT");
  w.ok("google.searchTerm.addAsNegative", { level: "CAMPAIGN", ownerId: s.id, searchTerm: "trail shoes repair", matchType: "PHRASE" });
  const pl = w.ok<{ id: string }>("google.placementExclusionList.create", { customerId: w.cid, name: "Bad sites", placements: ["spammy.example", "youtube.com/channel/UCabcdefghijklmnop"] });
  assert.equal(w.err("google.placementExclusionList.create", { customerId: w.cid, name: "X", placements: ["not a site"] }).platformCode, "CRITERION_ERROR.INVALID_PLACEMENT_URL");
  w.ok("google.campaign.setSharedSets", { campaignId: pm.id, add: [pl.id] });
});

test("ad group create/update rules: Manual CPC default bid, unique names, PMax has no ad groups, Demand Gen channels", () => {
  const w = world();
  const s = searchCampaign(w, { bidding: { type: "MANUAL_CPC" }, adGroups: [{ name: "AG", cpcBid: 1.5 }] });
  assert.equal(w.err("google.adGroup.create", { campaignId: s.id, name: "AG2" }).field, "cpcBid");
  assert.equal(w.err("google.adGroup.create", { campaignId: s.id, name: "ag", cpcBid: 1 }).platformCode, "AD_GROUP_ERROR.DUPLICATE_ADGROUP_NAME");
  assert.equal(w.err("google.adGroup.update", { adGroupId: s.adGroupIds[0], targetCpa: 20 }).platformCode, "BIDDING_ERROR.CANNOT_SET_AD_GROUP_TARGET_WITHOUT_SMART_BIDDING");
  w.ok("google.adGroup.update", { adGroupId: s.adGroupIds[0], cpcBid: 2, name: "Renamed AG" });
  assert.equal(w.s.google.adGroups[s.adGroupIds[0]!]!.cpcBid, 2);
  const pm = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "PERFORMANCE_MAX", objective: "SALES", name: "PMax", budget: { amount: 80 }, assetGroups: [ASSET_GROUP] });
  assert.equal(w.err("google.adGroup.create", { campaignId: pm.id, name: "x" }).message, "Performance Max campaigns use asset groups instead of ad groups");
  const dg = w.ok<{ id: string }>("google.campaign.create", { customerId: w.cid, type: "DEMAND_GEN", name: "DG", budget: { amount: 50 } });
  const none = { youtubeInStream: false, youtubeInFeed: false, youtubeShorts: false, discover: false, gmail: false, display: false, maps: false };
  assert.equal(w.err("google.adGroup.create", { campaignId: dg.id, name: "AG", demandGen: { channelControls: { strategy: "SELECTED_CHANNELS", selected: none } } }).platformCode, "AD_GROUP_ERROR.DEMAND_GEN_AD_GROUP_REQUIRES_CHANNEL");
  const ag = w.ok<{ id: string }>("google.adGroup.create", { campaignId: dg.id, name: "AG", demandGen: { channelControls: { strategy: "SELECTED_CHANNELS", selected: { ...none, youtubeShorts: true } }, locations: [2840] } });
  assert.equal(w.s.google.adGroups[ag.id]!.demandGen!.channelControls.selected.youtubeShorts, true);
  // Smart Bidding campaign: adding an ad group is a composition change.
  const sb = searchCampaign(w, { name: "SB", bidding: { type: "MAXIMIZE_CONVERSIONS" } });
  w.s.google.campaigns[sb.id]!.serving.bidStrategy.status = "ENABLED";
  w.ok("google.adGroup.create", { campaignId: sb.id, name: "Another" });
  assert.equal(w.s.google.campaigns[sb.id]!.serving.bidStrategy.status, "LEARNING_COMPOSITION_CHANGE");
});

test("ad group audiences (Observation/Targeting), demographics and content", () => {
  const w = world();
  const s = searchCampaign(w);
  const ag = s.adGroupIds[0]!;
  w.ok("google.adGroup.setAudiences", { adGroupId: ag, segments: [{ segmentType: "IN_MARKET", segmentId: "inmarket:80402", bidModifier: 1.2 }, { segmentType: "AFFINITY", segmentId: "affinity:80101" }], mode: "OBSERVATION" });
  assert.equal(w.s.google.adGroups[ag]!.audienceTargetingMode, "OBSERVATION");
  assert.equal(w.err("google.adGroup.setAudiences", { adGroupId: ag, segments: [{ segmentType: "AFFINITY", segmentId: "inmarket:80402" }] }).platformCode, "MUTATE_ERROR.RESOURCE_NOT_FOUND");
  assert.equal(w.err("google.adGroup.setAudiences", { adGroupId: ag, segments: [{ segmentType: "AFFINITY", segmentId: "affinity:80101" }], excluded: [{ segmentType: "AFFINITY", segmentId: "affinity:80101" }] }).platformCode, "CRITERION_ERROR.CANNOT_TARGET_AND_EXCLUDE");
  w.ok("google.adGroup.setDemographics", { adGroupId: ag, excluded: { ageRanges: ["AGE_RANGE_18_24"], genders: [], parentalStatuses: [], incomeRanges: [] }, bidModifiers: [{ kind: "GENDER", value: "FEMALE", bidModifier: 1.1 }] });
  assert.equal(Object.values(w.s.google.adGroupCriteria).filter((k) => k.adGroupId === ag && k.target.kind === "AGE_RANGE" && k.negative).length, 1);
  assert.equal(w.err("google.adGroup.setContent", { adGroupId: ag, placements: ["example.com"] }).platformCode, "CRITERION_ERROR.CANNOT_ADD_CRITERIA_TYPE");
  const d = w.ok<{ adGroupIds: string[] }>("google.campaign.create", { customerId: w.cid, type: "DISPLAY", name: "D", budget: { amount: 20 }, bidding: { type: "MANUAL_CPC" }, adGroups: [{ name: "AG", cpcBid: 0.5 }] });
  w.ok("google.adGroup.setContent", { adGroupId: d.adGroupIds[0], placements: ["runnersworld.example", "youtube.com/watch?v=dQw4w9WgXcQ"], topics: [{ topicId: 66, path: ["Sports", "Running"] }], placementBids: { "runnersworld.example": 1.1 } });
  const p = Object.values(w.s.google.adGroupCriteria).filter((k) => k.adGroupId === d.adGroupIds[0]);
  assert.equal(p.length, 3);
  assert.equal(p.find((k) => k.target.kind === "PLACEMENT")!.cpcBid, 1.1);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCampaign, world } from "./test-helpers.ts";

test("conversion actions: defaults, goal creation, unverified until the tag, windows validated", () => {
  const w = world();
  const r = w.ok<{ id: string; tagSnippetLabel: string; trackingStatus: string; goal: string; warnings: string[] }>("google.conversionAction.create", { customerId: w.cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  assert.equal(r.trackingStatus, "UNVERIFIED");
  assert.equal(r.goal, "Purchases (Website)");
  assert.ok(r.tagSnippetLabel.startsWith("AW-"));
  assert.ok(r.warnings.length);
  const a = w.s.google.conversionActions[r.id]!;
  assert.equal(a.countingType, "MANY_PER_CLICK");
  assert.equal(a.clickThroughLookbackWindowDays, 30);
  assert.equal(a.viewThroughLookbackWindowDays, 1);
  assert.equal(a.attributionModel, "DATA_DRIVEN");
  assert.deepEqual(w.s.google.customers[w.cid]!.conversionGoals, [{ category: "PURCHASE", origin: "WEBSITE", biddable: true }]);
  const lead = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Lead form", category: "SUBMIT_LEAD_FORM", source: "WEBPAGE" });
  assert.equal(w.s.google.conversionActions[lead.id]!.countingType, "ONE_PER_CLICK");
  assert.equal(w.err("google.conversionAction.create", { customerId: w.cid, name: "purchase", category: "PURCHASE", source: "WEBPAGE" }).platformCode, "CONVERSION_ACTION_ERROR.DUPLICATE_NAME");
  assert.equal(w.err("google.conversionAction.create", { customerId: w.cid, name: "X", category: "PURCHASE", source: "WEBPAGE", clickThroughLookbackWindowDays: 120 }).message, "Conversion window must be between 1 and 90 days");
  assert.equal(w.err("google.conversionAction.create", { customerId: w.cid, name: "X", category: "PURCHASE", source: "WEBPAGE", phoneCallDurationSeconds: 60 }).field, "phoneCallDurationSeconds");
  assert.equal(w.err("google.conversionAction.create", { customerId: w.cid, name: "X", category: "PURCHASE", source: "WEBPAGE", enhancedConversions: true }).platformCode, "USER_LIST_ERROR.ADVERTISER_TOS_NOT_ACCEPTED");
  const calls = w.ok<{ id: string; tagSnippetLabel: string | null }>("google.conversionAction.create", { customerId: w.cid, name: "Calls", category: "PHONE_CALL_LEAD", source: "AD_CALL" });
  assert.equal(calls.tagSnippetLabel, null);
  assert.equal(w.s.google.conversionActions[calls.id]!.phoneCallDurationSeconds, 60);
});

test("primary/secondary changes put Smart Bidding campaigns into learning", () => {
  const w = world();
  const a = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const s = searchCampaign(w, { bidding: { type: "MAXIMIZE_CONVERSIONS" } });
  const m = searchCampaign(w, { name: "Manual", bidding: { type: "MAXIMIZE_CLICKS" } });
  w.s.google.campaigns[s.id]!.serving.bidStrategy.status = "ENABLED";
  w.s.google.campaigns[m.id]!.serving.bidStrategy.status = "ENABLED";
  w.ok("google.conversionAction.update", { conversionActionId: a.id, primaryForGoal: false });
  assert.equal(w.s.google.campaigns[s.id]!.serving.bidStrategy.status, "LEARNING_CONVERSION_TYPE_CHANGE");
  assert.equal(w.s.google.campaigns[m.id]!.serving.bidStrategy.status, "ENABLED", "Maximize clicks doesn't optimize for conversions");
  assert.match(w.q<Array<{ summary: string }>>("google.changeHistory", { customerId: w.cid })[0]!.summary, /changed from Primary to Secondary/);
  assert.equal(w.err("google.conversionAction.update", { conversionActionId: a.id, source: "UPLOAD_CLICKS" }).platformCode, "FIELD_ERROR.IMMUTABLE_FIELD");
  w.s.google.campaigns[s.id]!.serving.bidStrategy.status = "ENABLED";
  w.ok("google.conversionAction.update", { conversionActionId: a.id, primaryForGoal: true });
  w.s.google.campaigns[s.id]!.serving.bidStrategy.status = "ENABLED";
  w.ok("google.conversionAction.update", { conversionActionId: a.id, clickThroughLookbackWindowDays: 60 });
  assert.equal(w.s.google.campaigns[s.id]!.serving.bidStrategy.status, "LEARNING_CONVERSION_SETTING_CHANGE");
  w.ok("google.conversionAction.remove", { conversionActionId: a.id });
  assert.equal(w.s.google.conversionActions[a.id]!.trackingStatus, "REMOVED");
});

test("account-default goals, custom goals and goals summary", () => {
  const w = world();
  const a = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const b = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Add to cart", category: "ADD_TO_CART", source: "WEBPAGE", primaryForGoal: false });
  assert.match(w.err("google.conversionGoal.setAccountDefault", { customerId: w.cid, goals: [{ category: "SIGNUP", origin: "WEBSITE", biddable: true }] }).message, /Add a conversion action/);
  w.ok("google.conversionGoal.setAccountDefault", { customerId: w.cid, goals: [{ category: "ADD_TO_CART", origin: "WEBSITE", biddable: true }] });
  const g = w.ok<{ id: string }>("google.customGoal.create", { customerId: w.cid, name: "Revenue", conversionActionIds: [a.id, b.id] });
  const s = searchCampaign(w, { bidding: { type: "MAXIMIZE_CONVERSION_VALUE" }, conversionGoals: { useAccountDefault: false, customGoalId: g.id } });
  assert.equal(w.err("google.customGoal.remove", { customGoalId: g.id }).platformCode, "OPERATION_ACCESS_DENIED_ERROR.OPERATION_NOT_PERMITTED_FOR_CONTEXT");
  assert.equal(w.err("google.campaign.update", { campaignId: s.id, conversionGoals: { useAccountDefault: false, goals: [] } }).platformCode, "CAMPAIGN_CONVERSION_GOAL_ERROR.NO_BIDDABLE_GOAL");
  const sum = w.q<{ goals: Array<{ label: string; accountDefault: boolean; primaryActions: number }>; customGoals: unknown[] }>("google.goals.summary", { customerId: w.cid });
  assert.deepEqual(sum.goals.map((x) => [x.label, x.accountDefault]).sort(), [["Add to carts (Website)", true], ["Purchases (Website)", true]]);
  assert.equal(sum.customGoals.length, 1);
  const rows = w.q<Array<{ optimization: string; trackingStatusLabel: string }>>("google.conversionActions.list", { customerId: w.cid });
  assert.deepEqual(rows.map((r) => r.optimization).sort(), ["Primary action", "Secondary action"]);
  assert.equal(rows[0]!.trackingStatusLabel, "Unverified");
});

test("offline conversion uploads: import actions only, per-row errors, delivery inbox", () => {
  const w = world();
  const web = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const imp = w.ok<{ id: string }>("google.conversionAction.create", { customerId: w.cid, name: "Qualified lead", category: "QUALIFIED_LEAD", source: "UPLOAD_CLICKS", value: { mode: "SAME_VALUE", defaultValue: 120 } });
  assert.match(w.err("google.conversions.upload", { customerId: w.cid, conversionActionId: web.id, rows: [{ date: "2026-11-29", conversions: 1 }] }).message, /Import from clicks/);
  const r = w.ok<{ accepted: number; rejected: number; errors: Array<{ platformCode: string }> }>("google.conversions.upload", {
    customerId: w.cid,
    conversionActionId: imp.id,
    rows: [
      { date: "2026-11-29", conversions: 2 },
      { date: "2026-12-05", conversions: 1 },
      { date: "2026-01-01", conversions: 1 },
      { date: "2026-11-28", conversions: 1, gclid: "bad" },
    ],
  });
  assert.equal(r.accepted, 1);
  assert.deepEqual(r.errors.map((e) => e.platformCode), ["DATE_ERROR.LATER_THAN_MAXIMUM_DATE", "CONVERSION_UPLOAD_ERROR.EXPIRED_EVENT", "CONVERSION_UPLOAD_ERROR.UNPARSEABLE_GCLID"]);
  const inbox = w.s.google.runtime.customers[w.cid]!.offlineConversionUploads as Array<{ rows: Array<{ value: number }> }>;
  assert.equal(inbox[0]!.rows[0]!.value, 240);
});

test("audiences, your data segments, Customer Match and custom segments", () => {
  const w = world();
  const lists = w.q<Array<{ name: string; sizeLabels: { search: string } }>>("google.userLists.list", { customerId: w.cid });
  assert.equal(lists.length, 0, "system lists appear after the account is first used");
  w.ok("google.customer.setup", { customerId: w.cid });
  assert.deepEqual(w.q<Array<{ name: string }>>("google.userLists.list", { customerId: w.cid }).map((l) => l.name).sort(), ["All converters", "All visitors (Google Ads)"]);
  assert.equal(w.err("google.userList.create", { customerId: w.cid, name: "Customers", type: "CRM_BASED" }).platformCode, "USER_LIST_ERROR.ADVERTISER_TOS_NOT_ACCEPTED");
  w.ok("google.customer.acceptCustomerDataTerms", { customerId: w.cid });
  const crm = w.ok<{ id: string }>("google.userList.create", { customerId: w.cid, name: "Customers", type: "CRM_BASED" });
  assert.equal(w.s.google.userLists[crm.id]!.membershipLifeSpanDays, 540);
  assert.equal(w.err("google.userList.create", { customerId: w.cid, name: "customers", type: "CRM_BASED" }).platformCode, "USER_LIST_ERROR.NAME_ALREADY_USED");
  assert.equal(w.err("google.userList.create", { customerId: w.cid, name: "Long", type: "RULE_BASED", rule: { kind: "URL_CONTAINS", value: "/cart" }, membershipLifeSpanDays: 600 }).platformCode, "USER_LIST_ERROR.INVALID_MEMBERSHIP_LIFE_SPAN");
  const cart = w.ok<{ id: string; warnings: string[] }>("google.userList.create", { customerId: w.cid, name: "Cart abandoners", type: "RULE_BASED", rule: { kind: "URL_CONTAINS", value: "/cart" } });
  assert.ok(cart.warnings[0]!.includes("Google tag"));
  const up = w.ok<{ recordsUploaded: number }>("google.userList.upload", { userListId: crm.id, records: 5000 });
  assert.equal(up.recordsUploaded, 5000);
  const rate = w.s.google.userLists[crm.id]!.crm!.matchRate;
  assert.ok(rate >= 0.29 && rate <= 0.62);
  assert.match(w.err("google.userList.upload", { userListId: cart.id, records: 10 }).message, /Customer Match lists/);
  const look = w.ok<{ id: string }>("google.userList.create", { customerId: w.cid, name: "Lookalike customers", type: "LOOKALIKE", lookalike: { seedUserListIds: [crm.id], expansion: "NARROW" } });
  assert.match(w.err("google.userList.remove", { userListId: crm.id }).message, /in use/);
  w.ok("google.userList.remove", { userListId: look.id });
  const cs = w.ok<{ id: string }>("google.customSegment.create", { customerId: w.cid, name: "Trail runners", type: "SEARCH", members: [{ kind: "KEYWORD", value: "best trail running shoes" }] });
  assert.equal(w.err("google.customSegment.create", { customerId: w.cid, name: "X", type: "SEARCH", members: [{ kind: "URL", value: "runnersworld.example" }] }).field, "members.0.kind");
  const aud = w.ok<{ id: string }>("google.audience.create", { customerId: w.cid, name: "Runners", customSegmentIds: [cs.id], userListIds: [crm.id], demographics: { ageRanges: ["AGE_RANGE_25_34"], genders: [], parentalStatuses: [], incomeRanges: [] } });
  assert.equal(w.err("google.audience.create", { customerId: w.cid, name: "runners", userListIds: [crm.id] }).field, "name");
  assert.equal(w.err("google.audience.create", { customerId: w.cid, name: "Empty" }).platformCode, "FIELD_ERROR.REQUIRED_NONEMPTY_LIST");
  w.ok("google.audience.update", { audienceId: aud.id, googleSegmentIds: ["inmarket:80402"] });
  const browse = w.q<Array<{ id: string; name: string }>>("google.audienceSegments.browse", { query: "shoes" });
  assert.ok(browse.some((b) => b.id === "inmarket:80402" && b.name === "Athletic Shoes"));
});

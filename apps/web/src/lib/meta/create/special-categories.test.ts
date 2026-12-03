// OWNER: meta ui-create. Special ad category audience locks in the UI agree with the engine's publish
// validation (custom and lookalike audience exclusions blocked for housing, employment and financial).
// Run: node --test apps/web/src/lib/meta/create/special-categories.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, type SimState } from "@paperbid/engine";
import { withDraft } from "./engine.ts";
import { audienceExclusionsAllowed, lookalikesAllowed, restrictsTargeting, specialCategoryAudienceIssues } from "./special-categories.ts";
import { treeIds, validateEntities, validateEntitiesLocal } from "./validate.ts";

test("special ad categories UI: housing, employment and financial lock audience exclusions and lookalikes; politics doesn't", () => {
  for (const c of ["HOUSING", "EMPLOYMENT", "FINANCIAL_PRODUCTS_SERVICES"] as const) {
    assert.equal(restrictsTargeting([c]), true, c);
    assert.equal(audienceExclusionsAllowed([c]), false, c);
    assert.equal(lookalikesAllowed([c]), false, c);
  }
  assert.equal(restrictsTargeting(["ISSUES_ELECTIONS_POLITICS"]), false);
  assert.equal(audienceExclusionsAllowed(["ISSUES_ELECTIONS_POLITICS"]), true);
  assert.equal(audienceExclusionsAllowed([]), true);
});

test("special ad categories UI: excluding a custom audience in a housing ad set is flagged locally and by the engine", () => {
  let s: SimState = createWorkspace({ seed: 42 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    s = r.state;
    return r;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  assert.ok(b.ok, b.error?.message);
  const acct = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.data!.id });
  assert.ok(acct.ok, acct.error?.message);
  const accountId = acct.data!.id as string;
  const list = run("meta.audience.createCustom", { accountId, name: "Customers", source: "CUSTOMER_LIST", rule: { customerList: { rows: 5000, identifiers: ["email"] } }, acceptTerms: true });
  assert.ok(list.ok, list.error?.message);
  const audienceId = (list.data as { id: string }).id;
  s = advance(s, 3);

  const r = run("meta.campaign.createWithChildren", {
    accountId,
    asDraft: true,
    campaign: { name: "Rentals", objective: "OUTCOME_LEADS", buyingType: "AUCTION", specialAdCategories: ["HOUSING"], specialAdCategoryCountries: ["US"], advantagePlusSetup: false, advantageCampaignBudget: false, status: "ACTIVE" },
    adSet: { name: "Rentals Ad Set", budget: { type: "DAILY", amount: 20 } },
    ad: { name: "Rentals Ad" },
  });
  assert.ok(r.ok, r.error?.message);
  const { campaignId, adSetId } = r.data as { campaignId: string; adSetId: string };
  const set0 = withDraft(s.meta.adSets[adSetId]!);
  const excluded = { ...set0.audience, excludedCustomAudienceIds: [audienceId] };
  // The UI's local check (used before the edit is sent) flags the same field with the same copy the engine uses.
  const issues = specialCategoryAudienceIssues(["HOUSING"], excluded, () => false);
  assert.deepEqual(issues.map((i) => i.field), ["audience.excludedCustomAudienceIds"]);
  assert.deepEqual(specialCategoryAudienceIssues([], excluded, () => false), []);
  const u = run("meta.adset.update", { adSetId, changes: { audience: excluded }, asDraft: true });
  assert.equal(u.ok, false);
  assert.match(u.error?.field ?? "", /excludedCustomAudienceIds$/);
  assert.equal(u.error!.message.replace(/^\(#\d+\)\s*/, ""), issues[0]!.message);

  // Without the exclusion the draft is fine both locally and in the engine's validation.
  const ids = treeIds(s, campaignId);
  const local = validateEntitiesLocal(s, ids).items.flatMap((i) => i.errors);
  assert.ok(!local.some((e) => e.field === "audience.excludedCustomAudienceIds"), JSON.stringify(local));
  const eng = validateEntities(s, accountId, ids);
  assert.ok(!eng.items.flatMap((i) => i.errors).some((e) => (e.field ?? "").endsWith("excludedCustomAudienceIds")));
});

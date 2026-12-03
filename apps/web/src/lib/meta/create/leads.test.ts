// OWNER: meta ui-create. Leads downloads built on the engine's lead retrieval query.
// Run: node --test apps/web/src/lib/meta/create/leads.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, type SimState } from "@paperbid/engine";
import { leadRangeBounds, leadsCenterCsvRows, leadsCsvRows, retrieveLeads } from "./leads.ts";

function setup() {
  let s: SimState = createWorkspace({ seed: 5 });
  const run = (type: string, payload: unknown) => {
    const r = apply<Record<string, unknown>>(s, { type, payload, actor: "user" });
    assert.ok(r.ok, `${type}: ${r.error?.message}`);
    s = r.state;
    return r.data!;
  };
  const b = run("brand.addFictional", { templateId: "northloop" });
  const a = run("account.create", { platform: "meta", name: "Northloop US", brandId: b.id });
  s = advance(s, 1);
  const accountId = a.id as string;
  const pageId = s.meta.accounts[accountId]!.defaultPageId!;
  const f = run("meta.leadForm.create", { pageId, accountId });
  run("meta.leadForm.update", { formId: f.id, changes: { name: "Webinar", questions: [{ kind: "prefill", prefillType: "FULL_NAME" }, { kind: "prefill", prefillType: "EMAIL" }, { kind: "custom", customType: "SHORT_ANSWER", label: "What's your goal?" }] } });
  s = structuredClone(s);
  const q = s.meta.leadForms[f.id as string]!.questions;
  const day = (n: number) => new Date(Date.parse(s.now) - n * 86_400_000).toISOString();
  const lead = (id: string, ageDays: number, name: string, goal: string, organic = false) => {
    s.meta.leads[id] = { id, formId: f.id as string, pageId, campaignId: null, adSetId: null, adId: null, createdAt: day(ageDays), platform: "ig", isOrganic: organic, answers: { [q[0]!.id]: name, [q[1]!.id]: `${name.split(" ")[0]!.toLowerCase()}@example.com`, [q[2]!.id]: goal }, stage: "new", quality: 0.5, notes: [] };
  };
  lead("2210000000000001", 1, "Jo Rivera", "=HYPERLINK(1)");
  lead("2210000000000002", 20, "Sam Lee", "Side income", true);
  lead("2210000000000003", 120, "Old Lead", "Too old");
  return { s, formId: f.id as string };
}

test("leads download by date range uses meta.form.leads, newest first, inside the 90-day window", () => {
  const { s, formId } = setup();
  assert.deepEqual(retrieveLeads(s, [formId]).map((l) => l.id), ["2210000000000001", "2210000000000002"], "120-day-old lead can't be downloaded");
  assert.deepEqual(retrieveLeads(s, [formId], { preset: "last_7d" }).map((l) => l.id), ["2210000000000001"]);
  const lastDownloadAt = new Date(Date.parse(s.now) - 5 * 86_400_000).toISOString();
  assert.deepEqual(retrieveLeads(s, [formId], { preset: "new", lastDownloadAt }).map((l) => l.id), ["2210000000000001"], "Download new leads: only since the last download");
  const b = leadRangeBounds({ preset: "custom", since: "2026-01-01", until: "2026-12-31" }, s.now);
  assert.ok(b.since! > "2026-01-01T00:00:00.000Z");
});

test("forms library CSV has Marketing API columns, one column per question, and lead_status", () => {
  const { s, formId } = setup();
  const rows = leadsCsvRows(s, retrieveLeads(s, [formId]));
  assert.deepEqual(rows[0], ["id", "created_time", "ad_id", "ad_name", "adset_id", "adset_name", "campaign_id", "campaign_name", "form_id", "form_name", "is_organic", "platform", "full_name", "email", "what_s_your_goal", "lead_status"]);
  assert.equal(rows[1]![12], "Jo Rivera");
  assert.equal(rows[1]![9], "Webinar");
  assert.equal(rows[2]![10], "true");
  assert.equal(rows[1]!.at(-1), "new");
});

test("Leads Center CSV is limited to date, name, email, phone, stage, source and owner", () => {
  const { s, formId } = setup();
  const rows = leadsCenterCsvRows(retrieveLeads(s, [formId]), (st) => (st === "new" ? "New" : st));
  assert.deepEqual(rows[0], ["Date", "Name", "Email", "Phone number", "Stage", "Source", "Owner"]);
  assert.deepEqual(rows[2]!.slice(1, 6), ["Sam Lee", "sam@example.com", "", "New", "Organic · Instagram"]);
});

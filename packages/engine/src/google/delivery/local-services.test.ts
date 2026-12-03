// OWNER: google-features. Local Services (pay per lead): charged per valid lead within budget, leads inbox, a too-low
// Target CPA starves delivery, and more budget buys more leads at a higher average cost per lead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, query } from "../../core/engine.ts";
import type { SimState } from "../../core/types.ts";
import { campaignRt } from "./util.ts";

function lsaWorld(opts: { budget?: number; targetCpa?: number | null; seed?: number } = {}) {
  let s = createWorkspace({ seed: opts.seed ?? 5 });
  const run = (type: string, payload: unknown) => {
    const r = apply(s, { type, payload });
    if (!r.ok) throw new Error(`${type}: ${JSON.stringify(r.error)}`);
    s = r.state;
    return r.data as Record<string, unknown>;
  };
  run("settings.update", { chaosLevel: 0 });
  run("brand.addFictional", { templateId: "brazoswick-plumbing" });
  const cid = run("account.create", { platform: "google", name: "Bayou", brandId: "brazoswick-plumbing" }).id as string;
  run("google.linkedAccount.link", { customerId: cid, kind: "BUSINESS_PROFILE", id: "bp-12345" });
  const created = run("google.campaign.create", {
    customerId: cid,
    type: "LOCAL_SERVICES",
    objective: "LEADS",
    name: "Plumbing leads",
    budget: { amount: opts.budget ?? 150 },
    bidding: { type: "MAXIMIZE_CONVERSIONS", targetCpa: opts.targetCpa ?? null },
  });
  return { s, cid, id: created.id as string, warnings: created.warnings as string[] };
}

const hist = (s: SimState, id: string, n: number) => campaignRt(s, id).hist.slice(-n);
const tot = (h: ReturnType<typeof hist>, i: number) => h.reduce((a, d) => a + (d[i] as number), 0);

test("Local Services: charged per valid lead, within budget, with a leads inbox and reporting", () => {
  const w = lsaWorld();
  assert.ok(w.warnings.some((x) => /disputes are no longer supported/.test(x)));
  const c = w.s.google.campaigns[w.id]!;
  assert.equal(c.localServices!.category, "Plumbing");
  assert.equal(c.conversionGoals.useAccountDefault, false);
  const s = advance(w.s, 24 * 21);
  const h = hist(s, w.id, 14);
  const spend = tot(h, 1);
  const conv = tot(h, 4);
  assert.ok(conv >= 14, `leads in 14 days: ${conv}`);
  const cpl = spend / conv;
  assert.ok(cpl > 30 && cpl < 110, `average cost per lead $${cpl.toFixed(2)}`);
  assert.ok(spend <= 150 * 14 * 1.2, `spend $${spend.toFixed(0)} stays near the budget`);
  for (const d of h) assert.ok(d[1] <= 300.01, `daily spend ${d[1]} never above 2x budget`);
  const leads = query<Array<{ charged: boolean; cost: number; type: string; status: string; id: string }>>(s, "google.localServices.leads", { customerId: w.cid, limit: 300 });
  assert.ok(leads.length > 0);
  assert.ok(leads.some((l) => !l.charged && l.cost === 0), "some invalid leads are reported but not charged");
  assert.ok(leads.every((l) => l.type !== "BOOKING"), "booking leads are off by default");
  assert.ok(leads.filter((l) => l.charged).every((l) => l.cost > 0));
  const lead = leads[0]!;
  const u = apply(s, { type: "google.localServices.lead.update", payload: { leadId: lead.id, status: "BOOKED" } });
  assert.ok(u.ok, JSON.stringify(u.error));
  const d = apply(s, { type: "google.localServices.lead.dispute", payload: { leadId: lead.id, reason: "spam" } });
  assert.equal(d.ok, false);
  assert.match(d.error!.message, /no longer supported/);
  const rows = s.stats.filter((r) => r.platform === "google" && r.campaignId === w.id && !r.segment);
  assert.ok(rows.reduce((a, r) => a + (r.metrics.conversions ?? 0), 0) > 0);
  const rowSpend = rows.reduce((a, r) => a + (r.metrics.spend ?? 0), 0);
  const histSpend = campaignRt(s, w.id).hist.reduce((a, x) => a + x[1], 0);
  assert.ok(rowSpend >= histSpend - 0.05, `rows ($${rowSpend.toFixed(2)}) cover every charged day ($${histSpend.toFixed(2)})`);
});

test("Local Services: a target CPA far below the lead price starves delivery", () => {
  const free = lsaWorld({ seed: 6 });
  const starved = lsaWorld({ seed: 6, targetCpa: 12 });
  const a = advance(free.s, 24 * 14);
  const b = advance(starved.s, 24 * 14);
  const ca = tot(hist(a, free.id, 10), 4);
  const cb = tot(hist(b, starved.id, 10), 4);
  assert.ok(cb < ca * 0.25, `leads with a $12 target ${cb} vs ${ca} with Maximize leads`);
});

test("Local Services: doubling the budget buys more leads at a higher cost per lead (diminishing returns)", () => {
  for (const seed of [7, 8]) {
    const loW = lsaWorld({ seed, budget: 100 });
    const hiW = lsaWorld({ seed, budget: 200 });
    const hl = hist(advance(loW.s, 24 * 21), loW.id, 14);
    const hh = hist(advance(hiW.s, 24 * 21), hiW.id, 14);
    const cplLo = tot(hl, 1) / Math.max(1, tot(hl, 4));
    const cplHi = tot(hh, 1) / Math.max(1, tot(hh, 4));
    assert.ok(tot(hh, 4) > tot(hl, 4), `more leads with more budget (${tot(hh, 4)} vs ${tot(hl, 4)})`);
    assert.ok(cplHi > cplLo, `cost per lead rises: $${cplHi.toFixed(2)} vs $${cplLo.toFixed(2)} (seed ${seed})`);
  }
});

test("Local Services: eligibility (local service brand, Business Profile, no ad groups) and settings edits", () => {
  let s = createWorkspace({ seed: 9 });
  for (const [type, payload] of [
    ["settings.update", { chaosLevel: 0 }],
    ["brand.addFictional", { templateId: "northloop" }],
    ["account.create", { platform: "google", name: "N", brandId: "northloop" }],
  ] as const) s = apply(s, { type, payload }).state;
  const cid = Object.keys(s.accounts)[0]!;
  const r = apply(s, { type: "google.campaign.create", payload: { customerId: cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "LSA", budget: { amount: 50 } } });
  assert.equal(r.ok, false);
  assert.match(r.error!.message, /local service businesses/);

  const w = lsaWorld();
  const noBp = structuredClone(w.s);
  noBp.google.customers[w.cid]!.links.businessProfileId = null;
  const e = apply(noBp, { type: "google.campaign.create", payload: { customerId: w.cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "LSA 2", budget: { amount: 50 } } });
  assert.match(e.error!.message, /Business Profile/);
  const ag = apply(w.s, { type: "google.campaign.create", payload: { customerId: w.cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "LSA 3", budget: { amount: 50 }, adGroups: [{ name: "x" }] } });
  assert.equal(ag.error!.field, "adGroups");
  const weekly = apply(w.s, { type: "google.campaign.create", payload: { customerId: w.cid, type: "LOCAL_SERVICES", objective: "LEADS", name: "Weekly", localServices: { weeklyBudget: 700, jobTypes: ["Drain cleaning"], bookingLeads: true } } });
  assert.ok(weekly.ok, JSON.stringify(weekly.error));
  const wc = weekly.state.google.campaigns[(weekly.data as { id: string }).id]!;
  assert.equal(weekly.state.google.budgets[wc.budgetId]!.amount, 100, "weekly budget / 7");
  assert.deepEqual(wc.localServices!.jobTypes, ["Drain cleaning"]);
  assert.equal(apply(w.s, { type: "google.localServices.update", payload: { campaignId: w.id, jobTypes: ["Roof repair"] } }).error!.field, "jobTypes.0");
  const up = apply(w.s, { type: "google.localServices.update", payload: { campaignId: w.id, messageLeads: false, bookingLeads: true } });
  assert.ok(up.ok, JSON.stringify(up.error));
  assert.equal(up.state.google.campaigns[w.id]!.localServices!.bookingLeads, true);
  const manual = apply(w.s, { type: "google.campaign.setBidding", payload: { campaignId: w.id, bidding: { type: "MANUAL_CPC" } } });
  assert.equal(manual.ok, false, "manual bidding (max cost per lead) is discontinued");
});

test("Local Services leads report as conversions right away (no click-to-conversion lag)", () => {
  const w = lsaWorld({ seed: 8 });
  const s = advance(w.s, 24 * 6);
  const dayMs = Date.parse(s.now.slice(0, 10));
  const iso = (d: number) => new Date(dayMs - d * 86_400_000).toISOString().slice(0, 10);
  // The last three full days (a single day can have no leads at ~2 a day).
  const conv = (st: SimState) =>
    query<{ rows: Array<{ columns: Record<string, number | null> }> }>(st, "google.report", { customerId: w.cid, level: "campaign", dateRange: { from: iso(3), to: iso(1) }, columns: ["conversions"] }).rows[0]?.columns.conversions ?? 0;
  const now = conv(s);
  assert.ok(now > 0, "recent leads are already reported");
  // A week later the same day has exactly the same number: nothing was still "arriving".
  assert.equal(conv(advance(s, 24 * 7)), now);
});

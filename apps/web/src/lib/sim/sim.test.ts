// Run: node --test apps/web/src/lib/sim/sim.test.ts
// Browser persistence format, the non-blocking fast-forward and the storage budget, measured on
// several long-running workspaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, apply, createWorkspace, packState, type SimState } from "@paperbid/engine";
import { decodeStored, encodeState, metaFromStored, type WorkspaceMeta } from "./persist.ts";
import { runAdvance } from "./run-advance.ts";
import { assessStorage, isQuotaError, pruneSuggestions, STORAGE_LIMITS } from "./storage-budget.ts";

const json = (s: SimState) => JSON.parse(JSON.stringify(s)) as SimState;

/** A busy workspace: one Meta and one Google account, `n` campaigns each, every one delivering. */
function busy(seed: number, n: number): SimState {
  let s = createWorkspace({ seed, id: `ws_busy_${seed}`, name: `Busy ${seed}` });
  const ok = <T = { id: string }>(type: string, payload: unknown): T => {
    const r = apply<T>(s, { type, payload, actor: "system" });
    assert.equal(r.ok, true, `${type}: ${r.error?.message}`);
    s = r.state;
    return r.data as T;
  };
  ok("brand.addFictional", { templateId: "northloop" });
  const meta = ok("account.create", { platform: "meta", name: "M", brandId: "northloop", startingFunds: 200_000 }).id;
  const ms = s.meta.accounts[meta]!;
  const ds = ok("meta.dataset.create", { businessId: ms.businessId, name: "ds", websiteUrl: "https://northloopwear.com", accountIds: [meta] }).id;
  ok("meta.dataset.setupConnection", { datasetId: ds, method: "pixel" });
  ok("meta.dataset.setTrackedEvents", {
    datasetId: ds,
    events: ["PageView", "ViewContent", "AddToCart", "Purchase"].map((e) => ({ eventName: e, browser: true, server: false, deduplication: false, sendsValue: e === "Purchase", matchKeys: ["em"] })),
  });
  const img = ok<{ hash: string }>("meta.media.uploadImage", { accountId: meta, name: "hero", src: "/brands/northloop/logo.svg", width: 1080, height: 1080, bytes: 60000 }).hash;
  const creative = { media: [{ kind: "image", id: img }], primaryTexts: ["Weatherproof shells made from recycled fabric."], headlines: ["Shop rain shells"], destination: { url: "https://northloopwear.com" } };
  for (let c = 0; c < n; c++) {
    const r = ok<{ adSetId: string }>("meta.campaign.createWithChildren", {
      accountId: meta,
      campaign: { objective: "OUTCOME_SALES", name: `Sales ${c}`, advantagePlusSetup: true, budget: { type: "DAILY", amount: 50 } },
      adSet: { name: "AS", conversionEvent: { datasetId: ds, eventName: "Purchase" } },
      ad: { name: "A1", creative },
    });
    for (let a = 0; a < 3; a++) ok("meta.ad.create", { adSetId: r.adSetId, name: `A${a}`, creative });
  }
  const g = ok("account.create", { platform: "google", name: "G", brandId: "northloop", startingFunds: 200_000 }).id;
  ok("google.tag.install", { customerId: g, method: "MANUAL" });
  s.google.customers[g]!.advertiserVerification = { status: "VERIFIED", dueAt: null, verifiedName: "Northloop" };
  ok("google.conversionAction.create", { customerId: g, name: "Purchase", category: "PURCHASE", source: "WEBPAGE" });
  const brand = s.brands.northloop as unknown as { google: { keywords: Array<{ text: string }> } };
  const kws = brand.google.keywords.slice(0, 40).map((k) => k.text);
  for (let c = 0; c < n; c++)
    ok("google.campaign.create", {
      customerId: g,
      type: "SEARCH",
      objective: "SALES",
      name: `S${c}`,
      budget: { amount: 50 },
      bidding: { type: "MAXIMIZE_CONVERSIONS" },
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false },
      adGroups: [0, 1].map((i) => ({
        name: `AG${i}`,
        keywordText: kws.slice(i * 20, i * 20 + 20).join("\n"),
        ads: [{ type: "RESPONSIVE_SEARCH_AD", finalUrls: ["https://northloopwear.com"], headlines: ["Northloop Outerwear", "Shop Rain Shells", "Free Returns Always", "Recycled Puffer Jackets"], descriptions: ["Weatherproof outerwear made from recycled fabrics.", "Free returns on every order."] }],
      })),
    });
  return s;
}

test("stored values: packed string round-trips; legacy plain and packed objects still load", () => {
  const s = json(advance(busy(11, 1), 24 * 5));
  const { value, meta } = encodeState(s, 123);
  assert.equal(typeof value, "string");
  assert.deepEqual(decodeStored(value), s);
  assert.deepEqual(decodeStored(s), s, "a plain SimState saved by older versions loads");
  assert.deepEqual(decodeStored(JSON.parse(JSON.stringify(packState(s)))), s, "a packed object loads");
  assert.equal(decodeStored(undefined), undefined);
  assert.deepEqual({ id: meta.id, name: meta.name, now: meta.now, savedAt: meta.savedAt }, { id: s.id, name: s.name, now: s.now, savedAt: 123 });
  assert.equal(meta.bytes, value.length * 2);
  assert.equal(metaFromStored(s)!.id, s.id, "metas can be rebuilt for legacy values");
});

test("runAdvance matches advance(), reports daily progress, and stops part-way", async () => {
  const s = busy(12, 1);
  const progress: number[] = [];
  let yields = 0;
  const r = await runAdvance(s, 24 * 3 + 5, { onProgress: (p) => progress.push(p.hoursDone), yieldFn: async () => void yields++ });
  assert.deepEqual(json(r.state), json(advance(s, 24 * 3 + 5)), "same world as a single advance");
  assert.deepEqual(progress, [24, 48, 72, 77]);
  assert.equal(yields, 3, "yields between days, not after the last");
  assert.equal(r.stopped, false);
  assert.notEqual(r.state, s, "input never mutated");

  const ctl = new AbortController();
  const stopped = await runAdvance(s, 24 * 10, { signal: ctl.signal, yieldFn: async () => ctl.abort() });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.hoursDone, 24);
  assert.deepEqual(json(stopped.state), json(advance(s, 24)), "stopping keeps the days already simulated");

  const zero = await runAdvance(s, 0, { yieldFn: async () => undefined });
  assert.equal(zero.state.now, s.now);
});

test("browser storage across several long-running workspaces stays well inside the budget", () => {
  // Three long workspaces of different sizes, as a learner would accumulate them.
  const long = [advance(busy(21, 4), 24 * 90), advance(busy(22, 2), 24 * 120), advance(busy(23, 3), 24 * 60)];
  const metas: WorkspaceMeta[] = long.map((s) => encodeState(s, 0).meta);
  for (const m of metas) {
    assert.ok(m.bytes < 8 * 1024 * 1024, `${m.name}: ${Math.round(m.bytes / 1024)} KB stored`);
    assert.ok(m.bytes < STORAGE_LIMITS.workspaceWarnBytes);
  }
  const plain = long.reduce((a, s) => a + JSON.stringify(s).length * 2, 0);
  const total = metas.reduce((a, m) => a + m.bytes, 0);
  assert.ok(total < plain * 0.6, `packing saves at least 40% (${Math.round(total / 1024)} KB vs ${Math.round(plain / 1024)} KB)`);

  // Typical quotas (Safari prompts around 1 GB; Chrome/Firefox allow far more): fine.
  if (process.env.PAPERBID_STORAGE_REPORT) console.log(metas.map((m) => `${m.name}: ${Math.round(m.bytes / 1024)} KB`).join(", "));
  const fine = assessStorage({ workspaces: metas, usage: total, quota: 1024 * 1024 * 1024 });
  assert.equal(fine.level, "ok");
  assert.deepEqual(fine.messages, []);
  assert.deepEqual(pruneSuggestions(fine, metas[0]!.id), []);

  // A whole class's worth (10 copies of the largest): still under the total warning line.
  const big = metas.reduce((a, m) => (m.bytes > a.bytes ? m : a));
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...big, id: `ws_${i}`, name: `W${i}` }));
  assert.equal(assessStorage({ workspaces: ten }).level, "ok", `${Math.round(ten.reduce((a, w) => a + w.bytes, 0) / 1024 / 1024)} MB`);

  // A small quota (private window / low-disk device): warns, then goes critical, and suggests the
  // largest workspaces other than the current one.
  const warn = assessStorage({ workspaces: metas, usage: total, quota: total * 1.6 });
  assert.equal(warn.level, "warn");
  const crit = assessStorage({ workspaces: metas, usage: total, quota: total * 1.1 });
  assert.equal(crit.level, "critical");
  assert.match(crit.messages[0]!, /of the storage this browser allows/);
  const current = crit.workspaces[0]!.id;
  const prune = pruneSuggestions(crit, current);
  assert.ok(prune.length > 0 && !prune.some((w) => w.id === current), "never suggests the current workspace");
  assert.ok(prune.every((w, i) => i === 0 || prune[i - 1]!.bytes >= w.bytes), "largest first");

  // A failed save is always critical.
  assert.equal(assessStorage({ workspaces: metas, saveFailed: true }).level, "critical");
  assert.equal(isQuotaError({ name: "QuotaExceededError" }), true);
  assert.equal(isQuotaError(new Error("x")), false);
});

test("oversized single workspace gets a warning naming it", () => {
  const a = assessStorage({ workspaces: [{ id: "a", name: "Huge", now: "2026-12-01T00:00:00Z", bytes: STORAGE_LIMITS.workspaceWarnBytes + 1, savedAt: 0 }] });
  assert.equal(a.level, "warn");
  assert.match(a.messages.join(" "), /"Huge" is unusually large/);
});

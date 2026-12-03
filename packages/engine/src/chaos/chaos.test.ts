import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, hash } from "../core/rng.ts";
import { createWorkspace, apply, advance, query } from "../core/engine.ts";
import type { Ctx, SimState } from "../core/types.ts";
import {
  INCIDENT_KINDS,
  INCIDENT_TEMPLATES,
  activeIncidents,
  incidentPhase,
  FIRST_RUN_GRACE,
  injectFailure,
  isBillingHold,
  reportingExtraDelayHours,
  reviewDelayMultiplier,
  transientErrorRate,
  uiGlitchFor,
  visibleUpdates,
  type Incident,
} from "./index.ts";

const ctxN = (s: SimState, n: number): Ctx => ({
  now: s.now,
  rng: createRng(hash(s.seed, `cmd:${n}`)),
  actor: "user",
  nextId: () => n,
  notify() {},
  ref() {},
});

function failureRate(s: SimState, type: string, n = 20000): number {
  let fails = 0;
  for (let i = 0; i < n; i++) if (injectFailure(s, { type }, ctxN(s, i))) fails++;
  return fails / n;
}

test("injectFailure: rates by chaos level, only for meta.* / google.* commands", () => {
  const s = createWorkspace({ seed: 9 });
  // Past the first-run grace period (FIRST_RUN_GRACE successful commands per platform).
  for (let i = 0; i < FIRST_RUN_GRACE; i++) s.log.push({ seq: i + 1, at: s.now, actor: "user", type: "meta.campaign.update", payload: {}, ok: true });
  const expect = { 0: [0, 0], 1: [0.003, 0.008], 2: [0.024, 0.037], 3: [0.09, 0.11] } as const;
  for (const level of [0, 1, 2, 3] as const) {
    s.settings.chaosLevel = level;
    const r = failureRate(s, "meta.campaign.create");
    assert.ok(r >= expect[level][0] && r <= expect[level][1], `level ${level}: ${r}`);
  }
  s.settings.chaosLevel = 3;
  assert.equal(failureRate(s, "account.create", 3000), 0);
  assert.equal(failureRate(s, "policy.account.requestReview", 3000), 0);
  assert.equal(failureRate(s, "chaos.incident.start", 3000), 0);
});

test("injectFailure: platform-shaped, transient, deterministic messages", () => {
  const s = createWorkspace({ seed: 9 });
  s.settings.chaosLevel = 3;
  const metaMsgs = new Set<string>();
  const googleMsgs = new Set<string>();
  for (let i = 0; i < 4000; i++) {
    const m = injectFailure(s, { type: "meta.ad.update" }, ctxN(s, i));
    if (m) {
      assert.equal(m.transient, true);
      assert.equal(m.code, "transient");
      assert.ok(m.platformCode !== undefined && m.title);
      assert.match(m.message, /^\(#\d+\) |^Something went wrong/);
      metaMsgs.add(m.message);
    }
    const g = injectFailure(s, { type: "google.campaign.update" }, ctxN(s, i));
    if (g) {
      assert.match(g.message, /^[A-Z_]+: |^An error occurred/);
      googleMsgs.add(g.message);
    }
  }
  assert.ok(metaMsgs.has("(#2) Service temporarily unavailable"));
  assert.ok(metaMsgs.has("(#1) An unknown error occurred"));
  assert.ok([...googleMsgs].some((m) => m.startsWith("TRANSIENT_ERROR: Your request couldn't be completed, try again")));
  assert.ok([...googleMsgs].some((m) => m.startsWith("CONCURRENT_MODIFICATION")));
  assert.deepEqual(injectFailure(s, { type: "meta.ad.update" }, ctxN(s, 5)), injectFailure(s, { type: "meta.ad.update" }, ctxN(s, 5)));
  // Forked stream: the handler's rng sequence is not shifted by the injector.
  const c1 = ctxN(s, 77);
  injectFailure(s, { type: "meta.ad.update" }, c1);
  assert.equal(c1.rng.next(), ctxN(s, 77).rng.next());
});

test("api_errors incidents raise the error rate; review_backlog / reporting_delay / billing_hold expose knobs", () => {
  const s0 = createWorkspace({ seed: 3 });
  s0.settings.chaosLevel = 1;
  const base = transientErrorRate(s0, "meta");
  let r = apply<Incident>(s0, { type: "chaos.incident.start", payload: { kind: "api_errors", platform: "meta", durationHours: 2, params: { errorRateMultiplier: 10 } }, actor: "scenario" });
  assert.ok(r.ok, JSON.stringify(r.error));
  let s = r.state;
  assert.equal(transientErrorRate(s, "meta"), base * 10);
  assert.equal(transientErrorRate(s, "google"), base);
  const measured = failureRate(s, "meta.ad.create", 20000);
  assert.ok(measured > 0.035 && measured < 0.065, `${measured}`);
  r = apply(s, { type: "chaos.incident.start", payload: { kind: "review_backlog", platform: "all", durationHours: 12, params: { reviewDelayMultiplier: 4 } } });
  s = r.state;
  assert.equal(reviewDelayMultiplier(s, "google"), 4);
  assert.equal(reviewDelayMultiplier(s, "meta"), 4);
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "reporting_delay", platform: "google", durationHours: 6, params: { extraDelayHours: 9 } } }).state;
  assert.equal(reportingExtraDelayHours(s, "google"), 9);
  assert.equal(reportingExtraDelayHours(s, "meta"), 0);
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "billing_hold", platform: "meta", durationHours: 6 } }).state;
  assert.ok(isBillingHold(s, "meta"));
  s.settings.chaosLevel = 0;
  assert.equal(transientErrorRate(s, "meta"), 0, "level 0 never injects, even during incidents");
  s.settings.chaosLevel = 1;
  // Incidents end on schedule.
  const later = advance(s, 3);
  assert.equal(transientErrorRate(later, "meta"), base);
  assert.equal(activeIncidents(later, "meta").some((i) => i.kind === "api_errors"), false);
  const status = query<{ overall: string; components: Array<{ name: string; status: string }> }>(s, "chaos.status", { platform: "meta" });
  assert.equal(status.overall, "partial_outage");
  assert.equal(status.components.find((c) => c.name === "Marketing API")!.status, "partial_outage");
});

test("manual incidents: scheduled start, status-page updates, resolve command", () => {
  const s = createWorkspace({ seed: 5 });
  s.settings.chaosLevel = 0; // no auto incidents in the way
  const r = apply<Incident>(s, { type: "chaos.incident.start", payload: { kind: "reporting_delay", platform: "google", durationHours: 10, startsInHours: 2 } });
  const inc = r.data!;
  assert.equal(incidentPhase(inc, s.now), "scheduled");
  assert.equal(activeIncidents(r.state, "google").length, 0);
  let s2 = advance(r.state, 2);
  assert.equal(activeIncidents(s2, "google").length, 1);
  assert.equal(incidentPhase(inc, s2.now), "investigating");
  assert.match(visibleUpdates(inc, s2.now)[0]!.text, /We're investigating reports of an issue with Reporting/);
  const phases = inc.updates!.map((u) => u.phase);
  assert.equal(phases[0], "investigating");
  assert.equal(phases.at(-1), "resolved");
  assert.equal(inc.updates!.at(-1)!.at, inc.endsAt);
  const res = apply<Incident>(s2, { type: "chaos.incident.resolve", payload: { id: inc.id } });
  assert.ok(res.ok);
  s2 = res.state;
  assert.equal(activeIncidents(s2, "google").length, 0);
  assert.equal(apply(s2, { type: "chaos.incident.resolve", payload: { id: inc.id } }).ok, false);
  const listed = query<Array<{ id: string; phase: string }>>(s2, "chaos.incidents", { platform: "google", scope: "recent" });
  assert.equal(listed.find((i) => i.id === inc.id)!.phase, "resolved");
});

test("tick schedules realistic incidents deterministically, scaled by chaos level", () => {
  const run = (level: 0 | 1 | 3, days: number) => {
    const s = createWorkspace({ seed: 21 });
    s.settings.chaosLevel = level;
    return advance(s, 24 * days);
  };
  const a = run(1, 30);
  assert.deepEqual(a.chaos.incidents, run(1, 30).chaos.incidents, "deterministic");
  assert.equal(run(0, 30).chaos.incidents.length, 0);
  const created1 = a.counters["chaos_incident"] ?? 0;
  const created3 = run(3, 30).counters["chaos_incident"] ?? 0;
  assert.ok(created1 >= 8 && created1 <= 70, `level 1 created ${created1} in 30 days`);
  assert.ok(created3 > created1 * 2, `level 3 ${created3} vs level 1 ${created1}`);
  const many = run(3, 60);
  const kinds = new Set(many.chaos.incidents.map((i) => i.kind));
  for (const i of many.chaos.incidents) {
    const tpl = INCIDENT_TEMPLATES[i.kind];
    const hours = (new Date(i.endsAt).getTime() - new Date(i.startsAt).getTime()) / 3_600_000;
    assert.ok(hours >= tpl.durationHours[0] && hours <= Math.ceil(tpl.durationHours[1] * 1.5), `${i.kind} ${hours}h`);
    assert.equal(i.source, "auto");
    assert.ok(i.title && i.message && i.component && i.updates!.length >= 2);
    assert.ok(i.platform === "meta" || i.platform === "google");
  }
  assert.ok(kinds.size >= 7, `kinds seen: ${[...kinds].join(",")}`);
  // Resolved incidents are pruned after a week, so state stays small.
  assert.ok(many.chaos.incidents.every((i) => new Date(many.now).getTime() - new Date(i.endsAt).getTime() <= 8 * 24 * 3_600_000));
  assert.ok(JSON.stringify(many.chaos).length < 100_000);
});

test("uiGlitchFor: deterministic per surface/key, follows incidents, off at level 0", () => {
  let s = createWorkspace({ seed: 8 });
  assert.equal(uiGlitchFor(s, "table", "meta:campaigns"), null, "no incidents, level 1: no background glitches");
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_blank_table", platform: "meta", durationHours: 2, params: { surfaceShare: 1 } } }).state;
  const g = uiGlitchFor(s, "table", "meta:campaigns")!;
  assert.equal(g.kind, "ui_blank_table");
  assert.equal(g.platform, "meta");
  assert.ok(g.blankUntilReload);
  assert.ok(g.incidentId && g.onceKey.includes("meta:campaigns"));
  assert.deepEqual(uiGlitchFor(s, "table", "meta:campaigns"), g);
  assert.equal(uiGlitchFor(s, "table", "google:campaigns"), null, "other platform unaffected");
  assert.equal(uiGlitchFor(s, "save", "meta:ad:1"), null, "surface not covered by this incident");
  assert.ok(uiGlitchFor(s, "table:adsets", "meta:adsets"), "surface prefixes work");

  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_columns_reset", platform: "google", durationHours: 1, params: { surfaceShare: 1 } } }).state;
  assert.equal(uiGlitchFor(s, "columns", "google:campaigns")!.resetToPreset, "Default");
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_spinner_hang", platform: "meta", durationHours: 1, params: { surfaceShare: 1 } } }).state;
  const outcomes = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const h = uiGlitchFor(s, "publish", `meta:ad:${i}:publish`)!;
    assert.equal(h.kind, "ui_spinner_hang");
    assert.ok(h.hangMs! >= 8000 && h.hangMs! <= 45000);
    outcomes.add(h.outcome!);
  }
  assert.deepEqual([...outcomes].sort(), ["asks_retry", "succeeds"]);
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_stale_data", platform: "google", durationHours: 3, params: { surfaceShare: 1, extraDelayHours: 4 } } }).state;
  const st = uiGlitchFor(s, "chart", "google:overview")!;
  assert.equal(st.staleHours, 4);
  assert.equal(st.asOf, new Date(new Date(s.now).getTime() - 4 * 3_600_000).toISOString());
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_toast_error", platform: "google", durationHours: 3, params: { surfaceShare: 1 } } }).state;
  assert.equal(uiGlitchFor(s, "action", "google:pause")!.toast!.title, "An error occurred");
  // Partial share: roughly that fraction of keys glitch.
  s = createWorkspace({ seed: 8 });
  s = apply(s, { type: "chaos.incident.start", payload: { kind: "ui_blank_table", platform: "google", durationHours: 3, params: { surfaceShare: 0.3 } } }).state;
  let hit = 0;
  for (let i = 0; i < 1000; i++) if (uiGlitchFor(s, "table", `google:t${i}`)?.kind === "ui_blank_table") hit++;
  assert.ok(hit > 230 && hit < 370, `${hit}`);
  assert.deepEqual(query(s, "chaos.uiGlitch", { surface: "table", key: "google:t1" }), uiGlitchFor(s, "table", "google:t1"));
  s.settings.chaosLevel = 0;
  assert.equal(uiGlitchFor(s, "table", "meta:campaigns"), null);
});

test("background UI glitches at chaos level 3 change with the clock", () => {
  const s = createWorkspace({ seed: 2 });
  s.settings.chaosLevel = 3;
  let hits = 0;
  for (let i = 0; i < 2000; i++) if (uiGlitchFor(s, "save", `meta:k${i}`)) hits++;
  assert.ok(hits > 40 && hits < 130, `${hits}`);
  const later = advance(s, 1);
  later.chaos.incidents = [];
  const a = Array.from({ length: 2000 }, (_, i) => !!uiGlitchFor(s, "save", `meta:k${i}`));
  const b = Array.from({ length: 2000 }, (_, i) => !!uiGlitchFor(later, "save", `meta:k${i}`));
  assert.notDeepEqual(a, b);
});

test("every incident kind has text for both platforms", () => {
  for (const k of INCIDENT_KINDS) {
    for (const p of ["meta", "google"] as const) {
      const t = INCIDENT_TEMPLATES[k].text[p];
      assert.ok(t.title && t.message && t.component && t.issue, `${k}/${p}`);
    }
  }
});

test("advance stays fast with chaos on", () => {
  const s = createWorkspace({ seed: 4 });
  s.settings.chaosLevel = 3;
  const t0 = performance.now();
  advance(s, 24 * 90);
  assert.ok(performance.now() - t0 < 4000);
});

test("injectFailure: first-run setup is exempt at the default level, not at rough-day levels", () => {
  const s = createWorkspace({ seed: 3 });
  assert.equal(s.settings.chaosLevel, 1);
  // Brand new workspace: nothing on the platform yet, so no random errors at level 1.
  assert.equal(failureRate(s, "google.campaign.create", 4000), 0);
  for (let i = 0; i < FIRST_RUN_GRACE; i++) s.log.push({ seq: i + 1, at: s.now, actor: "user", type: "google.campaign.update", payload: {}, ok: true });
  assert.ok(failureRate(s, "google.campaign.create", 20000) > 0);
  // Onboarding-critical setup stays exempt at level 1 even after the grace period...
  for (const type of ["google.tag.install", "google.conversionAction.create", "meta.dataset.create", "meta.dataset.setupConnection", "google.billing.setup"])
    assert.equal(failureRate(s, type, 4000), 0, type);
  // ...but not at level 2+ (the learner asked for a rough day).
  s.settings.chaosLevel = 2;
  assert.ok(failureRate(s, "google.tag.install", 4000) > 0);
  const e = (() => {
    for (let i = 0; i < 4000; i++) {
      const r = injectFailure(s, { type: "google.tag.install" }, ctxN(s, i));
      if (r) return r;
    }
    return null;
  })();
  assert.ok(e && e.transient === true && typeof e.retryAfterSeconds === "number");
});

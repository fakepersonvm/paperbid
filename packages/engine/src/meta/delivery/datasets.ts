// OWNER: meta delivery team. Events Manager simulation: dataset event stats (browser / server /
// deduplicated), organic site traffic, event match quality, diagnostics and test events.
//
// Sources (verified 2026-11): deduplication by event_name + event_id between Pixel and Conversions API
// events (https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events);
// event match quality 0-10 (https://www.facebook.com/business/help/765081237991954); see spec/events.ts.

import type { Ctx, SimState } from "../../core/types.ts";
import type { ISODate, ISODateTime } from "../../core/time.ts";
import { accountDate, accountHour } from "../../core/clock.ts";
import type { FullBrand } from "../../market/types.ts";
import type { MetaDataset, MetaDatasetEventDay } from "../types.ts";
import { DATASET_STORAGE, MATCH_KEYS, emqMeetsRecommendation, type MetaDatasetDiagnosticCode, type MetaMatchKey } from "../spec/events.ts";
import { addDays, clamp, r2 } from "./util.ts";
import { brandForAccount } from "./cache.ts";
import { deliveryHourWeights } from "./attribution.ts";

function connectionActive(ds: MetaDataset, methods: string[]): boolean {
  return ds.connections.some((c) => c.status === "active" && methods.includes(c.method));
}

/** How the dataset receives an event: which sources send it and whether they're deduplicated. */
export function eventSources(ds: MetaDataset, eventName: string): { browser: boolean; server: boolean; dedup: boolean } {
  const browserOk = connectionActive(ds, ["pixel", "partner_integration"]);
  const serverOk = connectionActive(ds, ["conversions_api", "conversions_api_gateway", "partner_integration"]);
  const te = ds.trackedEvents.find((t) => t.eventName === eventName);
  if (!te) {
    if (!ds.trackedEvents.length && connectionActive(ds, ["partner_integration"])) return { browser: true, server: true, dedup: true };
    return { browser: eventName === "PageView" && browserOk, server: false, dedup: false };
  }
  return { browser: te.browser && browserOk, server: te.server && serverOk, dedup: te.deduplication };
}

function dayRow(ds: MetaDataset, date: ISODate, eventName: string): MetaDatasetEventDay {
  let row: MetaDatasetEventDay | undefined;
  for (let i = ds.eventStats.length - 1; i >= 0; i--) {
    const r = ds.eventStats[i]!;
    if (r.date < date) break;
    if (r.date === date && r.eventName === eventName) {
      row = r;
      break;
    }
  }
  if (!row) {
    row = { date, eventName, browser: 0, server: 0, deduplicated: 0, fromAds: 0, value: 0 };
    ds.eventStats.push(row);
    const cutoff = addDays(date, -DATASET_STORAGE.eventDaysKept);
    if (ds.eventStats.length > 0 && ds.eventStats[0]!.date < cutoff) ds.eventStats = ds.eventStats.filter((r) => r.date >= cutoff);
  }
  return row;
}

/** Record `n` real-world occurrences of an event (from ads or organic) as the dataset receives them. */
export function recordEvents(ds: MetaDataset, date: ISODate, at: ISODateTime, eventName: string, n: number, opts: { fromAds: number; value: number }) {
  if (n <= 0) return;
  const src = eventSources(ds, eventName);
  if (!src.browser && !src.server) return;
  const row = dayRow(ds, date, eventName);
  const b = src.browser ? Math.round(n * 0.82) : 0; // ad blockers / browser privacy features
  const s = src.server ? Math.round(n * 0.96) : 0;
  row.browser += b;
  row.server += s;
  if (src.browser && src.server && src.dedup) row.deduplicated += Math.round(Math.min(b, s) * 0.97);
  row.fromAds += opts.fromAds;
  row.value = r2(row.value + opts.value);
  ds.lastReceivedAt = at;
}

/** Event match quality for an event (0..10) from the customer information parameters sent. */
export function computeEmq(ds: MetaDataset, eventName: string): number {
  const te = ds.trackedEvents.find((t) => t.eventName === eventName);
  const src = eventSources(ds, eventName);
  if (!src.browser && !src.server) return 0;
  const keys = new Set<MetaMatchKey>(te?.matchKeys ?? []);
  if (src.browser) {
    keys.add("client_user_agent");
    keys.add("fbp");
    keys.add("client_ip_address");
    if (ds.settings.automaticAdvancedMatching) for (const k of ds.settings.automaticAdvancedMatchingKeys) keys.add(k);
  }
  if (src.server) keys.add("client_ip_address");
  let score = 0.8;
  for (const k of keys) score += MATCH_KEYS.find((m) => m.id === k)?.weight ?? 0;
  if (src.server) score += 0.6;
  return Math.round(clamp(score, 0, 9.8) * 10) / 10;
}

function organicDailyPageViews(brand: FullBrand): number {
  const local = brand.businessModel === "local_service" || brand.businessModel === "local_venue";
  const base = local ? 260 : brand.businessModel === "saas" ? 900 : brand.businessModel === "app" ? 400 : 2400;
  return base;
}

/** Hourly: organic site traffic for every dataset with an active connection, and test events. */
export function datasetsHourly(draft: SimState, ctx: Ctx, from: ISODateTime) {
  for (const ds of Object.values(draft.meta.datasets)) {
    if (!ds.connections.some((c) => c.status === "active")) continue;
    const acct = ds.accountIds[0];
    const brand = acct ? brandForAccount(draft, acct) : null;
    if (!brand) continue;
    // Event days and the site's traffic curve follow the (first) connected ad account's time zone.
    const date = accountDate(draft, acct, from);
    const hour = accountHour(draft, acct, from);
    const w = deliveryHourWeights(brand)[hour] ?? 1 / 24;
    const rng = ctx.rng.fork(`ds:${ds.id}`);
    const pv = rng.poisson(organicDailyPageViews(brand) * w);
    recordEvents(ds, date, ctx.now, "PageView", pv, { fromAds: 0, value: 0 });
    for (const step of brand.funnel.steps) {
      if (step.event === "LandingPageView" || step.event === "MobileAppInstall") continue;
      const lp = brand.funnel.steps.find((s) => s.event === "LandingPageView")?.rate ?? 0.8;
      const n = rng.poisson(pv * (step.rate / lp) * 0.55);
      const value = step.event === "Purchase" || step.event === "Subscribe" ? n * brand.economics.aov : 0;
      recordEvents(ds, date, ctx.now, step.event, n, { fromAds: 0, value });
    }
    // Test events stay in the tool for 24 hours or until cleared (Help Center 2040882565969969).
    if (ds.testEvents.received.length) {
      const cutoff = Date.parse(ctx.now) - DATASET_STORAGE.testEventsHours * 3_600_000;
      ds.testEvents.received = ds.testEvents.received.filter((e) => Date.parse(e.at) > cutoff);
    }
    // Test events tool: while open, events from the site show up within seconds.
    if (ds.testEvents.active && pv > 0) {
      const names = ["PageView", ...ds.trackedEvents.map((t) => t.eventName)];
      const count = Math.min(3, 1 + rng.int(0, 2));
      for (let i = 0; i < count; i++) {
        const eventName = rng.pick(names);
        const src = eventSources(ds, eventName);
        const source: "browser" | "server" = src.server && (!src.browser || rng.chance(0.5)) ? "server" : "browser";
        if (!src.browser && !src.server) continue;
        const te = ds.trackedEvents.find((t) => t.eventName === eventName);
        ds.testEvents.received.unshift({
          id: `te_${ctx.nextId("meta:testEvent")}`,
          at: ctx.now,
          eventName,
          source,
          url: ds.websiteUrl ?? brand.website,
          parameters: eventName === "Purchase" ? { value: r2(brand.economics.aov), currency: "USD" } : {},
          matchKeys: te?.matchKeys ?? ["client_user_agent", "fbp"],
          deduplicated: src.browser && src.server && src.dedup && source === "server",
        });
      }
      if (ds.testEvents.received.length > DATASET_STORAGE.testEventsKept) ds.testEvents.received.length = DATASET_STORAGE.testEventsKept;
    }
  }
}

/** Daily: EMQ per event and Events Manager diagnostics. */
export function datasetsDaily(draft: SimState, now: ISODateTime) {
  for (const ds of Object.values(draft.meta.datasets)) {
    const names = new Set<string>(["PageView", ...ds.trackedEvents.map((t) => t.eventName)]);
    for (const n of names) {
      const v = computeEmq(ds, n);
      if (v > 0) ds.emq[n] = v;
      else delete ds.emq[n];
    }
    const want = new Set<MetaDatasetDiagnosticCode>();
    const active = ds.connections.some((c) => c.status === "active");
    if (active && (!ds.lastReceivedAt || Date.parse(now) - Date.parse(ds.lastReceivedAt) > 24 * 3_600_000)) want.add("no_recent_activity");
    if (ds.trackedEvents.some((t) => t.browser && t.server && !t.deduplication)) want.add("missing_dedup_keys");
    if (Object.entries(ds.emq).some(([k, v]) => k !== "PageView" && !emqMeetsRecommendation(v))) want.add("low_emq");
    if (ds.trackedEvents.some((t) => t.eventName === "Purchase" && !t.sendsValue)) want.add("missing_value");
    const business = draft.meta.businesses[ds.businessId];
    if (ds.websiteUrl && business && !business.domains.some((d) => d.verified)) want.add("domain_not_verified");
    for (const code of want) if (!ds.diagnostics.some((d) => d.code === code)) ds.diagnostics.push({ code, firstSeenAt: now, dismissed: false });
    ds.diagnostics = ds.diagnostics.filter((d) => want.has(d.code));
  }
}

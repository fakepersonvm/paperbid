// OWNER: meta delivery team. Asynchronous platform processes the commands team starts and delivery
// finishes: video processing, custom/lookalike audience population and sizes, saved audience sizes,
// catalog item review, scheduled feed fetches, business verification and political ad authorization.
//
// Timings (verified 2026-11, spec/audiences.ts): lookalikes populate in up to 3 days (the sim draws 6-72h),
// customer lists in 1-6h; audiences need at least 100 people to deliver; audiences unused for 2 years expire.

import type { Ctx, SimState } from "../../core/types.ts";
import type { MetaCustomAudience, MetaIssue } from "../types.ts";
import { AUDIENCE_LIMITS } from "../spec/audiences.ts";
import { META_COUNTRIES } from "../../market/meta-taxonomy.ts";
import { brandForAccount, statsIndex } from "./cache.ts";
import { estimateAudienceSize } from "./audience.ts";
import { addDays, hoursBetween, unit } from "./util.ts";
import { setIssue, clearIssue } from "./issues.ts";
import { accountDate } from "../../core/clock.ts";

function roundSig(n: number, mode: "down" | "up"): number {
  if (n <= 0) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1));
  return (mode === "down" ? Math.floor(n / mag) : Math.ceil(n / mag)) * mag;
}

function sumAccountMetric(state: SimState, accountId: string, metric: string, sinceDate: string): number {
  let n = 0;
  for (const r of statsIndex(state).byAccount.get(accountId) ?? []) if (r.date >= sinceDate) n += r.metrics[metric] ?? 0;
  return n;
}

const brandCountry = (brand: ReturnType<typeof brandForAccount>): string => {
  const tz = brand?.identity?.timezone ?? "";
  return tz.startsWith("Europe/London") ? "GB" : tz.startsWith("Australia/") ? "AU" : tz.startsWith("America/Toronto") || tz.startsWith("America/Vancouver") ? "CA" : "US";
};

/** Estimated matched people in a custom or lookalike audience. */
export function customAudiencePeople(state: SimState, ca: MetaCustomAudience): number {
  const today = accountDate(state, ca.accountId);
  const brand = brandForAccount(state, ca.accountId);
  if (ca.type === "lookalike" && ca.lookalike) {
    const src = state.meta.customAudiences[ca.lookalike.sourceAudienceId];
    if (!src || src.status === "too_small" || src.status === "deleted") return 0;
    // New lookalikes use the ad set's locations; the audience list estimates them against the brand's home country.
    const countries = ca.lookalike.countries.length ? ca.lookalike.countries : [brandCountry(brand)];
    const adults = countries.reduce((a, c) => a + (META_COUNTRIES.find((x) => x.code === c)?.adults ?? 20_000_000), 0);
    return adults * Math.max(0.01, (ca.lookalike.endPercent - ca.lookalike.startPercent) / 100);
  }
  const rule = ca.rule;
  const retention = rule?.retentionDays ?? 30;
  const since = addDays(today, -retention);
  const local = brand?.businessModel === "local_service" || brand?.businessModel === "local_venue";
  // Site visitors before the simulation started (the business existed before you arrived).
  const baselineDailyVisitors = local ? 120 : brand?.businessModel === "saas" ? 380 : 1100;
  let n = 0;
  switch (ca.source) {
    case "WEBSITE":
    case "CATALOG":
    case "OFFLINE_ACTIVITY": {
      const events = rule?.events.length ? rule.events : ["PageView"];
      let fromDatasets = 0;
      for (const id of rule?.sourceIds ?? []) {
        const ds = state.meta.datasets[id];
        if (!ds) continue;
        for (const r of ds.eventStats) if (r.date >= since && events.includes(r.eventName)) fromDatasets += Math.max(r.browser, r.server);
      }
      const share = events.includes("PageView") ? 1 : events.includes("Purchase") ? 0.02 : events.includes("AddToCart") ? 0.08 : 0.25;
      const hasSource = (rule?.sourceIds ?? []).some((id) => state.meta.datasets[id]?.connections.some((c) => c.status === "active"));
      n = (hasSource ? baselineDailyVisitors * retention * share * 0.55 : 0) + fromDatasets * 0.45;
      if (ca.source === "OFFLINE_ACTIVITY") n *= 0.3;
      if (rule?.urlRules.length) n *= 0.35;
      break;
    }
    case "CUSTOMER_LIST": {
      const rows = rule?.customerList?.rows ?? 0;
      const ids = rule?.customerList?.identifiers ?? [];
      const rate = 0.36 + unit(state.seed, "match", ca.id) * 0.22 + (ids.includes("phone") ? 0.05 : 0) + (ids.length >= 4 ? 0.04 : 0);
      n = rows * Math.min(0.75, rate);
      break;
    }
    case "APP_ACTIVITY":
      n = 18_000 + sumAccountMetric(state, ca.accountId, "app_installs@7d_click", since) * 0.9;
      break;
    case "VIDEO":
      n = sumAccountMetric(state, ca.accountId, "video_3s_views", since) * 0.55 + 400;
      break;
    case "LEAD_FORM": {
      for (const id of rule?.sourceIds ?? []) {
        const f = state.meta.leadForms[id];
        if (f) n += rule?.option === "submitted" ? f.stats.submissions : f.stats.opens;
      }
      break;
    }
    case "INSTAGRAM_ACCOUNT": {
      for (const id of rule?.sourceIds ?? []) n += (state.meta.instagramAccounts[id]?.followers ?? 0) * 1.7;
      n += sumAccountMetric(state, ca.accountId, "post_engagement", since) * 0.25;
      break;
    }
    case "FACEBOOK_PAGE": {
      for (const id of rule?.sourceIds ?? []) n += (state.meta.pages[id]?.followers ?? 0) * 1.5;
      n += sumAccountMetric(state, ca.accountId, "post_engagement", since) * 0.25;
      break;
    }
    case "MESSAGING":
      n = sumAccountMetric(state, ca.accountId, "messaging_conversations_started", since) * 0.9 + 150;
      break;
    default:
      n = 300 + sumAccountMetric(state, ca.accountId, "post_engagement", since) * 0.05;
  }
  if (rule?.exclude) n *= 0.85;
  return Math.max(0, Math.round(n));
}

function sizeRange(n: number): { lower: number; upper: number } {
  return { lower: roundSig(n * 0.88, "down"), upper: roundSig(Math.max(n * 1.04, 1), "up") };
}

function refreshAudience(state: SimState, ca: MetaCustomAudience): MetaCustomAudience["status"] {
  const n = customAudiencePeople(state, ca);
  ca.size = sizeRange(n);
  if (ca.source === "CUSTOMER_LIST") {
    const rows = ca.rule?.customerList?.rows ?? 0;
    ca.matchRate = rows > 0 ? Math.round((n / rows) * 100) / 100 : null;
  }
  ca.status = n < AUDIENCE_LIMITS.minDeliverableSize ? "too_small" : "ready";
  ca.updatedAt = state.now;
  return ca.status;
}

/** Hourly housekeeping. */
export function housekeepingHourly(draft: SimState, ctx: Ctx, to: string) {
  const toMs = Date.parse(to);
  for (const v of Object.values(draft.meta.videos)) {
    if (v.status === "processing" && (!v.readyAt || Date.parse(v.readyAt) <= toMs)) v.status = "ready";
  }
  for (const ca of Object.values(draft.meta.customAudiences)) {
    if (ca.status !== "populating") continue;
    if (ca.populateCompletesAt && Date.parse(ca.populateCompletesAt) > toMs) continue;
    const ready = refreshAudience(draft, ca) === "ready";
    ctx.notify({
      platform: "meta",
      accountId: ca.accountId,
      severity: ready ? "success" : "warning",
      title: ready ? "Your audience is ready" : "Your audience is too small",
      body: ready
        ? `"${ca.name}" is ready to use in your ad sets.`
        : `"${ca.name}" has fewer than ${AUDIENCE_LIMITS.minDeliverableSize} people, so ads using it won't deliver. Try a longer retention period or a bigger source.`,
      ref: { kind: "audience", id: ca.id },
    });
  }
  // Catalog item review (Commerce Manager): usually minutes to a few hours.
  for (const p of Object.values(draft.meta.products)) {
    if (p.reviewStatus !== "pending") continue;
    const hours = 1 + Math.floor(unit(draft.seed, "prodrev", p.id) * 4);
    if (hoursBetween(p.updatedAt, to) < hours) continue;
    const reason = !p.imageSrc ? "Missing image" : !/^https?:\/\//.test(p.link) ? "Invalid product link" : p.price <= 0 ? "Invalid price" : !p.title.trim() ? "Missing title" : null;
    p.reviewStatus = reason ? "rejected" : "approved";
    p.rejectionReason = reason;
  }
  // Scheduled feeds fetch on their schedule.
  for (const cat of Object.values(draft.meta.catalogs)) {
    for (const f of cat.feeds) {
      if (f.type !== "scheduled_feed" || !f.schedule) continue;
      const every = f.schedule === "hourly" ? 1 : f.schedule === "daily" ? 24 : 168;
      if (f.lastUploadAt && hoursBetween(f.lastUploadAt, to) < every) continue;
      f.lastUploadAt = ctx.now;
      f.itemCount = Object.values(draft.meta.products).filter((p) => p.catalogId === cat.id).length;
    }
  }
  // Business verification (24h) and political ads authorization (48h), started by commands.
  for (const b of Object.values(draft.meta.businesses)) {
    if (b.verificationStatus === "pending") {
      const started = lastLogAt(draft, "meta.business.update", b.id);
      if (!started || hoursBetween(started, to) >= 24) {
        b.verificationStatus = "verified";
        for (const acct of b.adAccountIds) ctx.notify({ platform: "meta", accountId: acct, severity: "success", title: "Your business is verified", body: `${b.name} completed business verification.`, ref: { kind: "business", id: b.id } });
      }
    }
    if (b.politicalAuthorization.status === "pending") {
      const started = lastLogAt(draft, "meta.business.requestPoliticalAuthorization", b.id);
      if (!started || hoursBetween(started, to) >= 48) {
        b.politicalAuthorization.status = "authorized";
        for (const acct of b.adAccountIds) ctx.notify({ platform: "meta", accountId: acct, severity: "success", title: "You're authorized to run ads about social issues, elections or politics", body: `Add a "Paid for by" disclaimer to your ads in ${b.name}.`, ref: { kind: "business", id: b.id } });
      }
    }
  }
}

function lastLogAt(state: SimState, type: string, businessId: string): string | null {
  for (let i = state.log.length - 1; i >= 0; i--) {
    const l = state.log[i]!;
    if (l.ok && l.type === type && (l.payload as { businessId?: string } | null)?.businessId === businessId) return l.at;
  }
  return null;
}

/** Daily housekeeping: audience sizes, expiry, saved audience sizes, catalog issues. */
export function housekeepingDaily(draft: SimState, ctx: Ctx) {
  for (const ca of Object.values(draft.meta.customAudiences)) {
    if (ca.status !== "ready" && ca.status !== "too_small" && ca.status !== "expiring") continue;
    refreshAudience(draft, ca);
    const last = ca.lastUsedAt ?? ca.createdAt;
    const unused = hoursBetween(last, draft.now) / 24;
    if (unused >= AUDIENCE_LIMITS.inactiveExpiryDays) {
      ca.status = "deleted";
      ctx.notify({ platform: "meta", accountId: ca.accountId, severity: "info", title: "An audience expired", body: `"${ca.name}" wasn't used in an active ad set for 2 years and was deleted.`, ref: { kind: "audience", id: ca.id } });
    } else if (unused >= AUDIENCE_LIMITS.inactiveExpiryDays - 30) ca.status = "expiring";
  }
  for (const sa of Object.values(draft.meta.savedAudiences)) {
    const est = estimateAudienceSize(draft, sa.accountId, sa.targeting);
    sa.size = { lower: est.lower, upper: est.upper };
  }
  for (const cat of Object.values(draft.meta.catalogs)) {
    const products = Object.values(draft.meta.products).filter((p) => p.catalogId === cat.id);
    const rejected = products.filter((p) => p.reviewStatus === "rejected").length;
    const issue = (code: string, title: string, message: string, severity: MetaIssue["severity"] = "warning"): MetaIssue => ({ code, severity, title, message, source: "delivery", createdAt: draft.now });
    if (rejected) setIssue(cat, issue("ITEMS_REJECTED", `${rejected} items rejected`, "Some items don't meet our commerce policies or are missing required fields. Fix them so they can appear in ads."));
    else clearIssue(cat, "ITEMS_REJECTED");
    if (!cat.datasetIds.length && products.length) setIssue(cat, issue("NO_DATASET", "Connect a dataset", "Connect your Meta Pixel or Conversions API dataset so Advantage+ catalog ads can match events to your items.", "info"));
    else clearIssue(cat, "NO_DATASET");
    const oos = products.filter((p) => p.availability === "out of stock").length;
    if (oos) setIssue(cat, issue("OUT_OF_STOCK", `${oos} items out of stock`, "Out of stock items won't be shown in ads.", "info"));
    else clearIssue(cat, "OUT_OF_STOCK");
  }
}

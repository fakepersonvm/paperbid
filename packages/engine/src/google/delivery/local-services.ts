// OWNER: google-features. Hourly serving for Local Services (pay per lead) campaigns: a lead market on Search and
// Maps, charged per valid lead, never per click. Called from delivery/index.ts right after serveCustomerHour, which
// has already rolled the budget, started the campaign day (rt.targetToday) and set blockers for this hour.
//
// Model (spec/local-services.ts LOCAL_SERVICES_MODEL, a teaching model, not published numbers):
//   searches/day  = the brand's non-branded keyword demand in the service area (dailySearchVolume x geo x language)
//   potential     = searches x showRate x leadRate x job-type share x lead-type mix   (leads/day for all providers)
//   share s       = the advertiser's share of those leads, at most maxShare. Maximize leads takes the largest share the
//                   day's budget target can pay for; a Target CPA also caps it where the average cost per lead reaches
//                   the target (too low a target starves delivery).
//   cost per lead = base x market cost index x (cplFloor + cplSlope x s): more share costs more per lead (diminishing
//                   returns), with lognormal noise per lead. Invalid leads (invalidLeadShare) are reported, not charged.
// Budgets: average daily budget, up to 2x on a day and 30.4x in a month (the same books as other campaigns via
// recordSpend), and the account's spendable balance.

import type { Ctx, SimState, StatRow, TickWindow, Metrics } from "../../core/types.ts";
import { addHours, type ISODate } from "../../core/time.ts";
import { localWindow } from "../../core/clock.ts";
import { chargeAccount, spendableBudget } from "../../core/workspace.ts";
import { reportingExtraDelayHours } from "../../chaos/index.ts";
import { dailySearchVolume, hourlyDemandShare, marketConditions } from "../../market/index.ts";
import type { FullBrand } from "../../market/types.ts";
import type { GoogleCampaign, GoogleLocalServicesLead } from "../types.ts";
import { CONVERSION_LAG } from "../spec/conversions.ts";
import { LOCAL_SERVICES, LOCAL_SERVICES_MODEL as M } from "../spec/local-services.ts";
import { FRESHNESS } from "./constants.ts";
import { getPlan, type CampaignPlan } from "./plan.ts";
import { recordSpend } from "./serve.ts";
import { budgetRt, campaignRt, streamFor } from "./util.ts";

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const searchCache = new Map<string, number>();
/** Non-branded searches per day in the brand's market (before geo / language coverage). */
function marketSearches(state: SimState, brand: FullBrand, date: ISODate): number {
  const k = `${state.seed}|${brand.id}|${date}`;
  let v = searchCache.get(k);
  if (v === undefined) {
    if (searchCache.size > 5_000) searchCache.clear();
    v = 0;
    for (const kw of brand.google.keywords) if (!kw.branded && !kw.competitorBrand && kw.intent !== "informational") v += dailySearchVolume(state, brand, kw, date);
    searchCache.set(k, v);
  }
  return v;
}

export interface LsaDay {
  /** Leads per day available to all providers for this campaign's job and lead types. */
  potential: number;
  searches: number;
  base: number;
  /** Share the strategy would take without a budget limit, and the share it takes today. */
  shareTarget: number;
  share: number;
  costPerLead: number;
}

export const costPerLeadAt = (base: number, share: number): number => base * (M.cplFloor + M.cplSlope * share);

/** Today's share and prices for a Local Services campaign, given a day spend target. Pure. */
export function lsaDay(state: SimState, c: GoogleCampaign, cp: Pick<CampaignPlan, "targeting">, brand: FullBrand, date: ISODate, dayTarget: number): LsaDay {
  const ls = c.localServices!;
  const all = LOCAL_SERVICES.jobTypes[ls.category] ?? [];
  const w = (i: number) => 1 / (i + 1);
  const totalW = all.reduce((s, _, i) => s + w(i), 0) || 1;
  const jobShare = ls.jobTypes.length ? ls.jobTypes.reduce((s, j) => s + w(Math.max(0, all.indexOf(j))), 0) / totalW : 1;
  const mix = LOCAL_SERVICES.leadMix;
  // With messages or bookings off, part of that intent still calls instead.
  const typeShare = mix.PHONE_CALL + (ls.messageLeads ? mix.MESSAGE : mix.MESSAGE * 0.35) + (ls.bookingLeads ? mix.BOOKING : mix.BOOKING * 0.4);
  const searches = marketSearches(state, brand, date) * Math.min(1, cp.targeting.geo) * cp.targeting.lang;
  const potential = searches * M.showRate * M.leadRate * jobShare * typeShare;
  const cond = marketConditions(state, "google", date, brand.id);
  const base = (LOCAL_SERVICES.baseCostPerLead[ls.category] ?? 45) * (cond.costIndex || 1);
  let shareTarget: number = M.maxShare;
  const tcpa = c.bidding.targetCpa;
  if (tcpa !== null) {
    const atMin = costPerLeadAt(base, M.minShare);
    shareTarget = tcpa >= atMin ? clamp((tcpa / base - M.cplFloor) / M.cplSlope, M.minShare, M.maxShare) : M.minShare * Math.pow(tcpa / atMin, 3);
  }
  // Largest share the budget target pays for: potential * base * (floor*s + slope*s^2) = dayTarget.
  const a = potential * base * M.cplSlope;
  const b = potential * base * M.cplFloor;
  const shareBudget = a > 0 ? (-b + Math.sqrt(b * b + 4 * a * Math.max(0, dayTarget))) / (2 * a) : 0;
  const share = Math.max(0, Math.min(shareTarget, shareBudget));
  return { potential, searches, base, shareTarget, share, costPerLead: costPerLeadAt(base, share) };
}

function pushRow(draft: SimState, row: StatRow) {
  const m: Metrics = {};
  for (const [k, v] of Object.entries(row.metrics)) if (v) m[k] = Math.round(v * 10000) / 10000;
  if (Object.keys(m).length) draft.stats.push({ ...row, metrics: m });
}

/** Split an integer count into parts by weights (largest remainder). */
function splitInt(n: number, weights: number[]): number[] {
  const tot = weights.reduce((s, x) => s + x, 0) || 1;
  const raw = weights.map((x) => (n * x) / tot);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return out;
}

/** Serve one hour of every Local Services campaign of a customer. Returns the amount charged. */
export function serveLocalServicesHour(draft: SimState, ctx: Ctx, w: TickWindow, customerId: string): number {
  const g = draft.google;
  const camps = Object.values(g.campaigns).filter((c) => c.customerId === customerId && c.type === "LOCAL_SERVICES" && c.localServices && c.status === "ENABLED" && !c.isDraft);
  if (!camps.length) return 0;
  const acct = draft.accounts[customerId];
  if (!acct) return 0;
  const lw = localWindow(draft, customerId, w);
  const date = lw.date;
  const hour = lw.hour;
  const plan = getPlan(draft, customerId, date);
  if (!plan) return 0;
  const brand = plan.brand;
  let total = 0;
  for (const c of camps.sort((x, y) => (x.id < y.id ? -1 : 1))) {
    const cp = plan.campaigns.find((x) => x.id === c.id);
    // serve.ts ran this hour for the campaign: no plan entry or any blocker (incl. outside the ad schedule) = no serving.
    if (!cp || c.serving.blockers.length) continue;
    const budget = g.budgets[c.budgetId];
    if (!budget || budget.status !== "ENABLED" || budget.period !== "DAILY") continue;
    const rt = campaignRt(draft, c.id);
    const brt = budgetRt(draft, budget.id);
    if (rt.day !== date || brt.day !== date) continue;
    const amount = budget.amount ?? 0;
    const day = lsaDay(draft, c, cp, brand, date, rt.targetToday);
    const rng = streamFor(draft, "lsa", c.id, w.from);
    const hs = hourlyDemandShare(brand, hour);
    const learning = c.serving.bidStrategy.status.startsWith("LEARNING");
    // Mean-one noise (lognormal median 1 has mean e^(sigma^2/2)); wider while the strategy is learning.
    const sigma = learning ? 0.3 : 0.1;
    const noise = rng.lognormal(sigma) * Math.exp((-sigma * sigma) / 2);
    // Leads are lumpy (one lead can be most of a day's budget), so there's no hourly pacing cap: the day's share is set
    // from the day target, and a lead is only refused past the 2x day cap, the monthly limit or the account balance.
    let room = Math.max(0, Math.min(amount * LOCAL_SERVICES.dailyOverdeliveryCap - brt.spentDay, brt.monthLimit - brt.spentMonth, spendableBudget(acct) - total));
    const leadsN = rng.poisson(day.potential * day.share * hs * noise);
    const leads: GoogleLocalServicesLead[] = [];
    let spend = 0;
    let charged = 0;
    let served = 0;
    const jobs = c.localServices!.jobTypes.length ? c.localServices!.jobTypes : (LOCAL_SERVICES.jobTypes[c.localServices!.category] ?? ["Service"]);
    for (let i = 0; i < leadsN; i++) {
      const invalid = rng.next() < LOCAL_SERVICES.invalidLeadShare;
      const cost = invalid ? 0 : r2(day.costPerLead * rng.lognormal(M.priceSigma) * Math.exp((-M.priceSigma * M.priceSigma) / 2));
      if (cost > room) break;
      room -= cost;
      spend = r2(spend + cost);
      served++;
      if (!invalid) charged++;
      const u = rng.next();
      const mix = LOCAL_SERVICES.leadMix;
      const msg = c.localServices!.messageLeads ? mix.MESSAGE : 0;
      const book = c.localServices!.bookingLeads ? mix.BOOKING : 0;
      const type: GoogleLocalServicesLead["type"] = u < msg / (mix.PHONE_CALL + msg + book) ? "MESSAGE" : u < (msg + book) / (mix.PHONE_CALL + msg + book) ? "BOOKING" : "PHONE_CALL";
      leads.push({ id: String(70_000_000_000 + ctx.nextId("google:lsaLead") * 7), customerId, campaignId: c.id, at: addHours(w.from, rng.next()), type, jobType: jobs[Math.min(jobs.length - 1, Math.floor(Math.pow(rng.next(), 1.6) * jobs.length))]!, charged: !invalid, cost, status: "NEW" });
    }
    // Impressions / profile views for the hour.
    const unitShows = day.searches * M.showRate * hs;
    const impShare = (s: number) => Math.min(0.95, M.impressionPerShare * s);
    const impressions = rng.poisson(unitShows * impShare(day.share) * noise);
    const clicks = Math.max(served, rng.poisson(impressions * M.clickRate));
    const eligible = Math.round(unitShows);
    const lostBudget = Math.max(0, Math.round(unitShows * (impShare(day.shareTarget) - impShare(day.share))));
    const lostRank = Math.max(0, eligible - impressions - lostBudget);
    const leadValue = brand.economics.leadValue ?? brand.economics.aov * 0.2;
    if (spend > 0) {
      chargeAccount(acct, spend);
      recordSpend(draft, cp, c, spend, date, w.from);
      total = r2(total + spend);
    } else if (impressions > 0) {
      c.serving.lastServedAt = w.from;
      if (!c.serving.firstServedDate) c.serving.firstServedDate = date;
    }
    rt.t.impr += impressions;
    rt.t.clicks += clicks;
    rt.t.conv += charged;
    rt.t.value += charged * leadValue;
    rt.t.elig += eligible;
    rt.t.lostBudget += lostBudget;
    rt.t.lostRank += lostRank;
    rt.learnConv += charged;
    if (leads.length) {
      const inbox = (g.localServicesLeads ??= []);
      inbox.push(...leads);
      const mine = inbox.filter((l) => l.customerId === customerId);
      if (mine.length > LOCAL_SERVICES.leadInboxMax) {
        const drop = new Set(mine.slice(0, mine.length - LOCAL_SERVICES.leadInboxMax).map((l) => l.id));
        g.localServicesLeads = inbox.filter((l) => !drop.has(l.id));
      }
      const action = Object.values(g.conversionActions).find((a) => a.customerId === customerId && a.name === "Local Services leads" && a.status === "ENABLED");
      if (action && charged) {
        action.lastConversionAt = w.from;
        action.trackingStatus = "RECORDING_CONVERSIONS";
      }
    }
    if (!impressions && !served) continue;
    writeRows(draft, c, date, hour, w.to, { impressions, clicks, spend, charged, served, leadValue, eligible, lostBudget, lostRank });
  }
  return total;
}

function writeRows(draft: SimState, c: GoogleCampaign, date: ISODate, hour: number, hourEnd: string, v: { impressions: number; clicks: number; spend: number; charged: number; served: number; leadValue: number; eligible: number; lostBudget: number; lostRank: number }) {
  const availableAt = addHours(hourEnd, CONVERSION_LAG.statsDelayHours + reportingExtraDelayHours(draft, "google"));
  const batch = String(Math.floor(hour / FRESHNESS.batchHours));
  const conv = { conversions: v.charged, conversion_value: r2(v.charged * v.leadValue), all_conversions: v.served, all_conversions_value: r2(v.served * v.leadValue), conversions_by_conv_time: v.charged, conversion_value_by_conv_time: r2(v.charged * v.leadValue) };
  const core = { impressions: v.impressions, clicks: v.clicks, spend: v.spend };
  const row = (metrics: Metrics, segment?: Record<string, string>): StatRow => ({ date, platform: "google", accountId: c.customerId, campaignId: c.id, metrics, availableAt, keys: { grain: "base", batch }, ...(segment ? { segment } : {}) });
  pushRow(draft, row({ ...core, ...conv, search_eligible_impressions: v.eligible, search_lost_budget_impressions: v.lostBudget, search_lost_rank_impressions: v.lostRank }));
  const action = Object.values(draft.google.conversionActions).find((a) => a.customerId === c.customerId && a.name === "Local Services leads" && a.status === "ENABLED");
  if (action && v.served) pushRow(draft, row(conv, { conversionActionId: action.id }));
  // Networks: Search results and Maps.
  const ni = splitInt(v.impressions, [0.7, 0.3]);
  const nc = splitInt(v.clicks, [0.7, 0.3]);
  const nl = splitInt(v.charged, [0.7, 0.3]);
  const ns = [r2(v.spend * (v.charged ? nl[0]! / v.charged : 0.7)), 0];
  ns[1] = r2(v.spend - ns[0]!);
  ["SEARCH", "MAPS"].forEach((net, i) => pushRow(draft, row({ impressions: ni[i]!, clicks: nc[i]!, spend: ns[i]!, conversions: nl[i]!, conversion_value: r2(nl[i]! * v.leadValue) }, { network: net })));
}

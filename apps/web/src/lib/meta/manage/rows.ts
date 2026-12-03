// Table row model for the Campaigns / Ad sets / Ads tabs (setup columns, Delivery, Budget,
// Bid strategy, Attribution setting, schedule...). Pure; metrics come from ./insights.ts.
// OWNER: meta ui-manage.
//
// Ads Manager behaviors mirrored (verified 2026-11 against the live table and Help Center):
// - Rows show "effective" values: published fields overlaid with unpublished edits (In draft).
// - Budget column: "Using campaign budget" on ad sets of Advantage+ campaign budget campaigns,
//   "Using ad set budget" on campaigns without it. https://www.facebook.com/business/help/153514848493595
// - Bid strategy column: "Using ad set bid strategy" on campaigns without campaign budget.
// - Ends: date or "Ongoing". Attribution setting: "Multiple attribution settings" when ad sets differ.

import { meta, type SimState } from "@paperbid/engine";

type MetaAd = meta.MetaAd;
type MetaAdSet = meta.MetaAdSet;
type MetaCampaign = meta.MetaCampaign;
type MetaIssue = meta.MetaIssue;
type MetaLevel = meta.MetaLevel;
type DeliveryStatusResult = meta.DeliveryStatusResult;
type MetaDeliveryStatus = meta.metaSpec.MetaDeliveryStatus;
const { bidStrategyLabel, computeDeliveryStatus, withDraft } = meta;
const { attributionSettingLabel, OBJECTIVES, PERFORMANCE_GOALS } = meta.metaSpec;

export type AnyEntity = MetaCampaign | MetaAdSet | MetaAd;

export interface BudgetCell {
  kind: "amount" | "using_campaign" | "using_adset" | "none";
  amount: number | null;
  type: "DAILY" | "LIFETIME" | null;
  /** Where an inline edit writes. */
  editLevel: "campaign" | "adset" | null;
  editId: string | null;
  /** Amount spent today / lifetime for the progress hint. */
  spent: number;
}

export interface TableRow {
  level: MetaLevel;
  id: string;
  name: string;
  /** Effective entity (draft overlay). */
  entity: AnyEntity;
  published: AnyEntity;
  campaign: MetaCampaign | null;
  adSet: MetaAdSet | null;
  configuredStatus: string;
  delivery: DeliveryStatusResult;
  hasDraft: boolean;
  isNew: boolean;
  budget: BudgetCell;
  bidStrategy: string;
  attribution: string;
  objective: string;
  performanceGoal: string;
  endTime: string | null;
  startTime: string | null;
  createdAt: string;
  updatedAt: string;
  lastSignificantEdit: string | null;
  issues: MetaIssue[];
  campaignId: string;
  adSetId: string | null;
}

const fallbackDelivery = (e: AnyEntity): DeliveryStatusResult => ({
  status: (e.publishedAt ? (e.status === "ACTIVE" ? "active" : "off") : "draft") as MetaDeliveryStatus,
  label: e.publishedAt ? (e.status === "ACTIVE" ? "Active" : "Off") : "Draft",
  tone: e.status === "ACTIVE" && e.publishedAt ? "green" : "gray",
  detail: null,
  inDraft: !!e.draft,
  effectiveStatus: e.status === "ACTIVE" ? "ACTIVE" : "PAUSED",
});

function delivery(state: SimState, level: MetaLevel, e: AnyEntity): DeliveryStatusResult {
  try {
    return computeDeliveryStatus(state, level, e.id) ?? fallbackDelivery(e);
  } catch {
    return fallbackDelivery(e);
  }
}

function minSchedule(sets: MetaAdSet[]): { start: string | null; end: string | null } {
  if (!sets.length) return { start: null, end: null };
  const starts = sets.map((s) => s.schedule?.startTime).filter(Boolean) as string[];
  const ends = sets.map((s) => s.schedule?.endTime ?? null);
  return { start: starts.sort()[0] ?? null, end: ends.some((x) => x === null) ? null : (ends as string[]).sort().at(-1)! };
}

export function campaignRow(state: SimState, c: MetaCampaign): TableRow {
  const eff = withDraft(c);
  const sets = Object.values(state.meta.adSets).filter((s) => s.campaignId === c.id && s.status !== "DELETED").map((s) => withDraft(s));
  const sched = eff.schedule ? { start: eff.schedule.startTime, end: eff.schedule.endTime } : minSchedule(sets);
  const attrs = [...new Set(sets.map((s) => attributionSettingLabel(s.attribution)))];
  const goals = [...new Set(sets.map((s) => PERFORMANCE_GOALS[s.performanceGoal]?.label ?? s.performanceGoal))];
  return {
    level: "campaign",
    id: c.id,
    name: eff.name,
    entity: eff,
    published: c,
    campaign: eff,
    adSet: null,
    configuredStatus: eff.status,
    delivery: delivery(state, "campaign", c),
    hasDraft: c.draft !== null || c.publishedAt === null,
    isNew: c.publishedAt === null,
    budget: eff.advantageCampaignBudget && eff.budget
      ? { kind: "amount", amount: eff.budget.amount, type: eff.budget.type, editLevel: "campaign", editId: c.id, spent: eff.budget.type === "DAILY" ? c.delivery.spendToday : c.delivery.lifetimeSpend }
      : { kind: "using_adset", amount: null, type: null, editLevel: null, editId: null, spent: 0 },
    bidStrategy: eff.advantageCampaignBudget ? bidStrategyLabel(eff.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP", sets[0]?.performanceGoal ?? null) : "Using ad set bid strategy",
    attribution: attrs.length > 1 ? "Multiple attribution settings" : (attrs[0] ?? "—"),
    objective: OBJECTIVES[eff.objective]?.label ?? eff.objective,
    performanceGoal: goals.length > 1 ? "Multiple performance goals" : (goals[0] ?? "—"),
    endTime: sched.end,
    startTime: sched.start,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastSignificantEdit: c.lastSignificantEditAt,
    issues: c.issues,
    campaignId: c.id,
    adSetId: null,
  };
}

export function adSetRow(state: SimState, s: MetaAdSet): TableRow {
  const eff = withDraft(s);
  const c = state.meta.campaigns[s.campaignId];
  const ce = c ? withDraft(c) : null;
  const cbo = !!ce?.advantageCampaignBudget;
  const strategy = cbo ? ce?.bidStrategy : eff.bidStrategy;
  return {
    level: "adset",
    id: s.id,
    name: eff.name,
    entity: eff,
    published: s,
    campaign: ce,
    adSet: eff,
    configuredStatus: eff.status,
    delivery: delivery(state, "adset", s),
    hasDraft: s.draft !== null || s.publishedAt === null,
    isNew: s.publishedAt === null,
    budget: cbo
      ? { kind: "using_campaign", amount: null, type: null, editLevel: "campaign", editId: c?.id ?? null, spent: 0 }
      : eff.budget
        ? { kind: "amount", amount: eff.budget.amount, type: eff.budget.type, editLevel: "adset", editId: s.id, spent: eff.budget.type === "DAILY" ? s.delivery.spendToday : s.delivery.lifetimeSpend }
        : { kind: "none", amount: null, type: null, editLevel: "adset", editId: s.id, spent: 0 },
    bidStrategy: bidStrategyLabel(strategy ?? "LOWEST_COST_WITHOUT_CAP", eff.performanceGoal),
    attribution: attributionSettingLabel(eff.attribution),
    objective: ce ? (OBJECTIVES[ce.objective]?.label ?? ce.objective) : "—",
    performanceGoal: PERFORMANCE_GOALS[eff.performanceGoal]?.label ?? eff.performanceGoal,
    endTime: eff.schedule?.endTime ?? null,
    startTime: eff.schedule?.startTime ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    lastSignificantEdit: s.learning?.lastSignificantEditAt ?? null,
    issues: s.issues,
    campaignId: s.campaignId,
    adSetId: s.id,
  };
}

export function adRow(state: SimState, a: MetaAd): TableRow {
  const eff = withDraft(a);
  const s = state.meta.adSets[a.adSetId];
  const se = s ? withDraft(s) : null;
  const c = state.meta.campaigns[a.campaignId];
  const ce = c ? withDraft(c) : null;
  const cbo = !!ce?.advantageCampaignBudget;
  return {
    level: "ad",
    id: a.id,
    name: eff.name,
    entity: eff,
    published: a,
    campaign: ce,
    adSet: se,
    configuredStatus: eff.status,
    delivery: delivery(state, "ad", a),
    hasDraft: a.draft !== null || a.publishedAt === null,
    isNew: a.publishedAt === null,
    budget: cbo ? { kind: "using_campaign", amount: null, type: null, editLevel: null, editId: null, spent: 0 } : { kind: "using_adset", amount: null, type: null, editLevel: null, editId: null, spent: 0 },
    bidStrategy: se ? bidStrategyLabel((cbo ? ce?.bidStrategy : se.bidStrategy) ?? "LOWEST_COST_WITHOUT_CAP", se.performanceGoal) : "—",
    attribution: se ? attributionSettingLabel(se.attribution) : "—",
    objective: ce ? (OBJECTIVES[ce.objective]?.label ?? ce.objective) : "—",
    performanceGoal: se ? (PERFORMANCE_GOALS[se.performanceGoal]?.label ?? se.performanceGoal) : "—",
    endTime: se?.schedule?.endTime ?? null,
    startTime: se?.schedule?.startTime ?? null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    lastSignificantEdit: null,
    issues: a.issues,
    campaignId: a.campaignId,
    adSetId: a.adSetId,
  };
}

export interface RowQuery {
  accountId: string;
  level: MetaLevel;
  campaignIds?: string[];
  adSetIds?: string[];
  includeDeleted?: boolean;
  includeArchived?: boolean;
}

/** All rows for a tab, scoped by the selection carried over from the parent tab. */
export function buildRows(state: SimState, q: RowQuery): TableRow[] {
  const keep = (e: AnyEntity) =>
    e.accountId === q.accountId && (q.includeDeleted || e.status !== "DELETED") && (q.includeArchived !== false || e.status !== "ARCHIVED");
  const cs = q.campaignIds?.length ? new Set(q.campaignIds) : null;
  const ss = q.adSetIds?.length ? new Set(q.adSetIds) : null;
  if (q.level === "campaign") return Object.values(state.meta.campaigns).filter(keep).map((c) => campaignRow(state, c));
  if (q.level === "adset")
    return Object.values(state.meta.adSets)
      .filter((s) => keep(s) && (!cs || cs.has(s.campaignId)))
      .map((s) => adSetRow(state, s));
  return Object.values(state.meta.ads)
    .filter((a) => keep(a) && (ss ? ss.has(a.adSetId) : !cs || cs.has(a.campaignId)))
    .map((a) => adRow(state, a));
}

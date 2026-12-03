// OWNER: google-commands. Entity read queries (docs/platforms/google.md §4.1), exported as googleCommandQueries.
// Pure reads over state.google: lists with derived statuses and display labels for tables, detail views for editors,
// settings pages, change history, Policy manager, status explanations, live Ad Strength and ad previews,
// Merchant Center views. Reporting metrics come from the delivery team's googleQueries (google/reporting).

import { z } from "zod";
import { defineQuery, type SimState } from "../../core/types.ts";
import {
  adGroupsOf,
  adsOf,
  adStatus,
  assetGroupsOf,
  assetLinksOf,
  campaignFlight,
  campaignPrimaryStatus,
  campaignsUsingBudget,
  campaignsUsingPortfolio,
  ensureCustomer,
  formatKeyword,
  keywordStatus,
  keywordsOf,
  listingGroupsOf,
  pmaxAdStrength,
  rsaAdStrength,
  signalsOf,
} from "../model.ts";
import type {
  GoogleAd,
  GoogleAdGroup,
  GoogleAsset,
  GoogleAssetGroup,
  GoogleCampaign,
  GoogleCustomer,
  GoogleListingGroup,
  GooglePolicySummary,
  MerchantProduct,
  MerchantProductStatus,
} from "../types.ts";
import { AD_GROUP_STATUS, AD_APPROVAL_STATUS, ASSET_APPROVAL_STATUS, BID_STRATEGY_STATUS, CAMPAIGN_PRIMARY_STATUS, CAMPAIGN_STATUS_REASON, CONVERSION_TRACKING_STATUS, EXPERIMENT_STATUS, KEYWORD_STATUS, MERCHANT_PRODUCT_STATUS, adApprovalKey } from "../spec/statuses.ts";
import { AD_STRENGTH_LABEL } from "../spec/ads.ts";
import { ASSET_SOURCE_LABELS, ASSET_TYPES } from "../spec/assets.ts";
import { bidStrategyLabel } from "../spec/bidding.ts";
import { CAMPAIGN_TYPE_LABEL, CAMPAIGN_TYPES } from "../spec/campaign-types.ts";
import { CONVERSION_CATEGORIES, CONVERSION_ORIGINS, CONVERSION_SOURCES } from "../spec/conversions.ts";
import { POLICY_TOPICS } from "../spec/policy.ts";
import { RECOMMENDATION_TYPES } from "../spec/recommendations.ts";
import { AUDIENCE_SEGMENTS, GEO_TARGETS, LANGUAGES, USER_LIST_RULES } from "../spec/targeting.ts";
import { LISTING_GROUP_RULES } from "../spec/pmax.ts";
import { policyDeliveryBlocked, listAppeals, REVIEW_MISTAKE_HINT } from "../../policy/index.ts";
import { assetGroupCounts } from "./pmax.ts";
import { negativesFor } from "./keywords.ts";
import { budgetLabel } from "./budgets.ts";
import { zTextItem } from "./ads.ts";
import { accountDate } from "../../core/clock.ts";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const zStatusFilter = z.enum(["ALL_ENABLED", "ALL_BUT_REMOVED", "ALL"]).default("ALL_BUT_REMOVED");
type StatusFilter = z.infer<typeof zStatusFilter>;
const passes = (status: string, f: StatusFilter) => (f === "ALL" ? true : f === "ALL_ENABLED" ? status === "ENABLED" : status !== "REMOVED");

/** Customer record, or the defaults it would get on first use (queries never mutate state). */
export function customerView(state: SimState, customerId: string): GoogleCustomer | null {
  const existing = state.google.customers[customerId];
  if (existing) return existing;
  const acct = state.accounts[customerId];
  if (!acct || acct.platform !== "google") return null;
  const temp = { accounts: state.accounts, google: { customers: {} } } as unknown as SimState;
  return ensureCustomer(temp, customerId);
}

const geoName = (id: number) => GEO_TARGETS.find((g) => g.id === id)?.canonicalName ?? `Location ${id}`;
const langName = (id: number) => LANGUAGES.find((l) => l.id === id)?.name ?? `Language ${id}`;

/** Strip reviewer internals the learner must not see (false positives) from a policy summary. */
function publicPolicy(p: GooglePolicySummary | null, coaching = false) {
  if (!p) return null;
  const decided = p.reviewStatus !== "REVIEW_IN_PROGRESS";
  const findings = decided
    ? (p.review?.findings ?? [])
        .filter((f) => f.severity !== "warning" && p.topics.some((t) => t.topic === f.topic))
        .map((f) => ({ policyName: f.policyName, topic: f.topic, severity: f.severity, explanation: f.explanation, fix: f.fix, helpUrl: f.helpUrl, evidence: f.triggers.map((t) => t.excerpt).filter(Boolean), appealable: f.appealable, limitedIn: f.limitedIn ?? [], ...(coaching && f.falsePositive ? { coachingHint: f.coachingHint ?? REVIEW_MISTAKE_HINT.google } : {}) }))
    : [];
  return {
    reviewStatus: p.reviewStatus,
    approvalStatus: p.approvalStatus,
    label: p.reviewStatus === "REVIEW_IN_PROGRESS" ? "Under review" : p.approvalStatus === "DISAPPROVED" ? "Disapproved" : p.approvalStatus === "APPROVED_LIMITED" ? "Eligible (limited)" : p.approvalStatus === "AREA_OF_INTEREST_ONLY" ? "Eligible (limited all locations)" : "Eligible",
    topics: p.topics.map((t) => ({ ...t, label: POLICY_TOPICS[t.topic]?.label ?? t.topic.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()) })),
    findings,
    reviewStartedAt: p.reviewStartedAt,
    appeal: p.appeal ? { reason: p.appeal.reason, submittedAt: p.appeal.submittedAt, status: p.appeal.status } : null,
  };
}

function assetApproval(p: GooglePolicySummary): { key: keyof typeof ASSET_APPROVAL_STATUS; label: string } {
  const k = adApprovalKey(p.reviewStatus, p.approvalStatus);
  const key: keyof typeof ASSET_APPROVAL_STATUS = k === "UNDER_REVIEW" ? "UNDER_REVIEW" : k === "DISAPPROVED" ? "DISAPPROVED" : k === "ELIGIBLE" ? "APPROVED" : "APPROVED_LIMITED";
  return { key, label: ASSET_APPROVAL_STATUS[key].label };
}

export function adGroupStatus(state: SimState, g: GoogleAdGroup): { key: keyof typeof AD_GROUP_STATUS; label: string; explanation: string } {
  const c = state.google.campaigns[g.campaignId];
  const out = (key: keyof typeof AD_GROUP_STATUS) => ({ key, label: AD_GROUP_STATUS[key].label, explanation: AD_GROUP_STATUS[key].explanation });
  if (g.status === "REMOVED") return out("REMOVED");
  if (g.status === "PAUSED") return out("PAUSED");
  if (!c || c.status === "REMOVED") return out("CAMPAIGN_REMOVED");
  if (c.status === "PAUSED") return out("CAMPAIGN_PAUSED");
  const flight = campaignFlight(c, accountDate(state, c.customerId));
  if (flight === "PENDING") return out("CAMPAIGN_PENDING");
  if (flight === "ENDED") return out("CAMPAIGN_ENDED");
  const ads = adsOf(state, g.id).filter((a) => a.status === "ENABLED");
  const needsKeywords = c.type === "SEARCH" && g.type === "SEARCH_STANDARD";
  if (!ads.length || (needsKeywords && !keywordsOf(state, g.id).some((k) => k.status === "ENABLED"))) return out("INCOMPLETE");
  if (ads.every((a) => a.policy.approvalStatus === "DISAPPROVED")) return out("NOT_ELIGIBLE");
  if (ads.some((a) => a.policy.approvalStatus === "APPROVED_LIMITED" || a.policy.approvalStatus === "DISAPPROVED")) return out("LIMITED");
  return out("ELIGIBLE");
}

export function assetGroupStatus(state: SimState, ag: GoogleAssetGroup): { key: string; label: string } {
  if (ag.status === "REMOVED") return { key: "REMOVED", label: "Removed" };
  if (ag.status === "PAUSED") return { key: "PAUSED", label: "Paused" };
  const c = state.google.campaigns[ag.campaignId];
  if (!c || c.status !== "ENABLED" || campaignFlight(c, accountDate(state, c.customerId)) !== "RUNNING") return { key: "NOT_ELIGIBLE", label: "Not eligible" };
  const assets = assetLinksOf(state, "ASSET_GROUP", ag.id).filter((l) => l.status === "ENABLED").map((l) => state.google.assets[l.assetId]).filter((a): a is GoogleAsset => !!a);
  if (!assets.length) return { key: "ELIGIBLE", label: "Eligible" };
  const review = assets.filter((a) => a.policy.reviewStatus === "REVIEW_IN_PROGRESS" && a.policy.approvalStatus === "UNKNOWN").length;
  if (review > assets.length / 2) return { key: "UNDER_REVIEW", label: "Under review" };
  const n = assetGroupCounts(state, ag.id);
  const approvedText = (ft: string) => assetLinksOf(state, "ASSET_GROUP", ag.id).filter((l) => l.status === "ENABLED" && l.fieldType === ft && state.google.assets[l.assetId]?.policy.approvalStatus !== "DISAPPROVED").length;
  if (n.headlines && (approvedText("HEADLINE") < 3 || approvedText("DESCRIPTION") < 2)) return { key: "NOT_ELIGIBLE", label: "Not eligible: disapproved assets" };
  if (assets.some((a) => a.policy.approvalStatus === "DISAPPROVED" || a.policy.approvalStatus === "APPROVED_LIMITED")) return { key: "LIMITED", label: "Eligible (Limited)" };
  return { key: "ELIGIBLE", label: "Eligible" };
}

function campaignRow(state: SimState, c: GoogleCampaign) {
  const st = campaignPrimaryStatus(state, c.id);
  const b = state.google.budgets[c.budgetId];
  const bs = c.serving.bidStrategy;
  return {
    id: c.id,
    customerId: c.customerId,
    name: c.name,
    status: c.status,
    isDraft: c.isDraft,
    type: c.type,
    typeLabel: CAMPAIGN_TYPE_LABEL[c.type],
    subtype: c.subtype,
    subtypeLabel: CAMPAIGN_TYPES[c.type].subtypes.find((s) => s.id === c.subtype)?.label ?? null,
    objective: c.objective,
    servingStatus: st.status,
    statusLabel: st.label,
    statusTone: st.tone,
    statusReasons: st.reasons.map((r) => ({ reason: r, label: CAMPAIGN_STATUS_REASON[r].label, explanation: CAMPAIGN_STATUS_REASON[r].explanation })),
    budget: b ? { id: b.id, amount: b.amount, totalAmount: b.totalAmount, period: b.period, shared: b.explicitlyShared, name: b.name, label: budgetLabel(b), limited: b.serving.limited, recommendedAmount: b.serving.recommendedAmount } : null,
    bidStrategyType: c.bidding.type,
    bidStrategyLabel: bidStrategyLabel(c.bidding),
    bidStrategyStatus: bs.status,
    bidStrategyStatusLabel: BID_STRATEGY_STATUS[bs.status].label,
    bidStrategyStatusDetail: BID_STRATEGY_STATUS[bs.status].detail,
    learningEndsAt: bs.learningEndsAt,
    targetCpa: c.bidding.targetCpa,
    targetRoas: c.bidding.targetRoas,
    portfolioId: c.bidding.portfolioId,
    startDate: c.startDate,
    endDate: c.endDate,
    optimizationScore: c.serving.optimizationScore,
    labelIds: c.labelIds,
    labels: c.labelIds.map((id) => state.google.labels[id]).filter(Boolean).map((l) => ({ id: l!.id, name: l!.name, backgroundColor: l!.backgroundColor })),
    experiment: c.experiment,
    adGroupCount: CAMPAIGN_TYPES[c.type].hasAssetGroups ? assetGroupsOf(state, c.id).length : adGroupsOf(state, c.id).length,
    updatedAt: c.updatedAt,
  };
}

function adRow(state: SimState, a: GoogleAd) {
  const st = adStatus(state, a.id);
  const g = state.google.adGroups[a.adGroupId];
  const c = state.google.campaigns[a.campaignId];
  let preview = "";
  let displayUrl = "";
  try {
    displayUrl = a.finalUrls[0] ? new URL(a.finalUrls[0]).hostname.replace(/^www\./, "") : "";
  } catch {
    displayUrl = "";
  }
  if (a.type === "RESPONSIVE_SEARCH_AD") {
    preview = a.headlines.slice(0, 3).map((h) => h.text).join(" | ");
    displayUrl = [displayUrl, a.path1, a.path2].filter(Boolean).join("/");
  } else if ("headlines" in a && Array.isArray(a.headlines)) preview = a.headlines.map((h) => h.text).slice(0, 2).join(" | ");
  else if ("headline" in a) preview = a.headline;
  else if (a.type === "DYNAMIC_SEARCH_AD") preview = a.description;
  return {
    id: a.id,
    campaignId: a.campaignId,
    campaignName: c?.name ?? "",
    adGroupId: a.adGroupId,
    adGroupName: g?.name ?? "",
    type: a.type,
    name: a.name,
    status: a.status,
    statusKey: st.key,
    statusLabel: st.label,
    statusExplanation: (AD_APPROVAL_STATUS as Record<string, { explanation: string }>)[st.key]?.explanation ?? "",
    adStrength: a.adStrength,
    adStrengthLabel: AD_STRENGTH_LABEL[a.adStrength],
    adStrengthActionItems: a.adStrengthActionItems,
    finalUrls: a.finalUrls,
    displayUrl,
    preview,
    policy: publicPolicy(a.policy, state.settings.coaching),
    labelIds: a.labelIds,
    replacedAdId: a.replacedAdId,
    createdAt: a.createdAt,
  };
}

function nestTree(nodes: GoogleListingGroup[]) {
  type Node = { id: string; type: GoogleListingGroup["type"]; dimension: GoogleListingGroup["dimension"]; label: string; cpcBid: number | null; children: Node[] };
  const byParent = new Map<string | null, GoogleListingGroup[]>();
  for (const n of nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const build = (n: GoogleListingGroup, parentLabel: string): Node => {
    const label = !n.dimension ? LISTING_GROUP_RULES.rootLabel : n.dimension.value === null ? LISTING_GROUP_RULES.everythingElseLabel(parentLabel) : n.dimension.value;
    return { id: n.id, type: n.type, dimension: n.dimension, label, cpcBid: n.cpcBid, children: (byParent.get(n.id) ?? []).map((k) => build(k, label)) };
  };
  const root = (byParent.get(null) ?? [])[0];
  return root ? build(root, "") : null;
}

const sizeLabel = (n: number) => (n < 1000 ? USER_LIST_RULES.smallSizeLabel : n < 1_000_000 ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}K` : `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`);

function productStatusOf(p: MerchantProduct): MerchantProductStatus {
  return p.status.shoppingAds;
}

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

const zCid = z.object({ customerId: z.string().min(1) });

export const googleCommandQueries = [
  defineQuery({
    name: "google.customer.get",
    description: "Google Ads account (customer) settings: name, time zone, auto-tagging, tracking, account settings, billing setup, access, verification, Google tag, linked accounts, onboarding. Returns null if the ad account isn't a Google account.",
    schema: zCid,
    handler(state, p) {
      const c = customerView(state, p.customerId);
      if (!c) return null;
      const acct = state.accounts[p.customerId]!;
      return { ...c, account: { name: acct.name, status: acct.status, balance: acct.balance, amountSpent: acct.amountSpent, spendCap: acct.spendCap, brandId: acct.brandId }, policyHold: policyDeliveryBlocked(state, p.customerId) };
    },
  }),
  defineQuery({
    name: "google.customers.list",
    description: "All Google Ads accounts in the workspace (account picker).",
    schema: z.object({}),
    handler(state) {
      return Object.values(state.accounts)
        .filter((a) => a.platform === "google")
        .map((a) => {
          const c = customerView(state, a.id)!;
          return { id: a.id, name: c.descriptiveName, status: c.status, accountStatus: a.status, balance: a.balance, amountSpent: a.amountSpent, optimizationScore: c.optimizationScore, campaigns: Object.values(state.google.campaigns).filter((x) => x.customerId === a.id && x.status !== "REMOVED").length, unreadAlerts: c.alerts.filter((x) => !x.dismissed).length };
        });
    },
  }),
  defineQuery({
    name: "google.campaigns.list",
    description: "Campaigns table rows with Status column (primary status + reasons), budget, bid strategy type and status, optimization score, labels. Filters: statusFilter (ALL_ENABLED / ALL_BUT_REMOVED / ALL), type, labelId, nameContains.",
    schema: zCid.extend({ statusFilter: zStatusFilter, type: z.string().optional(), labelId: z.string().optional(), nameContains: z.string().optional(), includeDrafts: z.boolean().default(true) }),
    handler(state, p) {
      return Object.values(state.google.campaigns)
        .filter((c) => c.customerId === p.customerId && passes(c.status, p.statusFilter) && (!p.type || c.type === p.type) && (!p.labelId || c.labelIds.includes(p.labelId)) && (!p.nameContains || c.name.toLowerCase().includes(p.nameContains.toLowerCase())) && (p.includeDrafts || !c.isDraft))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => campaignRow(state, c));
    },
  }),
  defineQuery({
    name: "google.campaign.get",
    description: "Everything about one campaign for the settings editor: settings, budget, bidding, targeting criteria (locations with names, languages, devices, ad schedule, audiences, demographics, content), negative keywords, attached lists, campaign assets, ad groups / asset groups, experiment, status.",
    schema: z.object({ campaignId: z.string().min(1) }),
    handler(state, p) {
      const c = state.google.campaigns[p.campaignId];
      if (!c) return null;
      const crit = Object.values(state.google.campaignCriteria).filter((x) => x.campaignId === c.id && x.status !== "REMOVED");
      const t = (k: string) => crit.filter((x) => x.target.kind === k);
      return {
        campaign: c,
        row: campaignRow(state, c),
        budget: state.google.budgets[c.budgetId] ?? null,
        portfolio: c.bidding.portfolioId ? (state.google.biddingStrategies[c.bidding.portfolioId] ?? null) : null,
        targeting: {
          locations: [...t("LOCATION"), ...t("PROXIMITY")].map((x) => ({ criterionId: x.id, negative: x.negative, bidModifier: x.bidModifier, target: x.target, name: x.target.kind === "LOCATION" ? geoName(x.target.geoTargetConstantId) : x.target.kind === "PROXIMITY" ? `${x.target.radius} ${x.target.radiusUnits === "MILES" ? "mi" : "km"} around ${x.target.address ?? `${x.target.lat}, ${x.target.lng}`}` : "" })),
          languages: t("LANGUAGE").map((x) => (x.target.kind === "LANGUAGE" ? { criterionId: x.id, id: x.target.languageConstantId, name: langName(x.target.languageConstantId) } : null)).filter(Boolean),
          devices: t("DEVICE").map((x) => ({ criterionId: x.id, device: x.target.kind === "DEVICE" ? x.target.device : null, bidModifier: x.bidModifier })),
          adSchedule: t("AD_SCHEDULE").map((x) => ({ criterionId: x.id, ...x.target, bidModifier: x.bidModifier })),
          audiences: [...t("AUDIENCE_SEGMENT"), ...t("AUDIENCE")].map((x) => ({ criterionId: x.id, negative: x.negative, target: x.target, bidModifier: x.bidModifier })),
          demographics: crit.filter((x) => ["AGE_RANGE", "GENDER", "PARENTAL_STATUS", "INCOME_RANGE"].includes(x.target.kind)).map((x) => ({ criterionId: x.id, negative: x.negative, target: x.target, bidModifier: x.bidModifier })),
          content: crit.filter((x) => ["PLACEMENT", "YOUTUBE_CHANNEL", "YOUTUBE_VIDEO", "TOPIC"].includes(x.target.kind)).map((x) => ({ criterionId: x.id, negative: x.negative, target: x.target })),
        },
        negativeKeywords: t("KEYWORD").filter((x) => x.negative).map((x) => (x.target.kind === "KEYWORD" ? { id: x.id, text: x.target.text, matchType: x.target.matchType, formatted: formatKeyword(x.target.text, x.target.matchType) } : null)).filter(Boolean),
        sharedSets: c.sharedSetIds.map((id) => state.google.sharedSets[id]).filter(Boolean),
        assets: assetLinksOf(state, "CAMPAIGN", c.id).map((l) => ({ link: l, asset: state.google.assets[l.assetId] ?? null })),
        adGroups: adGroupsOf(state, c.id, true).map((g) => ({ id: g.id, name: g.name, status: g.status, type: g.type, statusLabel: adGroupStatus(state, g).label })),
        assetGroups: assetGroupsOf(state, c.id, true).map((g) => ({ id: g.id, name: g.name, status: g.status, adStrength: g.adStrength, statusLabel: assetGroupStatus(state, g).label })),
        experiment: c.experiment ? (state.google.experiments[c.experiment.experimentId] ?? null) : null,
        typeSpec: { label: CAMPAIGN_TYPES[c.type].label, notice: CAMPAIGN_TYPES[c.type].notice },
      };
    },
  }),
  defineQuery({
    name: "google.adGroups.list",
    description: "Ad groups table rows with status (Eligible, Paused, Incomplete, Campaign paused...), default bids, targets, ad rotation, audience setting. Filters: campaignId, statusFilter.",
    schema: zCid.extend({ campaignId: z.string().optional(), statusFilter: zStatusFilter }),
    handler(state, p) {
      return Object.values(state.google.adGroups)
        .filter((g) => g.customerId === p.customerId && (!p.campaignId || g.campaignId === p.campaignId) && passes(g.status, p.statusFilter))
        .map((g) => {
          const st = adGroupStatus(state, g);
          const c = state.google.campaigns[g.campaignId];
          return { ...g, campaignName: c?.name ?? "", campaignType: c?.type ?? null, statusKey: st.key, statusLabel: st.label, statusExplanation: st.explanation, adCount: adsOf(state, g.id).length, keywordCount: keywordsOf(state, g.id).length };
        });
    },
  }),
  defineQuery({
    name: "google.ads.list",
    description: "Ads table rows: type, status (Eligible, Under review, Disapproved, Eligible (limited), Not eligible...), policy details, Ad Strength with action items, final URL, preview text. Filters: campaignId, adGroupId, type, statusFilter.",
    schema: zCid.extend({ campaignId: z.string().optional(), adGroupId: z.string().optional(), type: z.string().optional(), statusFilter: zStatusFilter }),
    handler(state, p) {
      return Object.values(state.google.ads)
        .filter((a) => a.customerId === p.customerId && (!p.campaignId || a.campaignId === p.campaignId) && (!p.adGroupId || a.adGroupId === p.adGroupId) && (!p.type || a.type === p.type) && passes(a.status, p.statusFilter))
        .map((a) => adRow(state, a));
    },
  }),
  defineQuery({
    name: "google.ad.get",
    description: "One ad with all fields, status, policy details (findings with help links) and Ad Strength — for the ad editor and 'View policy details'.",
    schema: z.object({ adId: z.string().min(1) }),
    handler(state, p) {
      const a = state.google.ads[p.adId];
      if (!a) return null;
      const { policy: _policy, ...rest } = a;
      void _policy;
      return { ad: rest, row: adRow(state, a) };
    },
  }),
  defineQuery({
    name: "google.keywords.list",
    description: "Search keywords table: keyword (with match type notation), match type, status (Eligible, Eligible (limited) reasons, Not eligible, Paused, Removed, Disapproved), max CPC (keyword or ad group default), final URL, Quality Score and components as last computed. Filters: campaignId, adGroupId, matchType, statusFilter.",
    schema: zCid.extend({ campaignId: z.string().optional(), adGroupId: z.string().optional(), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]).optional(), statusFilter: zStatusFilter }),
    handler(state, p) {
      return Object.values(state.google.adGroupCriteria)
        .filter((k) => k.customerId === p.customerId && !k.negative && k.target.kind === "KEYWORD" && (!p.campaignId || k.campaignId === p.campaignId) && (!p.adGroupId || k.adGroupId === p.adGroupId) && passes(k.status, p.statusFilter) && (!p.matchType || (k.target.kind === "KEYWORD" && k.target.matchType === p.matchType)))
        .map((k) => {
          const t = k.target as { text: string; matchType: "BROAD" | "PHRASE" | "EXACT" };
          const st = keywordStatus(state, k.id);
          const g = state.google.adGroups[k.adGroupId];
          return {
            id: k.id,
            campaignId: k.campaignId,
            campaignName: state.google.campaigns[k.campaignId]?.name ?? "",
            adGroupId: k.adGroupId,
            adGroupName: g?.name ?? "",
            text: t.text,
            matchType: t.matchType,
            formatted: formatKeyword(t.text, t.matchType),
            status: k.status,
            statusKey: st,
            statusLabel: KEYWORD_STATUS[st].label,
            statusGroup: KEYWORD_STATUS[st].group,
            statusExplanation: KEYWORD_STATUS[st].explanation,
            cpcBid: k.cpcBid,
            effectiveCpcBid: k.cpcBid ?? g?.cpcBid ?? null,
            finalUrls: k.finalUrls,
            quality: k.quality,
            policy: publicPolicy(k.policy, state.settings.coaching),
            source: k.source,
            labelIds: k.labelIds,
          };
        });
    },
  }),
  defineQuery({
    name: "google.negativeKeywords.list",
    description: "Negative keywords at every level that applies: ad group, campaign, negative keyword lists attached to the campaign, and account-level. Filters: campaignId, adGroupId, level.",
    schema: zCid.extend({ campaignId: z.string().optional(), adGroupId: z.string().optional(), level: z.enum(["AD_GROUP", "CAMPAIGN", "LIST", "ACCOUNT"]).optional() }),
    handler(state, p) {
      const out: Array<Record<string, unknown>> = [];
      const groups = p.adGroupId ? [state.google.adGroups[p.adGroupId]].filter(Boolean) : Object.values(state.google.adGroups).filter((g) => g.customerId === p.customerId && g.status !== "REMOVED" && (!p.campaignId || g.campaignId === p.campaignId));
      const seen = new Set<string>();
      for (const g of groups) for (const n of negativesFor(state, g!.id)) {
        const key = `${n.level}:${n.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...n, formatted: formatKeyword(n.text, n.matchType), campaignId: g!.campaignId, adGroupId: n.level === "AD_GROUP" ? g!.id : null, listName: n.listId ? state.google.sharedSets[n.listId]?.name : undefined });
      }
      for (const cc of Object.values(state.google.campaignCriteria)) {
        if (cc.customerId !== p.customerId || !cc.negative || cc.target.kind !== "KEYWORD" || (p.campaignId && cc.campaignId !== p.campaignId) || seen.has(`CAMPAIGN:${cc.id}`)) continue;
        seen.add(`CAMPAIGN:${cc.id}`);
        out.push({ id: cc.id, text: cc.target.text, matchType: cc.target.matchType, level: "CAMPAIGN", formatted: formatKeyword(cc.target.text, cc.target.matchType), campaignId: cc.campaignId, adGroupId: null });
      }
      const acctSet = customerView(state, p.customerId)?.accountNegativeKeywordSetId;
      if (acctSet && !p.campaignId && !p.adGroupId)
        for (const sc of Object.values(state.google.sharedCriteria)) if (sc.sharedSetId === acctSet && sc.target.kind === "KEYWORD" && !seen.has(`ACCOUNT:${sc.id}`)) out.push({ id: sc.id, text: sc.target.text, matchType: sc.target.matchType, level: "ACCOUNT", formatted: formatKeyword(sc.target.text, sc.target.matchType), campaignId: null, adGroupId: null });
      return out.filter((r) => !p.level || r.level === p.level);
    },
  }),
  defineQuery({
    name: "google.sharedSets.list",
    description: "Shared library lists (negative keyword lists, placement exclusion lists, brand lists, account-level negatives) with members and the campaigns they're applied to.",
    schema: zCid.extend({ type: z.enum(["NEGATIVE_KEYWORDS", "ACCOUNT_LEVEL_NEGATIVE_KEYWORDS", "NEGATIVE_PLACEMENTS", "ACCOUNT_LEVEL_NEGATIVE_PLACEMENTS", "BRAND_LIST", "WEBPAGE_LIST"]).optional(), includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.sharedSets)
        .filter((s) => s.customerId === p.customerId && (!p.type || s.type === p.type) && (p.includeRemoved || s.status !== "REMOVED"))
        .map((s) => ({
          ...s,
          members: Object.values(state.google.sharedCriteria)
            .filter((m) => m.sharedSetId === s.id)
            .map((m) => ({ id: m.id, target: m.target, formatted: m.target.kind === "KEYWORD" ? formatKeyword(m.target.text, m.target.matchType) : m.target.kind === "BRAND" ? m.target.brandName : m.target.kind === "PLACEMENT" ? m.target.url : m.target.kind === "YOUTUBE_CHANNEL" ? m.target.channelId : m.target.url })),
          campaigns: Object.values(state.google.campaigns).filter((c) => c.sharedSetIds.includes(s.id) && c.status !== "REMOVED").map((c) => ({ id: c.id, name: c.name })),
        }));
    },
  }),
  defineQuery({
    name: "google.budgets.list",
    description: "Budgets with the campaigns using them, label ('$50.00/day', '$1,500.00 total'), and delivery's pacing outputs (spent today/month/total, limited, recommended budget). sharedOnly for Shared library > Shared budgets.",
    schema: zCid.extend({ sharedOnly: z.boolean().default(false), includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.budgets)
        .filter((b) => b.customerId === p.customerId && (!p.sharedOnly || b.explicitlyShared) && (p.includeRemoved || b.status !== "REMOVED"))
        .map((b) => ({ ...b, label: budgetLabel(b), campaigns: campaignsUsingBudget(state, b.id).map((c) => ({ id: c.id, name: c.name, status: c.status, bidStrategyLabel: bidStrategyLabel(c.bidding) })) }));
    },
  }),
  defineQuery({
    name: "google.bidStrategies.list",
    description: "Portfolio bid strategies (Shared library > Bid strategies) with type label, targets, status (Learning, Limited, Misconfigured...) and campaigns using each.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.biddingStrategies)
        .filter((s) => s.customerId === p.customerId && (p.includeRemoved || s.status !== "REMOVED"))
        .map((s) => ({ ...s, typeLabel: bidStrategyLabel({ ...s.settings, portfolioId: null }), statusLabel: BID_STRATEGY_STATUS[s.serving.status].label, statusDetail: BID_STRATEGY_STATUS[s.serving.status].detail, campaigns: campaignsUsingPortfolio(state, s.id).map((c) => ({ id: c.id, name: c.name })) }));
    },
  }),
  defineQuery({
    name: "google.assets.list",
    description: "Asset library / Assets table: assets with type label, source (Advertiser, Automatically created), approval status (Approved, Approved (limited), Disapproved, Under review), and where they're linked. Filters: type, level, ownerId (customer/campaign/ad group/asset group id).",
    schema: zCid.extend({ type: z.string().optional(), level: z.enum(["CUSTOMER", "CAMPAIGN", "AD_GROUP", "ASSET_GROUP"]).optional(), ownerId: z.string().optional(), includeUnlinked: z.boolean().default(true) }),
    handler(state, p) {
      const links = Object.values(state.google.assetLinks).filter((l) => l.customerId === p.customerId && l.status !== "REMOVED" && (!p.level || l.level === p.level) && (!p.ownerId || l.ownerId === p.ownerId));
      const byAsset = new Map<string, typeof links>();
      for (const l of links) byAsset.set(l.assetId, [...(byAsset.get(l.assetId) ?? []), l]);
      const ownerName = (l: (typeof links)[number]) =>
        l.level === "CUSTOMER" ? "Account" : l.level === "CAMPAIGN" ? (state.google.campaigns[l.ownerId]?.name ?? "") : l.level === "AD_GROUP" ? (state.google.adGroups[l.ownerId]?.name ?? "") : (state.google.assetGroups[l.ownerId]?.name ?? "");
      return Object.values(state.google.assets)
        .filter((a) => a.customerId === p.customerId && (!p.type || a.type === p.type) && (byAsset.has(a.id) || (p.includeUnlinked && !p.level && !p.ownerId)))
        .map((a) => {
          const appr = assetApproval(a.policy);
          return { ...a, policy: publicPolicy(a.policy, state.settings.coaching), typeLabel: ASSET_TYPES[a.type]?.label ?? a.type.charAt(0) + a.type.slice(1).toLowerCase().replace(/_/g, " "), sourceLabel: ASSET_SOURCE_LABELS[a.source], approvalKey: appr.key, approvalLabel: appr.label, links: (byAsset.get(a.id) ?? []).map((l) => ({ ...l, ownerName: ownerName(l) })) };
        });
    },
  }),
  defineQuery({
    name: "google.assetGroups.list",
    description: "Asset groups table: status, Ad Strength with action items, asset counts, final URL, search theme and audience signal counts. Filter: campaignId.",
    schema: zCid.extend({ campaignId: z.string().optional(), statusFilter: zStatusFilter }),
    handler(state, p) {
      return Object.values(state.google.assetGroups)
        .filter((g) => g.customerId === p.customerId && (!p.campaignId || g.campaignId === p.campaignId) && passes(g.status, p.statusFilter))
        .map((g) => {
          const st = assetGroupStatus(state, g);
          return { ...g, campaignName: state.google.campaigns[g.campaignId]?.name ?? "", statusKey: st.key, statusLabel: st.label, adStrengthLabel: AD_STRENGTH_LABEL[g.adStrength], counts: assetGroupCounts(state, g.id) };
        });
    },
  }),
  defineQuery({
    name: "google.assetGroup.get",
    description: "One asset group for the editor: assets by field type (with approval status and performance label), search themes, audience signal, listing group tree, counts and Ad Strength.",
    schema: z.object({ assetGroupId: z.string().min(1) }),
    handler(state, p) {
      const g = state.google.assetGroups[p.assetGroupId];
      if (!g) return null;
      const links = assetLinksOf(state, "ASSET_GROUP", g.id);
      const assets: Record<string, unknown[]> = {};
      for (const l of links) {
        const a = state.google.assets[l.assetId];
        if (!a) continue;
        (assets[l.fieldType] ??= []).push({ linkId: l.id, assetId: a.id, data: a.data, name: a.name, status: l.status, performanceLabel: l.performanceLabel, approval: assetApproval(a.policy).label, policy: publicPolicy(a.policy, state.settings.coaching) });
      }
      const signals = signalsOf(state, g.id);
      const audience = signals.find((s) => s.signal.kind === "AUDIENCE");
      return {
        assetGroup: g,
        status: assetGroupStatus(state, g),
        adStrengthLabel: AD_STRENGTH_LABEL[g.adStrength],
        assets,
        counts: assetGroupCounts(state, g.id),
        searchThemes: signals.filter((s) => s.signal.kind === "SEARCH_THEME").map((s) => ({ id: s.id, text: s.signal.kind === "SEARCH_THEME" ? s.signal.text : "", approvalStatus: s.approvalStatus })),
        audienceSignal: audience && audience.signal.kind === "AUDIENCE" ? (state.google.audiences[audience.signal.audienceId] ?? null) : null,
        listingGroups: nestTree(listingGroupsOf(state, "ASSET_GROUP", g.id)),
      };
    },
  }),
  defineQuery({
    name: "google.listingGroups.get",
    description: "Listing group tree (PMax listing group filters or Shopping product groups) as a nested tree with 'All products' / 'Everything else' labels and bids.",
    schema: z.object({ ownerKind: z.enum(["ASSET_GROUP", "AD_GROUP"]), ownerId: z.string().min(1) }),
    handler(state, p) {
      return nestTree(listingGroupsOf(state, p.ownerKind, p.ownerId));
    },
  }),
  defineQuery({
    name: "google.audiences.list",
    description: "Saved audiences (Audience manager > Audiences) with where they're used.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.audiences)
        .filter((a) => a.customerId === p.customerId && (p.includeRemoved || a.status !== "REMOVED"))
        .map((a) => ({ ...a, usedByAssetGroups: Object.values(state.google.assetGroupSignals).filter((s) => s.signal.kind === "AUDIENCE" && s.signal.audienceId === a.id).map((s) => s.assetGroupId) }));
    },
  }),
  defineQuery({
    name: "google.userLists.list",
    description: "Your data segments with type, membership duration, size columns ('<1K', '4.2K') for Search, YouTube, Display and Gmail, eligibility (Search/YouTube need 1,000 active users, Display 100), and Customer Match upload details.",
    schema: zCid,
    handler(state, p) {
      return Object.values(state.google.userLists)
        .filter((u) => u.customerId === p.customerId)
        .map((u) => ({ ...u, sizeLabels: { search: sizeLabel(u.sizeForSearch), display: sizeLabel(u.sizeForDisplay), youtube: sizeLabel(u.sizeForYouTube), gmail: sizeLabel(u.sizeForGmail) }, eligibleForSearch: u.sizeForSearch >= USER_LIST_RULES.minActiveUsersSearch, eligibleForDisplay: u.sizeForDisplay >= USER_LIST_RULES.minActiveUsersDisplay }));
    },
  }),
  defineQuery({
    name: "google.customSegments.list",
    description: "Custom segments.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.customSegments).filter((s) => s.customerId === p.customerId && (p.includeRemoved || s.status !== "REMOVED"));
    },
  }),
  defineQuery({
    name: "google.audienceSegments.browse",
    description: "Search or browse Google's audience segments (affinity, in-market, life events, detailed demographics) like the audience picker's Search / Browse tabs.",
    schema: z.object({ query: z.string().optional(), type: z.enum(["AFFINITY", "IN_MARKET", "LIFE_EVENT", "DETAILED_DEMOGRAPHIC"]).optional() }),
    handler(_state, p) {
      const q = p.query?.toLowerCase().trim();
      const groupLabel = { AFFINITY: "What their interests and habits are", IN_MARKET: "What they are actively researching or planning", LIFE_EVENT: "What they are actively researching or planning", DETAILED_DEMOGRAPHIC: "Who they are" } as const;
      return AUDIENCE_SEGMENTS.filter((s) => (!p.type || s.type === p.type) && (!q || s.path.join(" ").toLowerCase().includes(q))).map((s) => ({ ...s, name: s.path[s.path.length - 1], group: groupLabel[s.type], sizeLabel: sizeLabel(s.sizeUs) }));
    },
  }),
  defineQuery({
    name: "google.conversionActions.list",
    description: "Goals > Conversions > Summary rows: conversion action name, goal (category × origin), source, primary/secondary, counting, windows, attribution model, tracking status (Recording conversions, Unverified, No recent conversions, Inactive...), tag snippet label.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.conversionActions)
        .filter((a) => a.customerId === p.customerId && (p.includeRemoved || a.status !== "REMOVED"))
        .map((a) => ({ ...a, goalLabel: `${CONVERSION_CATEGORIES[a.category].goal} (${CONVERSION_ORIGINS[a.origin]})`, categoryLabel: CONVERSION_CATEGORIES[a.category].action, sourceLabel: CONVERSION_SOURCES[a.source].label, optimization: a.primaryForGoal ? "Primary action" : "Secondary action", trackingStatusLabel: CONVERSION_TRACKING_STATUS[a.trackingStatus].label, trackingStatusExplanation: CONVERSION_TRACKING_STATUS[a.trackingStatus].explanation }));
    },
  }),
  defineQuery({
    name: "google.goals.summary",
    description: "Goals > Summary: goals grouped by category × origin with their conversion actions, whether each is an account-default goal, the number of primary actions, and custom goals.",
    schema: zCid,
    handler(state, p) {
      const c = customerView(state, p.customerId);
      if (!c) return null;
      const actions = Object.values(state.google.conversionActions).filter((a) => a.customerId === p.customerId && a.status !== "REMOVED");
      const keys = new Map<string, { category: string; origin: string }>();
      for (const a of actions) keys.set(`${a.category}:${a.origin}`, { category: a.category, origin: a.origin });
      for (const g of c.conversionGoals) keys.set(`${g.category}:${g.origin}`, g);
      return {
        goals: [...keys.values()].map((k) => {
          const acts = actions.filter((a) => a.category === k.category && a.origin === k.origin);
          const def = c.conversionGoals.find((g) => g.category === k.category && g.origin === k.origin);
          return { category: k.category, origin: k.origin, label: `${CONVERSION_CATEGORIES[k.category as keyof typeof CONVERSION_CATEGORIES].goal} (${CONVERSION_ORIGINS[k.origin as keyof typeof CONVERSION_ORIGINS]})`, accountDefault: def?.biddable ?? false, primaryActions: acts.filter((a) => a.primaryForGoal).length, actions: acts.map((a) => ({ id: a.id, name: a.name, primary: a.primaryForGoal, trackingStatus: a.trackingStatus })), group: CONVERSION_CATEGORIES[k.category as keyof typeof CONVERSION_CATEGORIES].group };
        }),
        customGoals: Object.values(state.google.customConversionGoals).filter((g) => g.customerId === p.customerId && g.status !== "REMOVED"),
        tag: c.googleTag,
        enhancedConversions: c.settings.enhancedConversions,
        consentMode: c.settings.consentMode,
      };
    },
  }),
  defineQuery({
    name: "google.labels.list",
    description: "Labels with how many campaigns, ad groups, ads and keywords use each.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      const count = (o: Record<string, { labelIds: string[] }>, id: string) => Object.values(o).filter((x) => x.labelIds.includes(id)).length;
      return Object.values(state.google.labels)
        .filter((l) => l.customerId === p.customerId && (p.includeRemoved || l.status !== "REMOVED"))
        .map((l) => ({ ...l, usage: { campaigns: count(state.google.campaigns, l.id), adGroups: count(state.google.adGroups, l.id), ads: count(state.google.ads, l.id), keywords: count(state.google.adGroupCriteria, l.id) } }));
    },
  }),
  defineQuery({
    name: "google.experiments.list",
    description: "Experiments table: name, type, status (Draft, Scheduled, Running, Ended, Applied, Converted), base and trial campaigns, split, dates, goals and the latest result summary.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.experiments)
        .filter((e) => e.customerId === p.customerId && (p.includeRemoved || e.status !== "REMOVED"))
        .map((e) => ({ ...e, statusLabel: EXPERIMENT_STATUS[e.status].label, statusExplanation: EXPERIMENT_STATUS[e.status].explanation, baseCampaignName: state.google.campaigns[e.baseCampaignId]?.name ?? "", trialCampaignName: e.trialCampaignId ? (state.google.campaigns[e.trialCampaignId]?.name ?? "") : null }));
    },
  }),
  defineQuery({
    name: "google.billing.summary",
    description: "Billing > Summary: payment setting, payment method, payment threshold, unbilled cost, paper-money balance, amount spent, promotions, billing issue banner, payments profile.",
    schema: zCid,
    handler(state, p) {
      const c = customerView(state, p.customerId);
      const acct = state.accounts[p.customerId];
      if (!c || !acct) return null;
      const b = c.billing;
      const lastAuto = [...b.transactions].reverse().find((t) => t.kind === "AUTOMATIC_PAYMENT");
      return {
        setup: b.setup,
        setupLabel: b.setup === "AUTOMATIC" ? "Automatic payments" : b.setup === "MANUAL" ? "Manual payments" : "Monthly invoicing",
        paymentMethod: b.paymentMethod,
        paymentThreshold: b.paymentThreshold,
        unbilledCost: b.unbilledCost,
        balance: acct.balance,
        amountSpent: acct.amountSpent,
        accountStatus: acct.status,
        spendCap: acct.spendCap,
        promotions: b.promotions,
        issue: b.issue,
        lastPaymentAt: lastAuto?.at ?? null,
        paymentsProfile: { name: b.paymentsProfileName, id: b.paymentsProfileId, accountId: b.paymentsAccountId },
        advertiserVerification: c.advertiserVerification,
      };
    },
  }),
  defineQuery({
    name: "google.billing.transactions",
    description: "Billing > Transactions, newest first: costs, automatic and manual payments, promotional credits, adjustments.",
    schema: zCid.extend({ limit: z.number().int().positive().max(1000).default(100), kind: z.string().optional() }),
    handler(state, p) {
      const c = customerView(state, p.customerId);
      if (!c) return [];
      return [...c.billing.transactions].filter((t) => !p.kind || t.kind === p.kind).reverse().slice(0, p.limit);
    },
  }),
  defineQuery({
    name: "google.access.list",
    description: "Admin > Access and security: users (email, access level, status), manager accounts and the 2-Step Verification requirement.",
    schema: zCid,
    handler(state, p) {
      return customerView(state, p.customerId)?.access ?? null;
    },
  }),
  defineQuery({
    name: "google.changeHistory",
    description: "Change history, newest first: date and time, user, client (Google Ads web, API, Recommendations...), campaign, ad group, resource, changes (old -> new summary). Filters: from/to dates, campaignId, adGroupId, resourceType, clientType, operation.",
    schema: zCid.extend({ from: z.string().optional(), to: z.string().optional(), campaignId: z.string().optional(), adGroupId: z.string().optional(), resourceType: z.string().optional(), clientType: z.string().optional(), operation: z.enum(["CREATE", "UPDATE", "REMOVE"]).optional(), limit: z.number().int().positive().max(5000).default(200) }),
    handler(state, p) {
      const out = [];
      for (let i = state.google.changeHistory.length - 1; i >= 0 && out.length < p.limit; i--) {
        const e = state.google.changeHistory[i]!;
        const d = accountDate(state, e.customerId, e.at);
        if (e.customerId !== p.customerId || (p.from && d < p.from) || (p.to && d > p.to) || (p.campaignId && e.campaignId !== p.campaignId) || (p.adGroupId && e.adGroupId !== p.adGroupId) || (p.resourceType && e.resourceType !== p.resourceType) || (p.clientType && e.clientType !== p.clientType) || (p.operation && e.operation !== p.operation)) continue;
        out.push({ ...e, campaignName: e.campaignId ? (state.google.campaigns[e.campaignId]?.name ?? null) : null, adGroupName: e.adGroupId ? (state.google.adGroups[e.adGroupId]?.name ?? null) : null });
      }
      return out;
    },
  }),
  defineQuery({
    name: "google.policy.issues",
    description: "Policy manager > Issues: disapproved and limited ads, assets and keywords with policy names, explanations, evidence, help links and appeal status; appeal history; account-level holds and advertiser verification.",
    schema: zCid.extend({ includeLimited: z.boolean().default(true) }),
    handler(state, p) {
      const issues: Array<Record<string, unknown>> = [];
      const want = (pol: GooglePolicySummary | null) => !!pol && pol.reviewStatus !== "REVIEW_IN_PROGRESS" && (pol.approvalStatus === "DISAPPROVED" || (p.includeLimited && (pol.approvalStatus === "APPROVED_LIMITED" || pol.approvalStatus === "AREA_OF_INTEREST_ONLY")));
      for (const a of Object.values(state.google.ads)) if (a.customerId === p.customerId && a.status !== "REMOVED" && want(a.policy)) issues.push({ entity: "ad", id: a.id, campaignId: a.campaignId, adGroupId: a.adGroupId, name: adRow(state, a).preview, policy: publicPolicy(a.policy, state.settings.coaching) });
      for (const a of Object.values(state.google.assets)) if (a.customerId === p.customerId && want(a.policy)) issues.push({ entity: "asset", id: a.id, type: a.type, name: a.data.type === "TEXT" ? a.data.text : a.data.type === "SITELINK" ? a.data.linkText : a.data.type === "CALLOUT" ? a.data.calloutText : (a.name ?? a.type), policy: publicPolicy(a.policy, state.settings.coaching) });
      for (const k of Object.values(state.google.adGroupCriteria)) if (k.customerId === p.customerId && k.status !== "REMOVED" && want(k.policy)) issues.push({ entity: "keyword", id: k.id, campaignId: k.campaignId, adGroupId: k.adGroupId, name: k.target.kind === "KEYWORD" ? formatKeyword(k.target.text, k.target.matchType) : k.id, policy: publicPolicy(k.policy, state.settings.coaching) });
      const c = customerView(state, p.customerId);
      return {
        issues,
        appeals: listAppeals(state, { accountId: p.customerId, platform: "google" }).map((a) => ({ id: a.id, ref: a.ref, submittedAt: a.submittedAt, status: a.status, resolveAt: a.status === "resolved" ? a.resolveAt : null, decision: a.status === "resolved" ? a.resolution.decision : null, message: a.status === "resolved" ? a.resolution.message : null })),
        accountHold: policyDeliveryBlocked(state, p.customerId),
        advertiserVerification: c?.advertiserVerification ?? null,
      };
    },
  }),
  defineQuery({
    name: "google.status.explain",
    description: "Status column hover bubble: for a campaign, ad group, ad, keyword, asset group, conversion action or Merchant Center product (key), returns the status label, tone and explanations of every reason.",
    schema: z.object({ entity: z.enum(["campaign", "adGroup", "ad", "keyword", "assetGroup", "conversionAction", "product"]), id: z.string().min(1) }),
    handler(state, p) {
      switch (p.entity) {
        case "campaign": {
          const c = state.google.campaigns[p.id];
          if (!c) return null;
          const st = campaignPrimaryStatus(state, p.id);
          return { label: st.label, tone: st.tone, primary: st.status, explanation: CAMPAIGN_PRIMARY_STATUS[st.status].explanation, reasons: st.reasons.map((r) => ({ reason: r, label: CAMPAIGN_STATUS_REASON[r].label, explanation: CAMPAIGN_STATUS_REASON[r].explanation })), bidStrategy: { status: c.serving.bidStrategy.status, ...BID_STRATEGY_STATUS[c.serving.bidStrategy.status], learningEndsAt: c.serving.bidStrategy.learningEndsAt }, blockers: c.serving.blockers };
        }
        case "adGroup": {
          const g = state.google.adGroups[p.id];
          if (!g) return null;
          const st = adGroupStatus(state, g);
          return { label: st.label, tone: AD_GROUP_STATUS[st.key].tone, explanation: st.explanation, reasons: [] };
        }
        case "ad": {
          const a = state.google.ads[p.id];
          if (!a) return null;
          const st = adStatus(state, p.id);
          const spec = (AD_APPROVAL_STATUS as Record<string, { label: string; tone: string; explanation: string }>)[st.key];
          return { label: st.label, tone: spec?.tone ?? "grey", explanation: spec?.explanation ?? "", policy: publicPolicy(a.policy, state.settings.coaching) };
        }
        case "keyword": {
          const k = state.google.adGroupCriteria[p.id];
          if (!k) return null;
          const st = keywordStatus(state, p.id);
          return { label: KEYWORD_STATUS[st].label, tone: KEYWORD_STATUS[st].tone, group: KEYWORD_STATUS[st].group, explanation: KEYWORD_STATUS[st].explanation, quality: k.quality, policy: publicPolicy(k.policy, state.settings.coaching) };
        }
        case "assetGroup": {
          const g = state.google.assetGroups[p.id];
          if (!g) return null;
          const st = assetGroupStatus(state, g);
          return { label: st.label, key: st.key, adStrength: AD_STRENGTH_LABEL[g.adStrength], actionItems: g.adStrengthActionItems };
        }
        case "conversionAction": {
          const a = state.google.conversionActions[p.id];
          if (!a) return null;
          return { label: CONVERSION_TRACKING_STATUS[a.trackingStatus].label, tone: CONVERSION_TRACKING_STATUS[a.trackingStatus].tone, explanation: CONVERSION_TRACKING_STATUS[a.trackingStatus].explanation, lastConversionAt: a.lastConversionAt };
        }
        case "product": {
          const prod = state.google.merchant.products[p.id];
          if (!prod) return null;
          const s = productStatusOf(prod);
          return { label: MERCHANT_PRODUCT_STATUS[s].label, tone: MERCHANT_PRODUCT_STATUS[s].tone, explanation: MERCHANT_PRODUCT_STATUS[s].explanation, status: prod.status, issues: prod.issues };
        }
      }
    },
  }),
  defineQuery({
    name: "google.adStrength.preview",
    description: "Live Ad Strength meter for editors: pass an RSA draft {headlines, descriptions} (+ keywords or adGroupId to check keyword inclusion), or PMax assetGroupCounts. Returns rating (Incomplete, Poor, Average, Good, Excellent), action items and score.",
    schema: z.object({
      ad: z.object({ headlines: z.array(zTextItem), descriptions: z.array(zTextItem) }).optional(),
      keywords: z.array(z.string()).optional(),
      adGroupId: z.string().optional(),
      assetGroupCounts: z.object({ headlines: z.number(), longHeadlines: z.number(), descriptions: z.number(), businessName: z.boolean(), landscapeImages: z.number(), squareImages: z.number(), portraitImages: z.number(), logos: z.number(), videos: z.number(), searchThemes: z.number(), hasAudienceSignal: z.boolean() }).optional(),
    }),
    handler(state, p) {
      if (p.assetGroupCounts) {
        const r = pmaxAdStrength(p.assetGroupCounts);
        return { ...r, label: AD_STRENGTH_LABEL[r.strength] };
      }
      if (!p.ad) return { strength: "INCOMPLETE", label: AD_STRENGTH_LABEL.INCOMPLETE, actionItems: ["Add more headlines"], score: 0 };
      const norm = (t: z.infer<typeof zTextItem>) => (typeof t === "string" ? { text: t, pinnedField: null } : { text: t.text, pinnedField: (t.pinnedField ?? null) as never });
      const kws = p.keywords ?? (p.adGroupId ? keywordsOf(state, p.adGroupId).filter((k) => k.status === "ENABLED").map((k) => (k.target.kind === "KEYWORD" ? k.target.text : "")) : []);
      const r = rsaAdStrength({ headlines: p.ad.headlines.map(norm), descriptions: p.ad.descriptions.map(norm) }, kws);
      return { ...r, label: AD_STRENGTH_LABEL[r.strength] };
    },
  }),
  defineQuery({
    name: "google.ad.preview",
    description: "Ad preview: example combinations of a responsive search ad as Google could show them (pins respected: pinned assets only appear in their position; H1, H2 and D1 always show), with the display URL (domain/path1/path2). Pass adId, or an ad draft {headlines, descriptions, finalUrl, path1, path2}.",
    schema: z.object({ adId: z.string().optional(), ad: z.object({ headlines: z.array(zTextItem), descriptions: z.array(zTextItem), finalUrl: z.string().optional(), path1: z.string().nullable().optional(), path2: z.string().nullable().optional() }).optional(), combinations: z.number().int().min(1).max(20).default(5), keyword: z.string().optional() }),
    handler(state, p) {
      let headlines: Array<{ text: string; pinnedField: string | null }>;
      let descriptions: Array<{ text: string; pinnedField: string | null }>;
      let finalUrl = "";
      let path1: string | null = null;
      let path2: string | null = null;
      if (p.adId) {
        const a = state.google.ads[p.adId];
        if (!a || a.type !== "RESPONSIVE_SEARCH_AD") return null;
        headlines = a.headlines;
        descriptions = a.descriptions;
        finalUrl = a.finalUrls[0] ?? "";
        path1 = a.path1;
        path2 = a.path2;
      } else if (p.ad) {
        const norm = (t: z.infer<typeof zTextItem>) => (typeof t === "string" ? { text: t, pinnedField: null } : { text: t.text, pinnedField: t.pinnedField ?? null });
        headlines = p.ad.headlines.map(norm);
        descriptions = p.ad.descriptions.map(norm);
        finalUrl = p.ad.finalUrl ?? "";
        path1 = p.ad.path1 ?? null;
        path2 = p.ad.path2 ?? null;
      } else return null;
      const insert = (t: string) => t.replace(/\{(?:keyword|KeyWord|Keyword|KEYWord|KEYWORD):([^}]*)\}/g, (_m, def: string) => (p.keyword && p.keyword.length <= 30 ? p.keyword.replace(/\b\w/g, (c) => c.toUpperCase()) : def)).replace(/\{LOCATION\([^)]*\):?([^}]*)\}/g, "$1");
      let host = "";
      try {
        host = finalUrl ? new URL(finalUrl).hostname.replace(/^www\./, "") : "";
      } catch {
        host = "";
      }
      const pick = (list: Array<{ text: string; pinnedField: string | null }>, pos: string, i: number, used: Set<string>) => {
        const pinned = list.filter((x) => x.pinnedField === pos);
        const pool = pinned.length ? pinned : list.filter((x) => !x.pinnedField && !used.has(x.text));
        if (!pool.length) return null;
        const chosen = pool[i % pool.length]!;
        used.add(chosen.text);
        return insert(chosen.text);
      };
      const out = [];
      for (let i = 0; i < p.combinations; i++) {
        const usedH = new Set<string>();
        const usedD = new Set<string>();
        const h = ["HEADLINE_1", "HEADLINE_2", "HEADLINE_3"].map((pos, j) => pick(headlines, pos, i + j * 2, usedH)).filter((x): x is string => !!x);
        const d = ["DESCRIPTION_1", "DESCRIPTION_2"].map((pos, j) => pick(descriptions, pos, i + j, usedD)).filter((x): x is string => !!x);
        out.push({ headline: h.slice(0, i % 2 === 0 ? 3 : 2).join(" | "), description: d.slice(0, i % 3 === 0 ? 1 : 2).join(" "), displayUrl: [host, path1, path2].filter(Boolean).join("/"), sponsored: "Sponsored" });
      }
      return { combinations: out, note: "Ad previews are examples. Google tests combinations and may not show every asset." };
    },
  }),
  defineQuery({
    name: "google.alerts.list",
    description: "Google Ads notifications (the bell): ad disapprovals, budget limits, payment issues, Merchant Center link requests and issues, conversion tracking problems. Newest first.",
    schema: zCid.extend({ includeDismissed: z.boolean().default(false) }),
    handler(state, p) {
      const c = customerView(state, p.customerId);
      return (c?.alerts ?? []).filter((a) => p.includeDismissed || !a.dismissed);
    },
  }),
  defineQuery({
    name: "google.recommendations.forEntity",
    description: "Active recommendations for one campaign or ad group with spec copy (title, description, apply label, category). Full Recommendations page and optimization score come from delivery's google.recommendations.list.",
    schema: zCid.extend({ campaignId: z.string().optional(), adGroupId: z.string().optional() }),
    handler(state, p) {
      return Object.values(state.google.recommendations)
        .filter((r) => r.customerId === p.customerId && r.status === "ACTIVE" && (!p.campaignId || r.campaignId === p.campaignId) && (!p.adGroupId || r.adGroupId === p.adGroupId))
        .map((r) => ({ ...r, spec: RECOMMENDATION_TYPES[r.type] }));
    },
  }),
  defineQuery({
    name: "google.merchant.accounts.list",
    description: "Merchant Center (simulated) accounts, optionally only those linked to (or with pending requests for) a Google Ads customer.",
    schema: z.object({ customerId: z.string().optional() }),
    handler(state, p) {
      return Object.values(state.google.merchant.accounts)
        .filter((a) => !p.customerId || a.linkedCustomerIds.includes(p.customerId) || a.pendingLinkCustomerIds.includes(p.customerId))
        .map((a) => ({ ...a, linkStatus: p.customerId ? (a.linkedCustomerIds.includes(p.customerId) ? "LINKED" : "PENDING") : null, products: Object.values(state.google.merchant.products).filter((x) => x.merchantId === a.id).length }));
    },
  }),
  defineQuery({
    name: "google.merchant.account.get",
    description: "Merchant Center Overview: account, website verification, business info, programs, linked Google Ads accounts, account issues, review request, and product status counts.",
    schema: z.object({ merchantId: z.string().min(1) }),
    handler(state, p) {
      const a = state.google.merchant.accounts[p.merchantId];
      if (!a) return null;
      const products = Object.values(state.google.merchant.products).filter((x) => x.merchantId === a.id);
      const counts: Record<string, number> = { APPROVED: 0, LIMITED: 0, NOT_APPROVED: 0, UNDER_REVIEW: 0, PROCESSING: 0 };
      for (const x of products) counts[productStatusOf(x)]!++;
      return { account: a, productCounts: counts, totalProducts: products.length, dataSources: Object.values(state.google.merchant.dataSources).filter((d) => d.merchantId === a.id).length };
    },
  }),
  defineQuery({
    name: "google.merchant.products.list",
    description: "Products > All products (or Needs attention): rows with title, id, price, availability, status per destination (Approved, Limited, Not approved, Under review), and issues. Filters: status, needsAttention, issueCode, query (title/id), dataSourceId; paging with offset/limit.",
    schema: z.object({ merchantId: z.string().min(1), status: z.enum(["APPROVED", "LIMITED", "NOT_APPROVED", "UNDER_REVIEW", "PROCESSING"]).optional(), needsAttention: z.boolean().default(false), issueCode: z.string().optional(), query: z.string().optional(), dataSourceId: z.string().optional(), offset: z.number().int().min(0).default(0), limit: z.number().int().positive().max(1000).default(100) }),
    handler(state, p) {
      const q = p.query?.toLowerCase();
      const all = Object.values(state.google.merchant.products).filter(
        (x) =>
          x.merchantId === p.merchantId &&
          (!p.status || productStatusOf(x) === p.status) &&
          (!p.needsAttention || x.issues.some((i) => i.severity !== "NOT_IMPACTED")) &&
          (!p.issueCode || x.issues.some((i) => i.code === p.issueCode)) &&
          (!q || x.title.toLowerCase().includes(q) || x.offerId.toLowerCase().includes(q)) &&
          (!p.dataSourceId || x.dataSourceId === p.dataSourceId),
      );
      const groups = new Map<string, { code: string; title: string; severity: string; count: number; documentationUrl: string }>();
      for (const x of all) for (const i of x.issues) if (i.severity !== "NOT_IMPACTED") {
        const g = groups.get(i.code) ?? { code: i.code, title: i.title, severity: i.severity, count: 0, documentationUrl: i.documentationUrl };
        g.count++;
        groups.set(i.code, g);
      }
      return {
        total: all.length,
        rows: all.slice(p.offset, p.offset + p.limit).map((x) => ({ ...x, statusLabel: MERCHANT_PRODUCT_STATUS[productStatusOf(x)].label })),
        issueGroups: [...groups.values()].sort((a, b) => b.count - a.count),
      };
    },
  }),
  defineQuery({
    name: "google.merchant.product.get",
    description: "One Merchant Center product (by key 'merchantId:feedLabel:offerId') with all attributes, statuses and issues.",
    schema: z.object({ key: z.string().min(1) }),
    handler(state, p) {
      const x = state.google.merchant.products[p.key];
      return x ? { ...x, statusLabel: MERCHANT_PRODUCT_STATUS[productStatusOf(x)].label } : null;
    },
  }),
  defineQuery({
    name: "google.merchant.dataSources.list",
    description: "Settings > Data sources: product sources with type, input method, feed label, last processing status, item and issue counts.",
    schema: z.object({ merchantId: z.string().min(1) }),
    handler(state, p) {
      return Object.values(state.google.merchant.dataSources).filter((d) => d.merchantId === p.merchantId);
    },
  }),
  defineQuery({
    name: "google.merchant.diagnostics",
    description: "Merchant Center diagnostics: product counts by status and destination, item issues ranked by affected products (with severity and help link), account issues, and expiring products.",
    schema: z.object({ merchantId: z.string().min(1) }),
    handler(state, p) {
      const a = state.google.merchant.accounts[p.merchantId];
      if (!a) return null;
      const products = Object.values(state.google.merchant.products).filter((x) => x.merchantId === a.id);
      const by = (dest: "shoppingAds" | "freeListings") => {
        const out: Record<string, number> = { APPROVED: 0, LIMITED: 0, NOT_APPROVED: 0, UNDER_REVIEW: 0, PROCESSING: 0 };
        for (const x of products) out[x.status[dest]]!++;
        return out;
      };
      const issues = new Map<string, { code: string; title: string; severity: string; attribute: string | null; affected: number; documentationUrl: string; detail: string }>();
      for (const x of products) for (const i of x.issues) {
        const g = issues.get(i.code) ?? { code: i.code, title: i.title, severity: i.severity, attribute: i.attribute, affected: 0, documentationUrl: i.documentationUrl, detail: i.detail };
        g.affected++;
        issues.set(i.code, g);
      }
      const soon = new Date(new Date(state.now).getTime() + 3 * 86_400_000).toISOString();
      return { status: a.status, shoppingAds: by("shoppingAds"), freeListings: by("freeListings"), itemIssues: [...issues.values()].sort((x, y) => (x.severity === y.severity ? y.affected - x.affected : x.severity === "DISAPPROVED" ? -1 : 1)), accountIssues: a.accountIssues, expiringSoon: products.filter((x) => x.expiresAt <= soon).length, reviewRequest: a.reviewRequest };
    },
  }),
  defineQuery({
    name: "google.keywordPlans.list",
    description: "Saved Keyword Planner plans.",
    schema: zCid.extend({ includeRemoved: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.google.keywordPlans).filter((k) => k.customerId === p.customerId && (p.includeRemoved || k.status !== "REMOVED"));
    },
  }),
];

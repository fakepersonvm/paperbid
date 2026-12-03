// OWNER: meta commands team. Structural / read queries owned by the commands team
// (docs/platforms/meta.md, Part 4.1). Pure reads: never mutate state.
import { z } from "zod";
import { defineQuery, fail, type Ctx, type QueryDef, type SimState } from "../../core/types.ts";
import { MINIMUM_BUDGETS } from "../spec/bidding.ts";
import type { MetaAd, MetaAdSet, MetaCampaign, MetaLevel, MetaCreativeSpec, MetaMediaRef } from "../types.ts";
import {
  adSetsOf,
  adsOf,
  attributedValue,
  bidStrategyLabel,
  computeDeliveryStatus,
  draftsOf,
  formatAudienceRange,
  formatMoney,
  levelOf,
  resolveBudget,
  searchDetailedTargeting,
  searchLocations,
  withDraft,
  LEVEL_LABEL,
  significantEdits,
} from "../model.ts";
import { attributionSettingLabel } from "../spec/attribution.ts";
import { OBJECTIVES, PERFORMANCE_GOALS, CONVERSION_LOCATION_LABELS } from "../spec/objectives.ts";
import { META_DELIVERY_STATUSES } from "../spec/statuses.ts";
import { META_PLACEMENT_POSITIONS, PLACEMENTS } from "../spec/placements.ts";
import { CTA_LABELS, TEXT_LIMITS } from "../spec/creative.ts";
import { DETAILED_TARGETING_OPTIONS } from "../spec/targeting.ts";
import { COLUMN_PRESETS } from "../spec/reporting.ts";
import { AD_LIBRARY, LEAD_STAGES } from "../spec/tools.ts";
import { CUSTOM_AUDIENCE_SOURCE_INFO } from "../spec/audiences.ts";
import { validateBatch, rawEntity, type Item } from "./core.ts";
import { adWarnings, adSetWarnings, campaignWarnings } from "./validate.ts";
import { productSetItems } from "./catalogs.ts";
import { hostOf, zCreative, zIdentity } from "./shared.ts";
import { estimateTargetingSize } from "./audience-size.ts";
import { accountDate, accountZone } from "../../core/clock.ts";
import { localDateOf, UTC_ZONE } from "../../core/time.ts";

const zId = z.string().min(1);
const qctx = (state: SimState) => ({ actor: "user", now: state.now, rng: null, nextId: () => 0, notify() {}, ref() {} }) as unknown as Ctx;

// ---------------------------------------------------------------------------------------------
// Change descriptions ("Budget: $20.00 -> $40.00")
// ---------------------------------------------------------------------------------------------

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  status: "Status",
  objective: "Objective",
  budget: "Budget",
  bidStrategy: "Bid strategy",
  bidAmount: "Cost per result goal / bid cap",
  roasGoal: "ROAS goal",
  spendCap: "Campaign spending limit",
  advantageCampaignBudget: "Advantage+ campaign budget",
  advantagePlusSetup: "Advantage+ campaign setup",
  specialAdCategories: "Special ad categories",
  budgetSchedules: "Budget scheduling",
  schedule: "Schedule",
  conversionLocation: "Conversion location",
  performanceGoal: "Performance goal",
  conversionEvent: "Conversion event",
  audience: "Audience",
  placements: "Placements",
  attribution: "Attribution setting",
  dayparting: "Ad scheduling",
  frequencyCap: "Frequency cap",
  spendLimits: "Ad set spend limits",
  billingEvent: "When you get charged",
  identity: "Identity",
  creative: "Ad creative",
  tracking: "Tracking",
  pageId: "Facebook Page",
  catalogId: "Catalog",
  productSetId: "Product set",
};

function fmtValue(key: string, v: unknown, tz: string = UTC_ZONE): string {
  if (v === null || v === undefined) return "None";
  if (key === "budget" && typeof v === "object") {
    const b = v as { type: string; amount: number };
    return `${formatMoney(b.amount)} ${b.type === "DAILY" ? "daily" : "lifetime"}`;
  }
  if ((key === "bidAmount" || key === "spendCap") && typeof v === "number") return formatMoney(v);
  if (key === "roasGoal" && typeof v === "number") return `${Math.round(v * 10000) / 100}%`;
  if (key === "objective" && typeof v === "string") return OBJECTIVES[v as keyof typeof OBJECTIVES]?.label ?? v;
  if (key === "performanceGoal" && typeof v === "string") return PERFORMANCE_GOALS[v as keyof typeof PERFORMANCE_GOALS]?.label ?? v;
  if (key === "conversionLocation" && typeof v === "string") return CONVERSION_LOCATION_LABELS[v as keyof typeof CONVERSION_LOCATION_LABELS] ?? v;
  if (key === "bidStrategy" && typeof v === "string") return bidStrategyLabel(v as never, null);
  if (key === "status" && typeof v === "string") return v === "ACTIVE" ? "On" : v === "PAUSED" ? "Off" : v.charAt(0) + v.slice(1).toLowerCase();
  if (key === "attribution" && typeof v === "object") return attributionSettingLabel(v as never);
  if (key === "placements" && typeof v === "object") {
    const p = v as { mode: string; positions: string[] };
    return p.mode === "advantage" ? "Advantage+ placements" : `Manual placements (${p.positions.length})`;
  }
  if (key === "audience" && typeof v === "object") {
    const a = v as { advantageAudience: boolean; locations: { include: { name: string }[] }; ageMin: number; ageMax: number };
    return `${a.advantageAudience ? "Advantage+ audience" : "Original audience"}: ${a.locations.include.map((l) => l.name).join(", ") || "no locations"}, ${a.ageMin}-${a.ageMax === 65 ? "65+" : a.ageMax}`;
  }
  if (key === "schedule" && typeof v === "object") {
    const s = v as { startTime: string; endTime: string | null };
    return `${localDateOf(s.startTime, tz)} - ${s.endTime ? localDateOf(s.endTime, tz) : "Ongoing"}`;
  }
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (Array.isArray(v)) return v.length ? `${v.length} item${v.length === 1 ? "" : "s"}` : "None";
  if (typeof v === "object") return "Updated";
  return String(v);
}

export function describeChanges(before: Record<string, unknown>, changes: Record<string, unknown>, tz: string = UTC_ZONE): { field: string; label: string; from: string; to: string; text: string }[] {
  return Object.keys(changes)
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(changes[k]))
    .map((k) => {
      const label = FIELD_LABELS[k] ?? k;
      const from = fmtValue(k, before[k], tz);
      const to = fmtValue(k, changes[k], tz);
      return { field: k, label, from, to, text: from === "Updated" || to === "Updated" ? `${label} edited` : `${label}: ${from} -> ${to}` };
    });
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

function budgetDisplay(state: SimState, level: MetaLevel, e: MetaCampaign | MetaAdSet | MetaAd) {
  if (level === "ad") return null;
  if (level === "campaign") {
    const c = e as MetaCampaign;
    if (!c.advantageCampaignBudget || !c.budget) return { text: "Using ad set budget", level: "adset" as const, budget: null };
    return { text: `${formatMoney(c.budget.amount)} ${c.budget.type === "DAILY" ? "Daily" : "Lifetime"}`, level: "campaign" as const, budget: c.budget };
  }
  const s = e as MetaAdSet;
  const camp = state.meta.campaigns[s.campaignId];
  if (!camp) return null;
  const r = resolveBudget(withDraft(camp), s);
  if (r.level === "campaign") return { text: "Using campaign budget", level: "campaign" as const, budget: r.budget };
  return r.budget ? { text: `${formatMoney(r.budget.amount)} ${r.budget.type === "DAILY" ? "Daily" : "Lifetime"}`, level: "adset" as const, budget: r.budget } : { text: "No budget", level: "adset" as const, budget: null };
}

function row(state: SimState, level: MetaLevel, raw: MetaCampaign | MetaAdSet | MetaAd, withDrafts: boolean) {
  const e = withDrafts ? withDraft(raw as MetaCampaign) : raw;
  const ds = computeDeliveryStatus(state, level, raw.id);
  const campaign = level === "campaign" ? (e as MetaCampaign) : state.meta.campaigns[(raw as MetaAdSet).campaignId];
  const adSet = level === "ad" ? state.meta.adSets[(raw as MetaAd).adSetId] : level === "adset" ? (e as MetaAdSet) : undefined;
  let bid: string | null = null;
  let attribution: string | null = null;
  if (level === "adset" && campaign) {
    const s = e as MetaAdSet;
    const r = resolveBudget(withDraft(campaign), s);
    bid = bidStrategyLabel(r.bidStrategy, s.performanceGoal);
    attribution = PERFORMANCE_GOALS[s.performanceGoal].requiresConversionEvent ? attributionSettingLabel(s.attribution) : null;
  } else if (level === "campaign") {
    const c = e as MetaCampaign;
    bid = c.advantageCampaignBudget ? bidStrategyLabel(c.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP", null) : "Using ad set bid strategy";
  }
  return {
    level,
    entity: e,
    deliveryStatus: ds,
    hasDraft: raw.draft !== null || raw.publishedAt === null,
    isNew: raw.publishedAt === null,
    campaignName: campaign?.name ?? null,
    adSetName: level === "ad" ? (adSet?.name ?? null) : null,
    budget: budgetDisplay(state, level, e),
    bidStrategy: bid,
    attributionSetting: attribution,
    learning: level === "adset" ? (e as MetaAdSet).learning : null,
    childCount: level === "campaign" ? adSetsOf(state, raw.id).length : level === "adset" ? adsOf(state, raw.id).length : 0,
  };
}

function entitiesOfLevel(state: SimState, accountId: string, level: MetaLevel): (MetaCampaign | MetaAdSet | MetaAd)[] {
  const src = level === "campaign" ? state.meta.campaigns : level === "adset" ? state.meta.adSets : state.meta.ads;
  return Object.values(src).filter((e) => e.accountId === accountId);
}

// ---------------------------------------------------------------------------------------------
// Ad preview
// ---------------------------------------------------------------------------------------------

const GROUP_OF = (pos: string) => PLACEMENTS[pos as keyof typeof PLACEMENTS]?.group ?? "feeds";

function mediaInfo(state: SimState, ref: MetaMediaRef | undefined) {
  if (!ref) return null;
  if (ref.kind === "image") {
    const img = state.meta.images[ref.id];
    return img ? { kind: "image" as const, id: ref.id, src: img.src, width: img.width, height: img.height, crop: null as unknown } : null;
  }
  const v = state.meta.videos[ref.id];
  return v ? { kind: "video" as const, id: ref.id, src: v.src, thumbnailSrc: v.thumbnailSrc, width: v.width, height: v.height, durationSec: v.durationSec, status: v.status, crop: null as unknown } : null;
}

export function buildAdPreview(state: SimState, creative: MetaCreativeSpec, identity: { pageId: string | null; instagramAccountId: string | null }, placement: string) {
  const info = PLACEMENTS[placement as keyof typeof PLACEMENTS] ?? PLACEMENTS["facebook:feed"];
  const page = identity.pageId ? state.meta.pages[identity.pageId] : undefined;
  const ig = identity.instagramAccountId ? state.meta.instagramAccounts[identity.instagramAccountId] : undefined;
  const isIg = info.platform === "instagram" || info.platform === "threads";
  const post = creative.existingPost ? state.meta.posts[creative.existingPost.postId] : undefined;
  const group = GROUP_OF(info.id) as keyof MetaCreativeSpec["placementCustomizations"];
  const custom = creative.placementCustomizations[group];
  const baseMedia = post?.media[0] ?? (creative.format === "CAROUSEL" ? creative.carousel?.cards[0]?.media : creative.media[0]);
  const ref = custom ?? baseMedia;
  const media = mediaInfo(state, ref);
  if (media && ref?.crops?.[info.aspectRatio as keyof NonNullable<MetaMediaRef["crops"]>]) media.crop = ref.crops[info.aspectRatio as keyof NonNullable<MetaMediaRef["crops"]>];
  const primary = post?.message ?? creative.primaryTexts.find((t) => t.trim()) ?? "";
  const vertical = info.group === "stories_status_reels";
  const limit = vertical ? 72 : TEXT_LIMITS.primaryText.recommended;
  const truncated = primary.length > limit;
  const kindOk = !media || (media.kind === "image" ? info.supportsImage : info.supportsVideo);
  return {
    placement: info.id,
    placementLabel: info.label,
    platform: info.platform,
    aspectRatio: info.aspectRatio,
    identity: { name: isIg ? (ig?.username ?? page?.name ?? "") : (page?.name ?? ""), avatar: isIg ? (ig?.profileImage ?? page?.profileImage ?? null) : (page?.profileImage ?? null), sponsoredLabel: "Sponsored" },
    primaryText: { full: primary, display: truncated ? `${primary.slice(0, limit).trimEnd()}...` : primary, truncated, seeMore: truncated ? (isIg ? "more" : "See more") : null },
    headline: creative.headlines.find((t) => t.trim()) ?? "",
    description: creative.descriptions.find((t) => t.trim()) ?? "",
    displayLink: creative.destination.displayLink ?? (creative.destination.url ? (hostOf(creative.destination.url)?.toUpperCase() ?? null) : null),
    callToAction: creative.callToAction === "NO_BUTTON" ? null : { type: creative.callToAction, label: CTA_LABELS[creative.callToAction] },
    format: creative.format,
    media,
    usesPlacementCustomization: !!custom,
    carousel: creative.format === "CAROUSEL" ? (creative.carousel?.cards.map((c) => ({ id: c.id, media: mediaInfo(state, c.media), headline: c.headline, description: c.description, url: c.url, callToAction: c.callToAction ? CTA_LABELS[c.callToAction] : null })) ?? []) : null,
    supported: kindOk && (creative.format !== "CAROUSEL" || info.supportsCarousel),
    warnings: [
      ...(truncated ? ["Primary text will be cut off in this placement."] : []),
      ...(media && vertical && media.height / media.width < 1.5 && !custom ? ["Media isn't 9:16. It may be cropped or shown with a background in this placement."] : []),
      ...(!kindOk ? [`${info.label} doesn't support this media type.`] : []),
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------------------------

function describeLog(state: SimState, l: SimState["log"][number]): string {
  const p = (l.payload ?? {}) as Record<string, unknown>;
  const name = (id: unknown) => {
    const lv = typeof id === "string" ? levelOf(state, id) : null;
    const e = lv ? rawEntity(state, lv, id as string) : undefined;
    return e ? `"${e.name}"` : "";
  };
  switch (l.type) {
    case "meta.campaign.create":
      return `Created campaign ${p.name ? `"${String(p.name)}"` : ""}`.trim();
    case "meta.adset.create":
      return `Created ad set ${p.name ? `"${String(p.name)}"` : ""}`.trim();
    case "meta.ad.create":
      return `Created ad ${p.name ? `"${String(p.name)}"` : ""}`.trim();
    case "meta.campaign.createWithChildren":
      return "Created campaign, ad set and ad";
    case "meta.campaign.update":
    case "meta.adset.update":
    case "meta.ad.update": {
      const ch = (p.changes ?? {}) as Record<string, unknown>;
      const parts = Object.keys(ch).filter((k) => ch[k] !== undefined).map((k) => (["name", "budget", "bidAmount", "status", "objective", "performanceGoal"].includes(k) ? `${FIELD_LABELS[k] ?? k} to ${fmtValue(k, ch[k])}` : (FIELD_LABELS[k] ?? k).toLowerCase()));
      const target = name(p.campaignId ?? p.adSetId ?? p.adId);
      return `${p.asDraft === true ? "Saved draft: changed" : "Changed"} ${parts.join(", ")}${target ? ` on ${target}` : ""}`;
    }
    case "meta.entities.setStatus":
      return `Turned ${p.status === "ACTIVE" ? "on" : "off"} ${(p.ids as string[] | undefined)?.length ?? 0} ${LEVEL_LABEL[p.level as MetaLevel] ?? "item"}(s)`;
    case "meta.entities.setBudget":
      return `Edited budgets of ${((p.updates as unknown[]) ?? (p.ids as unknown[]) ?? []).length} ${LEVEL_LABEL[p.level as MetaLevel] ?? "item"}(s)`;
    case "meta.entities.archive":
      return `Archived ${(p.ids as string[] | undefined)?.length ?? 0} ${LEVEL_LABEL[p.level as MetaLevel]}(s)`;
    case "meta.entities.delete":
      return `Deleted ${(p.ids as string[] | undefined)?.length ?? 0} ${LEVEL_LABEL[p.level as MetaLevel]}(s)`;
    case "meta.entities.duplicate":
      return `Duplicated ${LEVEL_LABEL[p.level as MetaLevel]} ${name(p.id)}`.trim();
    case "meta.entities.rename":
      return `Renamed ${LEVEL_LABEL[p.level as MetaLevel]} to "${String(p.name)}"`;
    case "meta.drafts.publish":
      return "Published changes";
    case "meta.drafts.discard":
      return "Discarded drafts";
    case "meta.ad.requestReview":
      return `Requested review of ad ${name(p.adId)}`.trim();
    case "meta.adAccount.setSpendingLimit":
      return p.action === "change" ? `Changed account spending limit to ${formatMoney(Number(p.amount))}` : p.action === "reset" ? "Reset account spending limit" : "Removed account spending limit";
    default:
      return l.type.replace(/^meta\./, "").replace(/\./g, " ").replace(/([A-Z])/g, " $1").toLowerCase();
  }
}

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

const statusFilter = z.array(z.enum(META_DELIVERY_STATUSES)).optional();

export const metaCommandQueries: QueryDef[] = [
  defineQuery({
    name: "meta.account.get",
    description: "Meta ad account: core account (balance, status, spending cap) plus Meta settings, Business portfolio, Pages, Instagram accounts, connected datasets and apps. settings is null before the account is bootstrapped.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      const account = state.accounts[p.accountId] ?? null;
      const settings = state.meta.accounts[p.accountId] ?? null;
      const business = settings ? (state.meta.businesses[settings.businessId] ?? null) : (Object.values(state.meta.businesses).find((b) => b.adAccountIds.includes(p.accountId)) ?? null);
      return {
        account,
        settings,
        business,
        pages: business ? business.pageIds.map((id) => state.meta.pages[id]).filter(Boolean) : [],
        instagramAccounts: business ? business.instagramAccountIds.map((id) => state.meta.instagramAccounts[id]).filter(Boolean) : [],
        datasets: Object.values(state.meta.datasets).filter((d) => d.accountIds.includes(p.accountId)),
        apps: business ? business.appIds.map((id) => state.meta.apps[id]).filter(Boolean) : [],
        draftCount: draftsOf(state, p.accountId).length,
      };
    },
  }),

  defineQuery({
    name: "meta.adAccount.minimumBudgets",
    description:
      "Minimum daily budgets for an ad account, shaped like the Marketing API GET /act_<id>/minimum_budgets: one row per currency with min_daily_budget_imp (billed on impressions), min_daily_budget_video_views, min_daily_budget_high_freq (clicks, likes, engagement) and min_daily_budget_low_freq (app installs), in the currency's minor units. Meta returns these per account and publishes no fixed amounts, so every amount here is a simulator value (simValues: true). Budget validation reads the account currency's row; a lifetime budget needs the daily minimum for each scheduled day. Pass currency to get one row.",
    schema: z.object({ accountId: zId, currency: z.string().length(3).optional().describe("ISO 4217 code, e.g. USD. Omit for every currency.") }),
    handler(state, p) {
      const account = state.accounts[p.accountId];
      if (!account || account.platform !== "meta") fail({ code: "not_found", title: "Ad account not found", message: `(#100) Ad account ${p.accountId} doesn't exist or you don't have access to it.`, field: "accountId", platformCode: 100 });
      const rows = p.currency ? MINIMUM_BUDGETS.filter((r) => r.currency === p.currency!.toUpperCase()) : [...MINIMUM_BUDGETS];
      return {
        accountId: p.accountId,
        accountCurrency: account.currency,
        simValues: true,
        note: "Simulator values. Meta sets minimum budgets per account, currency, objective and bid strategy and doesn't publish a fixed table.",
        data: rows.map((r) => ({ currency: r.currency, min_daily_budget_imp: r.min_daily_budget_imp, min_daily_budget_video_views: r.min_daily_budget_video_views, min_daily_budget_high_freq: r.min_daily_budget_high_freq, min_daily_budget_low_freq: r.min_daily_budget_low_freq })),
      };
    },
  }),

  defineQuery({
    name: "meta.entities.list",
    description:
      "Ads Manager table rows for campaigns, ad sets or ads: the entity (draft edits overlaid by default), Delivery column status (label, tone, detail, In draft), budget display, bid strategy and attribution labels, learning state and parent names. No metrics: join with meta.insights.",
    schema: z.object({
      accountId: zId,
      level: z.enum(["campaign", "adset", "ad"]),
      campaignIds: z.array(zId).optional(),
      adSetIds: z.array(zId).optional(),
      ids: z.array(zId).optional(),
      statuses: statusFilter,
      search: z.string().optional(),
      includeDeleted: z.boolean().default(false),
      includeArchived: z.boolean().default(false),
      withDrafts: z.boolean().default(true),
      sort: z.object({ by: z.enum(["name", "created", "updated", "delivery"]).default("created"), dir: z.enum(["asc", "desc"]).default("desc") }).optional(),
      limit: z.number().int().positive().max(5000).default(500),
    }),
    handler(state, p) {
      let list = entitiesOfLevel(state, p.accountId, p.level);
      if (!p.includeDeleted) list = list.filter((e) => e.status !== "DELETED");
      if (!p.includeArchived) list = list.filter((e) => e.status !== "ARCHIVED");
      if (p.ids) list = list.filter((e) => p.ids!.includes(e.id));
      if (p.campaignIds && p.level !== "campaign") list = list.filter((e) => p.campaignIds!.includes((e as MetaAdSet).campaignId));
      if (p.campaignIds && p.level === "campaign") list = list.filter((e) => p.campaignIds!.includes(e.id));
      if (p.adSetIds && p.level === "ad") list = list.filter((e) => p.adSetIds!.includes((e as MetaAd).adSetId));
      if (p.adSetIds && p.level === "adset") list = list.filter((e) => p.adSetIds!.includes(e.id));
      if (p.search) {
        const q = p.search.trim().toLowerCase();
        list = list.filter((e) => e.id === q || withDraft(e as MetaCampaign).name.toLowerCase().includes(q));
      }
      let rows = list.map((e) => row(state, p.level, e, p.withDrafts));
      if (p.statuses?.length) rows = rows.filter((r) => p.statuses!.includes(r.deliveryStatus!.status) || (p.statuses!.includes("in_draft") && r.hasDraft));
      const sort = p.sort ?? { by: "created", dir: "desc" };
      const key = (r: (typeof rows)[number]) => (sort.by === "name" ? r.entity.name.toLowerCase() : sort.by === "updated" ? r.entity.updatedAt : sort.by === "delivery" ? (r.deliveryStatus?.label ?? "") : r.entity.createdAt + r.entity.id);
      rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * (sort.dir === "asc" ? 1 : -1));
      return { rows: rows.slice(0, p.limit), total: rows.length };
    },
  }),

  defineQuery({
    name: "meta.entity.get",
    description: "One campaign, ad set or ad with draft overlay, raw published values, parents, child ids and Delivery status. Level is inferred when omitted.",
    schema: z.object({ level: z.enum(["campaign", "adset", "ad"]).optional(), id: zId }),
    handler(state, p) {
      const level = p.level ?? levelOf(state, p.id);
      if (!level) return null;
      const raw = rawEntity(state, level, p.id);
      if (!raw) return null;
      const campaign = level === "campaign" ? (raw as MetaCampaign) : state.meta.campaigns[(raw as MetaAdSet).campaignId];
      const adSet = level === "ad" ? state.meta.adSets[(raw as MetaAd).adSetId] : undefined;
      return {
        level,
        entity: withDraft(raw as MetaCampaign),
        published: raw.publishedAt ? raw : null,
        draft: raw.draft,
        deliveryStatus: computeDeliveryStatus(state, level, p.id),
        campaign: level !== "campaign" && campaign ? { id: campaign.id, name: campaign.name, objective: campaign.objective, advantageCampaignBudget: campaign.advantageCampaignBudget } : null,
        adSet: adSet ? { id: adSet.id, name: adSet.name, conversionLocation: adSet.conversionLocation, performanceGoal: adSet.performanceGoal } : null,
        children: level === "campaign" ? adSetsOf(state, p.id).map((s) => s.id) : level === "adset" ? adsOf(state, p.id).map((a) => a.id) : [],
        pendingChanges: raw.draft ? describeChanges(raw as unknown as Record<string, unknown>, raw.draft.changes as Record<string, unknown>, accountZone(state, raw.accountId)) : [],
      };
    },
  }),

  defineQuery({
    name: "meta.drafts.list",
    description: "Everything unpublished in an ad account (the publish bar count and the 'Review and publish' dialog): new drafts and published items with edits, each with a human list of changes like 'Budget: $20.00 -> $40.00' and whether the edit will restart learning.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      const items = draftsOf(state, p.accountId).map((d) => {
        const e = rawEntity(state, d.level, d.id)!;
        const ch = (e.draft?.changes ?? {}) as Record<string, unknown>;
        const sig = d.isNew ? [] : significantEdits(d.level, e, ch);
        return {
          level: d.level,
          id: d.id,
          isNew: d.isNew,
          name: withDraft(e as MetaCampaign).name,
          changes: d.isNew ? [{ field: "*", label: "New", from: "", to: "", text: `New ${LEVEL_LABEL[d.level]}` }] : describeChanges(e as unknown as Record<string, unknown>, ch, accountZone(state, p.accountId)),
          significantEdits: sig,
          updatedAt: e.draft?.updatedAt ?? e.updatedAt,
        };
      });
      return { count: items.length, items };
    },
  }),

  defineQuery({
    name: "meta.drafts.validate",
    description: "Run the publish validation on drafts without publishing: {ok, items: [{level, id, name, errors, warnings}]}. Warnings cover recommended text lengths, learning-phase resets, low budgets vs cost goals, missing 9:16 media and more.",
    schema: z.object({ accountId: zId, ids: z.array(zId).optional() }),
    handler(state, p) {
      let drafts = draftsOf(state, p.accountId);
      if (p.ids) drafts = drafts.filter((d) => p.ids!.includes(d.id));
      const items: Item[] = drafts.map((d) => ({ level: d.level, id: d.id, changes: { ...((rawEntity(state, d.level, d.id)!.draft?.changes as Record<string, unknown>) ?? {}) } }));
      const ctx = qctx(state);
      const failures = items.length ? validateBatch(state, ctx, items, false) : [];
      const settings = state.meta.accounts[p.accountId];
      const accountErrors = settings && settings.billing.paymentMethods.length === 0 ? [{ code: "no_payment_method", message: "Add a payment method to your ad account before you publish your ads.", title: "Add a payment method", field: "paymentMethod" }] : [];
      const out = drafts.map((d) => {
        const raw = rawEntity(state, d.level, d.id)!;
        const eff = withDraft(raw as MetaCampaign) as unknown as MetaCampaign & MetaAdSet & MetaAd;
        const ch = (raw.draft?.changes ?? {}) as Record<string, unknown>;
        const sig = d.isNew ? [] : significantEdits(d.level, raw, ch);
        let warnings: { message: string; field?: string }[] = [];
        if (d.level === "campaign") warnings = campaignWarnings(eff, raw.publishedAt ? (raw as MetaCampaign) : null, sig, adSetsOf(state, raw.id).length);
        else if (d.level === "adset") warnings = adSetWarnings(eff, withDraft(state.meta.campaigns[eff.campaignId]!), raw.publishedAt ? (raw as MetaAdSet) : null, sig);
        else {
          const s = state.meta.adSets[eff.adSetId];
          if (s) warnings = adWarnings(eff, withDraft(s), state);
          if (!d.isNew && (ch.creative || ch.identity)) warnings.push({ message: "This edit will send your ad to review again and restart the learning phase for its ad set.", field: "creative" });
        }
        return { level: d.level, id: d.id, name: eff.name, errors: failures.find((f) => f.id === d.id)?.errors ?? [], warnings };
      });
      return { ok: failures.length === 0 && accountErrors.length === 0 && drafts.length > 0, accountErrors, items: out };
    },
  }),

  defineQuery({
    name: "meta.adPreview",
    description: "Resolved ad preview for a placement (default facebook:feed): Page/Instagram identity, primary text with truncation ('See more'), headline, description, display link, CTA label, the media for the placement (placement customization or crop), carousel cards and warnings. Pass adId (draft overlay applied) or creative + identity.",
    schema: z.object({ adId: zId.optional(), creative: zCreative.optional(), identity: zIdentity.optional(), placement: z.enum(META_PLACEMENT_POSITIONS).default("facebook:feed"), allPlacements: z.boolean().default(false) }),
    handler(state, p) {
      let creative: MetaCreativeSpec;
      let identity: { pageId: string | null; instagramAccountId: string | null };
      if (p.adId) {
        const ad = state.meta.ads[p.adId];
        if (!ad) return null;
        const e = withDraft(ad);
        creative = e.creative;
        identity = e.identity;
      } else {
        const base: MetaCreativeSpec = {
          format: "SINGLE_IMAGE", media: [], primaryTexts: [""], headlines: [""], descriptions: [""], callToAction: "LEARN_MORE",
          destination: { type: "WEBSITE", url: null, displayLink: null, deepLink: null, phoneNumber: null, leadFormId: null, appId: null, messageTemplate: null, instantExperienceId: null },
          carousel: null, collection: null, catalog: null, existingPost: null, placementCustomizations: {}, enhancements: {}, multiAdvertiserAds: true, partnership: null, translations: {},
        };
        creative = { ...base, ...(p.creative as Partial<MetaCreativeSpec>), destination: { ...base.destination, ...(p.creative?.destination ?? {}) } } as MetaCreativeSpec;
        identity = { pageId: p.identity?.pageId ?? null, instagramAccountId: p.identity?.instagramAccountId ?? null };
      }
      if (p.allPlacements) return { previews: META_PLACEMENT_POSITIONS.map((pos) => buildAdPreview(state, creative, identity, pos)) };
      return buildAdPreview(state, creative, identity, p.placement);
    },
  }),

  defineQuery({
    name: "meta.audiences.list",
    description: "Custom and lookalike audiences in an ad account with size display ('1.2M - 1.4M', 'Below 1,000'), availability ('Populating', 'Ready', 'Too small') and the ad sets using each.",
    schema: z.object({ accountId: zId, type: z.enum(["custom", "lookalike"]).optional(), search: z.string().optional() }),
    handler(state, p) {
      return Object.values(state.meta.customAudiences)
        .filter((a) => a.accountId === p.accountId && a.status !== "deleted" && (!p.type || a.type === p.type) && (!p.search || a.name.toLowerCase().includes(p.search.toLowerCase())))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((a) => audienceRow(state, a.id));
    },
  }),

  defineQuery({
    name: "meta.audience.get",
    description: "One custom or lookalike audience with size display, availability, source details and the ad sets using it.",
    schema: z.object({ audienceId: zId }),
    handler(state, p) {
      return state.meta.customAudiences[p.audienceId] ? audienceRow(state, p.audienceId) : null;
    },
  }),

  defineQuery({
    name: "meta.savedAudiences.list",
    description: "Saved audiences in an ad account with size display.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      return Object.values(state.meta.savedAudiences)
        .filter((s) => s.accountId === p.accountId)
        .map((s) => ({ ...s, sizeDisplay: s.size ? formatAudienceRange(s.size.lower, s.size.upper) : null }));
    },
  }),

  defineQuery({
    name: "meta.targeting.search",
    description: "Search detailed targeting (interests, behaviors, demographics) with paths like 'Interests > Fitness and wellness > Running' and size ranges. Empty q returns a browse tree. specialAdCategory: true limits results to options allowed for special ad categories.",
    schema: z.object({ q: z.string().default(""), type: z.enum(["interests", "behaviors", "demographics"]).optional(), specialAdCategory: z.boolean().default(false), limit: z.number().int().positive().max(200).default(25) }),
    handler(_state, p) {
      const results = searchDetailedTargeting(p.q, { specialAdCategory: p.specialAdCategory, limit: 500 })
        .filter((o) => !p.type || o.type === p.type)
        .slice(0, p.limit)
        .map((o) => ({ id: o.id, name: o.name, type: o.type, path: o.path, size: formatAudienceRange(Math.round(o.sizeUS * 0.85), Math.round(o.sizeUS * 1.0)) }));
      if (p.q.trim()) return { results };
      const tree: Record<string, Record<string, { id: string; name: string }[]>> = {};
      for (const o of DETAILED_TARGETING_OPTIONS) {
        if (p.type && o.type !== p.type) continue;
        if (p.specialAdCategory && !o.allowedInSpecialAdCategories) continue;
        const top = o.path[0]!;
        const sub = o.path[1] ?? top;
        ((tree[top] ??= {})[sub] ??= []).push({ id: o.id, name: o.name });
      }
      return { results, tree };
    },
  }),

  defineQuery({
    name: "meta.targeting.suggestions",
    description: "Detailed targeting suggestions related to the selected options (same category or brand vertical), like Ads Manager's 'Suggestions'.",
    schema: z.object({ accountId: zId.optional(), selected: z.array(zId).default([]), limit: z.number().int().positive().max(50).default(10) }),
    handler(state, p) {
      const sel = DETAILED_TARGETING_OPTIONS.filter((o) => p.selected.includes(o.id));
      const brand = p.accountId ? state.brands[state.accounts[p.accountId]?.brandId ?? ""] : undefined;
      const vertical = brand?.vertical;
      const score = (o: (typeof DETAILED_TARGETING_OPTIONS)[number]) => {
        let s = 0;
        for (const x of sel) {
          if (x.path.join(">") === o.path.join(">")) s += 3;
          else if (x.path[1] && x.path[1] === o.path[1]) s += 1.5;
          if (x.verticals?.some((v) => o.verticals?.includes(v))) s += 1;
        }
        if (vertical && o.verticals?.some((v) => vertical.includes(v) || v.includes(vertical))) s += 1;
        return s;
      };
      return DETAILED_TARGETING_OPTIONS.filter((o) => !p.selected.includes(o.id))
        .map((o) => ({ o, s: score(o) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || b.o.sizeUS - a.o.sizeUS)
        .slice(0, p.limit)
        .map(({ o }) => ({ id: o.id, name: o.name, type: o.type, path: o.path, size: formatAudienceRange(Math.round(o.sizeUS * 0.85), o.sizeUS) }));
    },
  }),

  defineQuery({
    name: "meta.locations.search",
    description: "Search locations (countries, US states, cities) for audience targeting.",
    schema: z.object({ q: z.string(), limit: z.number().int().positive().max(100).default(20) }),
    handler(_state, p) {
      const zip = /^\d{5}$/.test(p.q.trim()) ? [{ key: `zip:${p.q.trim()}`, name: p.q.trim(), type: "zip", countryCode: "US" }] : [];
      return [...zip, ...searchLocations(p.q, p.limit).map((l) => ({ key: l.key, name: l.name, type: l.type, countryCode: l.countryCode, eu: !!l.eu }))];
    },
  }),

  defineQuery({
    name: "meta.audience.estimate",
    description: "Quick estimated audience size for a targeting spec (the size the commands team seeds on ad sets). The full 'Audience definition' gauge with breadth is meta.estimate.audience (reporting).",
    schema: z.object({ accountId: zId, adSetId: zId.optional() }),
    handler(state, p) {
      const s = p.adSetId ? state.meta.adSets[p.adSetId] : undefined;
      if (!s) return null;
      const e = withDraft(s);
      const est = estimateTargetingSize(state, p.accountId, e.audience, { specialAdCategories: state.meta.campaigns[s.campaignId]?.specialAdCategories, placements: e.placements });
      return { ...est, display: formatAudienceRange(est.lower, est.upper) };
    },
  }),

  defineQuery({
    name: "meta.media.list",
    description: "Media library: images and videos in an ad account with dimensions, processing status and 'used in N ads'.",
    schema: z.object({ accountId: zId, kind: z.enum(["image", "video"]).optional(), search: z.string().optional() }),
    handler(state, p) {
      const ads = Object.values(state.meta.ads).filter((a) => a.accountId === p.accountId && a.status !== "DELETED");
      const usedIn = (id: string) => ads.filter((a) => JSON.stringify(withDraft(a).creative).includes(`"${id}"`)).map((a) => a.id);
      const q = p.search?.toLowerCase();
      const images = p.kind === "video" ? [] : Object.values(state.meta.images).filter((i) => i.accountId === p.accountId && (!q || i.name.toLowerCase().includes(q))).map((i) => ({ kind: "image" as const, id: i.hash, ...i, aspectRatio: Math.round((i.width / i.height) * 100) / 100, usedInAds: usedIn(i.hash) }));
      const videos = p.kind === "image" ? [] : Object.values(state.meta.videos).filter((v) => v.accountId === p.accountId && (!q || v.title.toLowerCase().includes(q))).map((v) => ({ kind: "video" as const, ...v, aspectRatio: Math.round((v.width / v.height) * 100) / 100, usedInAds: usedIn(v.id) }));
      return [...images, ...videos].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  }),

  defineQuery({
    name: "meta.posts.list",
    description: "Posts on a Facebook Page or Instagram account that can be used with 'Use existing post' (organic posts; includeAdPosts adds ad-created posts).",
    schema: z.object({ pageId: zId.optional(), instagramAccountId: zId.optional(), includeAdPosts: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.meta.posts)
        .filter((x) => (p.pageId ? x.pageId === p.pageId && x.platform === "facebook" : true) && (p.instagramAccountId ? x.instagramAccountId === p.instagramAccountId && x.platform === "instagram" : true) && (p.includeAdPosts || x.kind === "organic"))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  }),

  defineQuery({
    name: "meta.datasets.list",
    description: "Datasets (Meta Pixel / Conversions API) for a business or connected to an ad account, with connections, tracked events and a quick health summary.",
    schema: z.object({ businessId: zId.optional(), accountId: zId.optional() }),
    handler(state, p) {
      return Object.values(state.meta.datasets)
        .filter((d) => (!p.businessId || d.businessId === p.businessId) && (!p.accountId || d.accountIds.includes(p.accountId)))
        .map((d) => ({
          ...d,
          eventStats: undefined,
          activeConnections: d.connections.filter((c) => c.status === "active").map((c) => c.method),
          status: d.lastReceivedAt ? ((new Date(state.now).getTime() - new Date(d.lastReceivedAt).getTime()) / 3_600_000 <= 24 ? "Active" : "No recent activity") : "No activity yet",
        }));
    },
  }),

  defineQuery({
    name: "meta.dataset.get",
    description: "One dataset with settings, connections, tracked events, test events, diagnostics and stored daily event stats.",
    schema: z.object({ datasetId: zId }),
    handler(state, p) {
      return state.meta.datasets[p.datasetId] ?? null;
    },
  }),

  defineQuery({
    name: "meta.customConversions.list",
    description: "Custom conversions in an ad account with their rules, category and status.",
    schema: z.object({ accountId: zId, includeArchived: z.boolean().default(false) }),
    handler(state, p) {
      return Object.values(state.meta.customConversions).filter((c) => c.accountId === p.accountId && (p.includeArchived || c.status !== "archived"));
    },
  }),

  defineQuery({
    name: "meta.catalogs.list",
    description: "Catalogs in a business portfolio (or usable by an ad account) with item counts and data sources.",
    schema: z.object({ businessId: zId.optional(), accountId: zId.optional() }),
    handler(state, p) {
      return Object.values(state.meta.catalogs)
        .filter((c) => (!p.businessId || c.businessId === p.businessId) && (!p.accountId || c.accountIds.includes(p.accountId)))
        .map((c) => ({ ...c, itemCount: Object.values(state.meta.products).filter((x) => x.catalogId === c.id).length, productSetCount: Object.values(state.meta.productSets).filter((s) => s.catalogId === c.id).length }));
    },
  }),

  defineQuery({
    name: "meta.catalog.get",
    description: "One catalog with data sources, product sets and item review counts (approved / pending / rejected).",
    schema: z.object({ catalogId: zId }),
    handler(state, p) {
      const c = state.meta.catalogs[p.catalogId];
      if (!c) return null;
      const items = Object.values(state.meta.products).filter((x) => x.catalogId === c.id);
      return {
        catalog: c,
        itemCount: items.length,
        review: { approved: items.filter((x) => x.reviewStatus === "approved").length, pending: items.filter((x) => x.reviewStatus === "pending").length, rejected: items.filter((x) => x.reviewStatus === "rejected").length },
        productSets: Object.values(state.meta.productSets).filter((s) => s.catalogId === c.id).map((s) => ({ ...s, itemCount: productSetItems(state, s.id).length })),
      };
    },
  }),

  defineQuery({
    name: "meta.products.list",
    description: "Catalog items with filters (search by title or content ID, availability, review status) and paging.",
    schema: z.object({ catalogId: zId, search: z.string().optional(), availability: z.string().optional(), reviewStatus: z.enum(["pending", "approved", "rejected"]).optional(), offset: z.number().int().min(0).default(0), limit: z.number().int().positive().max(500).default(50) }),
    handler(state, p) {
      const q = p.search?.toLowerCase();
      const all = Object.values(state.meta.products).filter(
        (x) => x.catalogId === p.catalogId && (!q || x.title.toLowerCase().includes(q) || x.retailerId.toLowerCase() === q) && (!p.availability || x.availability === p.availability) && (!p.reviewStatus || x.reviewStatus === p.reviewStatus),
      );
      return { total: all.length, items: all.slice(p.offset, p.offset + p.limit) };
    },
  }),

  defineQuery({
    name: "meta.productSet.preview",
    description: "Evaluate a product set (saved, or unsaved filters / item ids for a catalog): {count, sample}.",
    schema: z.object({
      productSetId: zId.optional(),
      catalogId: zId.optional(),
      filters: z.array(z.object({ field: z.string(), operator: z.enum(["is", "is_not", "contains", "does_not_contain", "is_any_of", "is_greater_than", "is_less_than"]), value: z.union([z.string(), z.number(), z.array(z.string())]) })).optional(),
      productIds: z.array(zId).optional(),
      sampleSize: z.number().int().positive().max(50).default(12),
    }),
    handler(state, p) {
      let items;
      if (p.productSetId) items = productSetItems(state, p.productSetId);
      else {
        if (!p.catalogId) return { count: 0, sample: [] };
        const tmp: SimState = { ...state, meta: { ...state.meta, productSets: { ...state.meta.productSets, __preview: { id: "__preview", catalogId: p.catalogId, name: "", filters: p.filters ?? [], productIds: p.productIds?.length ? p.productIds : null, createdAt: state.now, updatedAt: state.now } } } };
        items = productSetItems(tmp, "__preview");
      }
      return { count: items.length, sample: items.slice(0, p.sampleSize) };
    },
  }),

  defineQuery({
    name: "meta.leadForms.list",
    description: "Instant forms for a Page or an ad account (Forms library) with status and lead counts.",
    schema: z.object({ pageId: zId.optional(), accountId: zId.optional(), status: z.enum(["draft", "published", "archived"]).optional() }),
    handler(state, p) {
      const pageIds = p.accountId ? (state.meta.businesses[state.meta.accounts[p.accountId]?.businessId ?? ""]?.pageIds ?? []) : null;
      return Object.values(state.meta.leadForms)
        .filter((f) => (!p.pageId || f.pageId === p.pageId) && (!pageIds || pageIds.includes(f.pageId) || f.accountId === p.accountId) && (!p.status || f.status === p.status))
        .map((f) => ({ ...f, leads: Object.values(state.meta.leads).filter((l) => l.formId === f.id).length }));
    },
  }),

  defineQuery({
    name: "meta.leadForm.get",
    description: "One instant form with all sections, stats and the ads using it.",
    schema: z.object({ formId: zId }),
    handler(state, p) {
      const f = state.meta.leadForms[p.formId];
      if (!f) return null;
      return { form: f, usedByAds: Object.values(state.meta.ads).filter((a) => a.status !== "DELETED" && withDraft(a).creative.destination.leadFormId === f.id).map((a) => ({ id: a.id, name: a.name })) };
    },
  }),

  defineQuery({
    name: "meta.leads.list",
    description: "Leads Center / 'Download leads': leads for a form or ad account, filtered by stage and date, newest first, with answers labeled by question.",
    schema: z.object({ formId: zId.optional(), accountId: zId.optional(), stage: z.enum(LEAD_STAGES).optional(), from: z.string().optional(), to: z.string().optional(), limit: z.number().int().positive().max(2000).default(200) }),
    handler(state, p) {
      const pageIds = p.accountId ? (state.meta.businesses[state.meta.accounts[p.accountId]?.businessId ?? ""]?.pageIds ?? []) : null;
      const leads = Object.values(state.meta.leads)
        .filter((l) => (!p.formId || l.formId === p.formId) && (!pageIds || pageIds.includes(l.pageId)) && (!p.stage || l.stage === p.stage) && (!p.from || l.createdAt >= p.from) && (!p.to || l.createdAt <= `${p.to}T23:59:59.999Z`))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        total: leads.length,
        leads: leads.slice(0, p.limit).map((l) => {
          const form = state.meta.leadForms[l.formId];
          return { ...l, quality: undefined, formName: form?.name ?? null, fields: Object.entries(l.answers).map(([qid, value]) => ({ questionId: qid, label: form?.questions.find((q) => q.id === qid)?.label ?? qid, value })) };
        }),
      };
    },
  }),

  defineQuery({
    name: "meta.experiments.list",
    description: "Tests in Experiments (A/B tests, conversion lift, brand lift) for an ad account. Setup only: results are meta.experiment.results.",
    schema: z.object({ accountId: zId, status: z.enum(["draft", "scheduled", "running", "completed", "cancelled"]).optional() }),
    handler(state, p) {
      return Object.values(state.meta.experiments)
        .filter((e) => e.accountId === p.accountId && (!p.status || e.status === p.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  }),

  defineQuery({
    name: "meta.experiment.get",
    description: "One test with its versions (cells) and the names of their campaigns and ad sets.",
    schema: z.object({ experimentId: zId }),
    handler(state, p) {
      const e = state.meta.experiments[p.experimentId];
      if (!e) return null;
      return { ...e, cells: e.cells.map((c) => ({ ...c, campaigns: c.campaignIds.map((id) => ({ id, name: state.meta.campaigns[id]?.name ?? id })), adSets: c.adSetIds.map((id) => ({ id, name: state.meta.adSets[id]?.name ?? id })) })) };
    },
  }),

  defineQuery({
    name: "meta.rules.list",
    description: "Automated rules in an ad account with their latest history.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      return Object.values(state.meta.rules)
        .filter((r) => r.accountId === p.accountId && r.status !== "DELETED")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  }),

  defineQuery({
    name: "meta.rule.get",
    description: "One automated rule with its full history.",
    schema: z.object({ ruleId: zId }),
    handler(state, p) {
      return state.meta.rules[p.ruleId] ?? null;
    },
  }),

  defineQuery({
    name: "meta.billing.summary",
    description: "Billing and payments: payment methods, payment model, billing threshold, unbilled spend, next bill date, failed payment, transactions (Payment activity), and the account spending limit (spent / remaining since reset).",
    schema: z.object({ accountId: zId, limit: z.number().int().positive().max(500).default(50) }),
    handler(state, p) {
      const acct = state.accounts[p.accountId];
      const s = state.meta.accounts[p.accountId];
      if (!acct || !s) return null;
      const spent = Math.round((acct.amountSpent - s.spendingLimitBaseline) * 100) / 100;
      return {
        paymentModel: s.billing.paymentModel,
        paymentMethods: s.billing.paymentMethods,
        threshold: s.billing.threshold,
        unbilledSpend: s.billing.unbilledSpend,
        nextBillDate: s.billing.nextBillDate,
        billingDay: s.billing.billingDay,
        failedPayment: s.billing.failedPayment,
        transactions: s.billing.transactions.slice(0, p.limit),
        balance: acct.balance,
        amountSpent: acct.amountSpent,
        accountStatus: acct.status,
        spendingLimit: s.spendingLimit === null ? null : { limit: s.spendingLimit, spent, remaining: Math.max(0, Math.round((s.spendingLimit - spent) * 100) / 100), resetAt: s.spendingLimitResetAt, percentUsed: s.spendingLimit ? Math.min(100, Math.round((spent / s.spendingLimit) * 1000) / 10) : 0 },
      };
    },
  }),

  defineQuery({
    name: "meta.business.get",
    description: "Business settings: business info, people, ad accounts, Pages, Instagram accounts, apps, datasets, catalogs, domains, block lists and political ads authorization.",
    schema: z.object({ businessId: zId }),
    handler(state, p) {
      const b = state.meta.businesses[p.businessId];
      if (!b) return null;
      return {
        business: b,
        adAccounts: b.adAccountIds.map((id) => state.accounts[id]).filter(Boolean),
        pages: b.pageIds.map((id) => state.meta.pages[id]).filter(Boolean),
        instagramAccounts: b.instagramAccountIds.map((id) => state.meta.instagramAccounts[id]).filter(Boolean),
        apps: b.appIds.map((id) => state.meta.apps[id]).filter(Boolean),
        datasets: b.datasetIds.map((id) => state.meta.datasets[id]).filter(Boolean).map((d) => ({ id: d!.id, name: d!.name, accountIds: d!.accountIds })),
        catalogs: b.catalogIds.map((id) => state.meta.catalogs[id]).filter(Boolean).map((c) => ({ id: c!.id, name: c!.name, vertical: c!.vertical })),
      };
    },
  }),

  defineQuery({
    name: "meta.columnPresets.list",
    description: "Column presets: Ads Manager's built-in presets (Performance, Setup, Delivery, Engagement, ...) plus the account's saved ones, and the selected preset.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      return {
        builtIn: Object.entries(COLUMN_PRESETS).map(([id, v]) => ({ id, name: v.label, columns: v.columns, builtIn: true })),
        saved: Object.values(state.meta.columnPresets).filter((c) => c.accountId === p.accountId).map((c) => ({ ...c, builtIn: false })),
        selected: state.meta.accounts[p.accountId]?.tablePrefs.columnPresetId ?? "performance",
      };
    },
  }),

  defineQuery({
    name: "meta.reports.list",
    description: "Saved reports in Ads Reporting for an ad account.",
    schema: z.object({ accountId: zId }),
    handler(state, p) {
      return Object.values(state.meta.savedReports).filter((r) => r.accountId === p.accountId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
  }),

  defineQuery({
    name: "meta.adLibrary.search",
    description:
      "Ad Library search: simulated competitor ads (seeded by delivery) plus this workspace's published ads as the public would see them. Filter by keyword, country, category (all, issues_elections_politics, housing, employment, financial_products_services), active status, platforms, media type or Page. Spend and impression ranges only for ads about social issues/politics or delivered in the EU/UK.",
    schema: z.object({
      q: z.string().optional(),
      country: z.string().length(2).optional(),
      category: z.enum(AD_LIBRARY.categories).default("all"),
      activeStatus: z.enum(["active", "inactive", "all"]).default("active"),
      platforms: z.array(z.enum(["facebook", "instagram", "audience_network", "messenger", "threads", "whatsapp"])).optional(),
      mediaType: z.enum(["all", "image", "video", "none"]).default("all"),
      pageId: zId.optional(),
      limit: z.number().int().positive().max(200).default(50),
    }),
    handler(state, p) {
      const transparencyCountries = new Set<string>(AD_LIBRARY.transparencyCountries);
      const own = Object.values(state.meta.ads)
        .filter((a) => a.publishedAt !== null && a.status !== "DELETED" && (a.review.status === "APPROVED" || a.review.status === "APPROVED_LIMITED"))
        .map((a) => {
          const set = state.meta.adSets[a.adSetId];
          const camp = state.meta.campaigns[a.campaignId];
          const page = a.identity.pageId ? state.meta.pages[a.identity.pageId] : undefined;
          const countries = set ? [...new Set(set.audience.locations.include.map((l) => l.countryCode))] : [];
          const political = !!camp?.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS");
          const transparent = political || countries.some((c) => transparencyCountries.has(c));
          const media = a.creative.media[0] ?? a.creative.carousel?.cards[0]?.media;
          const spend = a.delivery.lifetimeSpend;
          const imps = a.delivery.lifetimeImpressions;
          const biz = page ? state.meta.businesses[page.businessId] : undefined;
          return {
            id: `lib_${a.id}`,
            advertiserName: page?.name ?? "",
            pageId: a.identity.pageId,
            adId: a.id,
            brandId: state.accounts[a.accountId]?.brandId ?? null,
            status: a.status === "ACTIVE" && set?.status === "ACTIVE" && camp?.status === "ACTIVE" ? ("active" as const) : ("inactive" as const),
            startedRunning: accountDate(state, a.accountId, a.delivery.firstDeliveredAt ?? a.publishedAt!),
            endedRunning: null,
            platforms: set?.placements.mode === "manual" ? set.placements.platforms : (["facebook", "instagram", "audience_network", "messenger", "threads"] as MetaAdSet["placements"]["platforms"]),
            primaryText: a.creative.primaryTexts[0] ?? "",
            headline: a.creative.headlines[0] ?? "",
            mediaSrc: media ? (media.kind === "image" ? (state.meta.images[media.id]?.src ?? null) : (state.meta.videos[media.id]?.thumbnailSrc ?? null)) : null,
            mediaKind: media?.kind ?? null,
            callToAction: a.creative.callToAction,
            linkUrl: a.creative.destination.url,
            category: camp?.specialAdCategories[0] ?? null,
            countries,
            transparency: transparent ? { spendRange: rangeFor(spend, AD_LIBRARY.spendRangesUSD, [100, 500, 1000, 5000, 10000, 50000, 100000, 200000, 500000]), impressionsRange: rangeFor(imps, AD_LIBRARY.impressionRanges, [1000, 5000, 10000, 50000, 100000, 200000, 500000, 1000000]), paidForBy: political ? (biz?.politicalAuthorization.disclaimers[0]?.paidForBy ?? null) : null } : null,
            versions: 1,
            own: true,
          };
        });
      const comp = state.meta.adLibrary.map((e) => ({ ...e, mediaKind: e.mediaSrc ? ("image" as const) : null, countries: [] as string[], own: false }));
      const q = p.q?.trim().toLowerCase();
      const catMap: Record<string, string> = { issues_elections_politics: "ISSUES_ELECTIONS_POLITICS", housing: "HOUSING", employment: "EMPLOYMENT", financial_products_services: "FINANCIAL_PRODUCTS_SERVICES" };
      const all = [...own, ...comp].filter(
        (e) =>
          (!q || e.advertiserName.toLowerCase().includes(q) || e.primaryText.toLowerCase().includes(q) || e.headline.toLowerCase().includes(q)) &&
          (p.category === "all" || e.category === catMap[p.category]) &&
          (p.activeStatus === "all" || e.status === p.activeStatus) &&
          (!p.platforms?.length || e.platforms.some((x) => p.platforms!.includes(x))) &&
          (p.mediaType === "all" || (p.mediaType === "none" ? !e.mediaKind : e.mediaKind === p.mediaType)) &&
          (!p.pageId || e.pageId === p.pageId) &&
          (!p.country || !e.own || e.countries.includes(p.country)),
      );
      return { total: all.length, results: all.slice(0, p.limit) };
    },
  }),

  defineQuery({
    name: "meta.activity",
    description: "Activity history for an ad account (or one campaign/ad set/ad): who changed what and when, built from the command log, e.g. 'Changed Budget to $40.00 daily on \"Spring sale\"'. Includes failed attempts with their error.",
    schema: z.object({ accountId: zId, level: z.enum(["campaign", "adset", "ad"]).optional(), id: zId.optional(), limit: z.number().int().positive().max(1000).default(100), includeFailed: z.boolean().default(true) }),
    handler(state, p) {
      const ids = new Set<string>([p.accountId]);
      for (const c of Object.values(state.meta.campaigns)) if (c.accountId === p.accountId) ids.add(c.id);
      for (const s of Object.values(state.meta.adSets)) if (s.accountId === p.accountId) ids.add(s.id);
      for (const a of Object.values(state.meta.ads)) if (a.accountId === p.accountId) ids.add(a.id);
      const scope = p.id ? new Set([p.id, ...(p.level === "campaign" ? adSetsOf(state, p.id, true).map((s) => s.id) : []), ...(p.level !== "ad" ? Object.values(state.meta.ads).filter((a) => a.campaignId === p.id || a.adSetId === p.id).map((a) => a.id) : [])]) : null;
      const out = [];
      for (let i = state.log.length - 1; i >= 0 && out.length < p.limit; i--) {
        const l = state.log[i]!;
        if (!l.type.startsWith("meta.")) continue;
        if (!p.includeFailed && !l.ok) continue;
        const payload = (l.payload ?? {}) as Record<string, unknown>;
        const touched = [...(l.refs ?? []), ...["accountId", "campaignId", "adSetId", "adId", "id"].map((k) => payload[k]).filter((x): x is string => typeof x === "string"), ...((payload.ids as string[] | undefined) ?? [])];
        if (!touched.some((x) => ids.has(x))) continue;
        if (scope && !touched.some((x) => scope.has(x))) continue;
        out.push({ seq: l.seq, at: l.at, actor: l.actor, type: l.type, ok: l.ok, description: describeLog(state, l), error: l.error ?? null, refs: l.refs ?? [] });
      }
      return out;
    },
  }),
];

function rangeFor(v: number, labels: readonly string[], bounds: number[]): string {
  const i = bounds.findIndex((b) => v < b);
  return labels[i < 0 ? labels.length - 1 : i]!;
}

function audienceRow(state: SimState, id: string) {
  const a = state.meta.customAudiences[id]!;
  const usedIn = Object.values(state.meta.adSets).filter((s) => s.status !== "DELETED" && (s.audience.customAudienceIds.includes(id) || s.audience.excludedCustomAudienceIds.includes(id))).map((s) => ({ id: s.id, name: s.name, excluded: s.audience.excludedCustomAudienceIds.includes(id) }));
  const availability = a.status === "populating" ? "Populating" : a.status === "ready" ? "Ready" : a.status === "too_small" ? "Audience too small" : a.status === "expiring" ? "Expiring soon" : a.status === "error" ? "Error" : "Deleted";
  return {
    ...a,
    sourceLabel: a.type === "lookalike" ? "Lookalike" : CUSTOM_AUDIENCE_SOURCE_INFO[a.source as keyof typeof CUSTOM_AUDIENCE_SOURCE_INFO]?.label ?? a.source,
    sizeDisplay: a.size ? formatAudienceRange(a.size.lower, a.size.upper) : a.status === "populating" ? "Populating" : "Not available",
    availability,
    usedIn,
    sourceAudienceName: a.lookalike ? (state.meta.customAudiences[a.lookalike.sourceAudienceId]?.name ?? null) : null,
  };
}

export { attributedValue };

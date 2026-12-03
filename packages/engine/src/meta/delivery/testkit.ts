// OWNER: meta delivery team. Test fixtures: builds published Meta entities directly in state so the
// delivery tests don't depend on the commands team's handlers. Not used at runtime.

import { createRng, hash } from "../../core/rng.ts";
import { addHours, hourOf } from "../../core/time.ts";
import type { Actor, Ctx, SimState, SimSystem } from "../../core/types.ts";
import { workspaceSystem } from "../../core/workspace.ts";
import { SCHEMA_VERSION } from "../../core/migrate.ts";
import { marketSystem } from "../../market/index.ts";
import { chaosSystem } from "../../chaos/index.ts";
import type { MetaAd, MetaAdSet, MetaBudget, MetaCampaign, MetaDataset } from "../types.ts";
import type { MetaObjective, MetaPerformanceGoal, MetaConversionLocation } from "../spec/objectives.ts";
import type { MetaBidStrategy } from "../spec/bidding.ts";
import { computeAdvantageState, defaultAttribution, defaultAudience, defaultPlacements, emptyCreativeSpec, emptyDeliveryRuntime, emptyLearningState, emptyMetaState, emptyReview, ensureMetaAccount, metaAccountIds, newImageHash, newMetaId } from "../model.ts";
import { metaTick } from "./index.ts";

/** Same shape as core/engine makeCtx (kept local so these tests run while other systems are mid-build). */
export function kitCtx(state: SimState, actor: Actor = "system", stream: string | number = "kit"): Ctx {
  return {
    now: state.now,
    rng: createRng(hash(state.seed, stream)),
    actor,
    nextId(key) {
      const n = (state.counters[key] ?? 0) + 1;
      state.counters[key] = n;
      return n;
    },
    notify(n) {
      const id = `ntf_${this.nextId("notification")}`;
      state.notifications.unshift({ ...n, id, at: state.now, read: false });
      if (state.notifications.length > 300) state.notifications.length = 300;
    },
    ref() {},
  };
}

const KIT_SYSTEMS: SimSystem[] = [workspaceSystem, marketSystem, chaosSystem];

/** advance() equivalent over workspace + market + chaos + meta delivery (no google/scenarios). */
export function kitAdvance(state: SimState, hours: number): SimState {
  const draft = structuredClone(state);
  for (let i = 0; i < hours; i++) {
    const from = draft.now;
    const to = addHours(from, 1);
    const w = { from, to, dayStart: hourOf(from) === 0 };
    for (const sys of KIT_SYSTEMS) sys.tick?.(draft, kitCtx(draft, "system", `tick:${sys.id}:${from}`), w);
    const ctx = kitCtx(draft, "system", `tick:meta:${from}`);
    for (const id of metaAccountIds(draft)) if (!draft.meta.accounts[id]) ensureMetaAccount(draft, ctx, id);
    metaTick(draft, ctx, w);
    draft.now = to;
  }
  return draft;
}

export interface Kit {
  state: SimState;
  accountId: string;
  ctx: Ctx;
}

function runCommand<T>(state: SimState, sys: SimSystem, type: string, payload: unknown): T {
  const def = sys.commands!.find((c) => c.type === type)!;
  return def.handler(state, def.schema.parse(payload), kitCtx(state, "system", `cmd:${type}`)) as T;
}

/** Workspace with a fictional brand and a bootstrapped Meta ad account. */
/** `timezone` defaults to UTC so fixtures that reason about "midnight" read sim UTC days; pass an
 * IANA zone to test account-local days. */
export function kitAccount(opts: { seed?: number; brand?: string; funds?: number; start?: string; timezone?: string } = {}): Kit {
  const now = opts.start ?? "2026-11-30T09:00:00.000Z";
  const state: SimState = {
    schemaVersion: SCHEMA_VERSION,
    id: "ws_test",
    name: "Test",
    seed: opts.seed ?? 42,
    now,
    startedAt: now,
    accounts: {},
    brands: {},
    meta: emptyMetaState(),
    google: {} as SimState["google"],
    chaos: { incidents: [] },
    stats: [],
    log: [],
    notifications: [],
    scenario: null,
    settings: { chaosLevel: 0, reportingDelay: true, coaching: true },
    counters: {},
  };
  const b = runCommand<{ id: string }>(state, marketSystem, "brand.addFictional", { templateId: opts.brand ?? "northloop" });
  const a = runCommand<{ id: string }>(state, workspaceSystem, "account.create", { platform: "meta", name: "Test account", brandId: b.id, startingFunds: opts.funds ?? 100_000, timezone: opts.timezone ?? "UTC" });
  const ctx = kitCtx(state);
  ensureMetaAccount(state, ctx, a.id);
  return { state, accountId: a.id, ctx };
}

export function kitDataset(k: Kit, events: string[] = ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]): MetaDataset {
  const settings = k.state.meta.accounts[k.accountId]!;
  const id = newMetaId(k.state, k.ctx, "dataset");
  const ds: MetaDataset = {
    id,
    businessId: settings.businessId,
    name: "Test dataset",
    accountIds: [k.accountId],
    createdAt: k.state.now,
    connections: [
      { method: "pixel", status: "active", setUpAt: k.state.now, detail: "https://example.com" },
      { method: "conversions_api", status: "active", setUpAt: k.state.now, detail: null },
    ],
    websiteUrl: "https://example.com",
    trackedEvents: events.map((eventName) => ({ eventName, browser: true, server: true, deduplication: true, sendsValue: ["Purchase", "AddToCart", "InitiateCheckout"].includes(eventName), matchKeys: ["em", "ph", "fbc", "fbp", "external_id"] })),
    settings: { automaticAdvancedMatching: true, automaticAdvancedMatchingKeys: ["em", "ph"], firstPartyCookies: true, coreSetup: false, trafficPermissions: { allow: [], block: [] } },
    eventStats: [],
    emq: {},
    testEvents: { active: false, testEventCode: null, startedAt: null, received: [] },
    diagnostics: [],
    lastReceivedAt: null,
    capiTokenGenerated: true,
  };
  k.state.meta.datasets[id] = ds;
  settings.defaultDatasetId = id;
  k.state.meta.businesses[settings.businessId]?.datasetIds.push(id);
  return ds;
}

export interface TreeOptions {
  objective?: MetaObjective;
  goal?: MetaPerformanceGoal;
  location?: MetaConversionLocation;
  eventName?: string;
  cbo?: boolean;
  budget?: MetaBudget;
  adSets?: number;
  adsPerSet?: number;
  bidStrategy?: MetaBidStrategy;
  bidAmount?: number | null;
  roasGoal?: number | null;
  datasetId?: string | null;
  adSetBudget?: MetaBudget | null;
  endTime?: string | null;
  advantageAudience?: boolean;
  name?: string;
}

/** A published, approved campaign > ad sets > ads tree. */
export function kitTree(k: Kit, o: TreeOptions = {}): { campaign: MetaCampaign; adSets: MetaAdSet[]; ads: MetaAd[] } {
  const { state, ctx, accountId } = k;
  const now = state.now;
  const settings = state.meta.accounts[accountId]!;
  const base = { accountId, createdAt: now, updatedAt: now, publishedAt: now, draft: null, archivedAt: null, deletedAt: null, issues: [], duplicatedFrom: null, experimentId: null };
  const objective = o.objective ?? "OUTCOME_SALES";
  const cbo = o.cbo ?? false;
  const budget = o.budget ?? { type: "DAILY" as const, amount: 100 };
  const campaign: MetaCampaign = {
    ...base,
    id: newMetaId(state, ctx, "campaign"),
    name: o.name ?? "Test campaign",
    status: "ACTIVE",
    objective,
    buyingType: "AUCTION",
    specialAdCategories: [],
    specialAdCategoryCountries: [],
    advantagePlusSetup: false,
    advantageCampaignBudget: cbo,
    budget: cbo ? budget : null,
    bidStrategy: cbo ? o.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP" : null,
    bidAmount: cbo ? o.bidAmount ?? null : null,
    roasGoal: cbo ? o.roasGoal ?? null : null,
    budgetSchedules: [],
    spendCap: null,
    catalogId: null,
    schedule: null,
    abTestEnabled: false,
    tags: [],
    advantageState: { state: "DISABLED", budget: "DISABLED", audience: "DISABLED", placement: "DISABLED" },
    lastSignificantEditAt: null,
    delivery: emptyDeliveryRuntime(),
    budgetAllocation: {},
  };
  state.meta.campaigns[campaign.id] = campaign;
  const goal = o.goal ?? "OFFSITE_CONVERSIONS";
  const adSets: MetaAdSet[] = [];
  const ads: MetaAd[] = [];
  const brand = state.brands[state.accounts[accountId]!.brandId]!;
  const img = brand.creatives?.images.find((i) => i.kind !== "logo") ?? brand.creatives?.images[0];
  for (let i = 0; i < (o.adSets ?? 1); i++) {
    const adSet: MetaAdSet = {
      ...base,
      id: newMetaId(state, ctx, "adset"),
      campaignId: campaign.id,
      name: `Ad set ${i + 1}`,
      status: "ACTIVE",
      conversionLocation: o.location ?? "WEBSITE",
      performanceGoal: goal,
      conversionEvent: o.eventName === undefined && goal !== "OFFSITE_CONVERSIONS" && goal !== "VALUE" ? null : { datasetId: o.datasetId ?? settings.defaultDatasetId, appId: null, eventName: (o.eventName ?? "Purchase") as "Purchase", customConversionId: null },
      pageId: settings.defaultPageId,
      appId: null,
      messagingApps: [],
      budget: cbo ? null : o.adSetBudget ?? budget,
      budgetSchedules: [],
      bidStrategy: cbo ? null : o.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP",
      bidAmount: cbo ? null : o.bidAmount ?? null,
      roasGoal: cbo ? null : o.roasGoal ?? null,
      billingEvent: "IMPRESSIONS",
      spendLimits: null,
      schedule: { startTime: now, endTime: o.endTime ?? null },
      dayparting: [],
      attribution: defaultAttribution(),
      audience: { ...defaultAudience("US"), advantageAudience: o.advantageAudience ?? true },
      placements: defaultPlacements(),
      frequencyCap: null,
      productSetId: null,
      dynamicCreative: false,
      dsaBeneficiary: null,
      dsaPayor: null,
      valueRuleSetId: null,
      learning: emptyLearningState(goal),
      delivery: emptyDeliveryRuntime(),
      audienceSize: null,
      pausedAt: null,
    };
    state.meta.adSets[adSet.id] = adSet;
    adSets.push(adSet);
    for (let j = 0; j < (o.adsPerSet ?? 2); j++) {
      const hash = newImageHash(state, ctx, `img${i}${j}`);
      state.meta.images[hash] = { hash, accountId, name: `img${j}.svg`, src: img?.path ?? "/x.svg", width: 1080, height: j % 2 ? 1920 : 1350, bytes: 1000, createdAt: now, generated: false, appeal: 0.45 + j * 0.1 };
      const creative = emptyCreativeSpec();
      creative.media = [{ kind: "image", id: hash }];
      creative.primaryTexts = ["Warm layers for cold mornings. Free shipping this week."];
      creative.headlines = ["Shop the winter edit"];
      creative.callToAction = "SHOP_NOW";
      creative.destination = { ...creative.destination, type: "WEBSITE", url: "https://example.com" };
      const ad: MetaAd = {
        ...base,
        id: newMetaId(state, ctx, "ad"),
        campaignId: campaign.id,
        adSetId: adSet.id,
        name: `Ad ${i + 1}.${j + 1}`,
        status: "ACTIVE",
        identity: { pageId: settings.defaultPageId, instagramAccountId: settings.defaultInstagramAccountId, useFacebookPageForInstagram: false },
        creative,
        tracking: { websiteEvents: true, datasetId: o.datasetId ?? settings.defaultDatasetId, appEvents: false, offlineEvents: false, urlParameters: "" },
        creativeId: newMetaId(state, ctx, "creative"),
        review: { ...emptyReview(), status: "APPROVED", reviewedAt: now, reviewCount: 1 },
        delivery: emptyDeliveryRuntime(),
        rankings: { quality: "UNKNOWN", engagementRate: "UNKNOWN", conversionRate: "UNKNOWN", updatedAt: null },
        creativeHealth: { baseQuality: 0.5, fatigue: 0 },
        postId: null,
      };
      state.meta.ads[ad.id] = ad;
      ads.push(ad);
    }
  }
  campaign.advantageState = computeAdvantageState(campaign, adSets);
  return { campaign, adSets, ads };
}

// OWNER: meta ui-create. Publish validation shown in the edit view (red markers in the tree, inline
// errors, "Review and publish" list). Uses the commands team's `meta.drafts.validate` query when it is
// registered; otherwise runs a local mirror of the documented publish rules (docs/platforms/meta.md
// notes C1-C4) built from the same spec constants and error templates, so the learner sees the same
// copy either way. The engine remains the source of truth: publish runs the real validation.

import type { SimState } from "@paperbid/engine";
import { safeQuery } from "./query.ts";
import { normalizeField } from "./errors.ts";
import { isValidUrl } from "./format.ts";
import { restrictsTargeting, specialCategoryAudienceIssues } from "./special-categories.ts";
import {
  ADS_PER_AD_SET_LIMIT,
  BID_STRATEGIES,
  CAROUSEL_LIMITS,
  COUNTRIES,
  CTAS_BY_DESTINATION,
  FLEXIBLE_LIMITS,
  LEARNING_MESSAGES,
  LOCATIONS_REQUIRING_APP,
  LOCATIONS_REQUIRING_PAGE,
  OBJECTIVES,
  PERFORMANCE_GOALS,
  PLACEMENTS,
  RESTRICTED_CATEGORY_RULES,
  ROAS_GOAL_LIMITS,
  SPECIAL_AD_CATEGORY_MESSAGES,
  TEXT_LIMITS,
  adSetsOf,
  adsOf,
  goalsFor,
  isPublished,
  metaError,
  minDailyBudget,
  minLifetimeBudget,
  significantEdits,
  withDraft,
  formatMoney,
  type MetaAd,
  type MetaAdSet,
  type MetaCampaign,
  type MetaLevel,
} from "./engine.ts";

export interface ValidationIssue {
  message: string;
  field?: string;
  title?: string;
}
export interface ValidationItem {
  level: MetaLevel;
  id: string;
  name: string;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}
export interface ValidationResult {
  ok: boolean;
  items: ValidationItem[];
  source: "engine" | "local";
}

const EU = new Set(COUNTRIES.filter((c) => c.eu).map((c) => c.key));
const strip = (m: string) => m.replace(/^\(#\d+\)\s*/, "");

function err(key: Parameters<typeof metaError>[0], vars: Record<string, string | number>, field: string): ValidationIssue {
  const e = metaError(key, vars, { field });
  return { message: strip(e.message), field, title: e.title };
}

function validateCampaign(state: SimState, c: MetaCampaign): ValidationItem {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  if (!c.name.trim()) errors.push(err("nameRequired", { level: "campaign" }, "name"));
  if (c.name.length > TEXT_LIMITS.campaignName.max) errors.push(err("nameTooLong", { level: "campaign", max: TEXT_LIMITS.campaignName.max }, "name"));
  if (c.specialAdCategories.length > 0 && c.specialAdCategoryCountries.length === 0) errors.push(err("specialAdCountryRequired", {}, "specialAdCategoryCountries"));
  if (c.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS")) {
    if (c.specialAdCategoryCountries.some((cc) => EU.has(cc))) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.countryBlocked, field: "specialAdCategoryCountries", title: "Country not available" });
    const settings = state.meta.accounts[c.accountId];
    const biz = settings ? state.meta.businesses[settings.businessId] : undefined;
    if (biz && biz.politicalAuthorization.status !== "authorized") errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.authorizationRequired, field: "specialAdCategories", title: "Authorization required" });
  }
  if (c.advantageCampaignBudget) {
    if (!c.budget || !(c.budget.amount > 0)) errors.push(err("cboBudgetRequired", {}, "budget.amount"));
    else {
      const sets = adSetsOf(state, c.id).map((s) => withDraft(s));
      const min = Math.max(1, ...sets.map((s) => minDailyBudget(s.performanceGoal, s.billingEvent)));
      if (c.budget.type === "DAILY" && c.budget.amount < min) errors.push(err("budgetTooLow", { min: formatMoney(min) }, "budget.amount"));
      if (c.budget.type === "LIFETIME") {
        if (!c.schedule?.endTime) errors.push(err("lifetimeNeedsEndDate", {}, "schedule.endTime"));
        else {
          const lmin = minLifetimeBudget(min, c.schedule.startTime, c.schedule.endTime);
          if (c.budget.amount < lmin) errors.push(err("lifetimeBudgetTooLow", { min: formatMoney(lmin) }, "budget.amount"));
        }
      }
    }
    const bs = c.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP";
    const info = BID_STRATEGIES[bs];
    if (info.amountField === "bidAmount" && !(c.bidAmount && c.bidAmount > 0)) errors.push(err("bidAmountRequired", { label: (info.amountLabel ?? "bid").toLowerCase() }, "bidAmount"));
    if (info.amountField === "roasGoal" && !(c.roasGoal && c.roasGoal >= ROAS_GOAL_LIMITS.min && c.roasGoal <= ROAS_GOAL_LIMITS.max)) errors.push(err("roasOutOfRange", {}, "roasGoal"));
  }
  if (c.spendCap !== null && c.spendCap < 100) errors.push({ message: "Your campaign spending limit must be at least $100.00.", field: "spendCap", title: "Spending limit too low" });
  if (c.publishedAt && c.draft) {
    const sig = significantEdits("campaign", c, c.draft.changes);
    if (sig.length && c.advantageCampaignBudget) warnings.push({ message: LEARNING_MESSAGES.willReenter, field: sig[0] });
  }
  return { level: "campaign", id: c.id, name: c.name, errors, warnings };
}

function validateAdSet(state: SimState, s: MetaAdSet, c: MetaCampaign): ValidationItem {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  if (!s.name.trim()) errors.push(err("nameRequired", { level: "ad set" }, "name"));
  const obj = OBJECTIVES[c.objective];
  if (obj.conversionLocations.length && !obj.conversionLocations.includes(s.conversionLocation)) errors.push(err("conversionLocationNotAllowed", {}, "conversionLocation"));
  if (!goalsFor(c.objective, s.conversionLocation).includes(s.performanceGoal)) errors.push(err("goalNotAllowed", {}, "performanceGoal"));
  const goal = PERFORMANCE_GOALS[s.performanceGoal];
  if (goal?.requiresConversionEvent) {
    const isApp = s.conversionLocation === "APP" || s.performanceGoal === "APP_EVENTS";
    if (!isApp && !s.conversionEvent?.datasetId) errors.push(err("datasetRequired", {}, "conversionEvent.datasetId"));
    else if (!s.conversionEvent?.eventName) errors.push(err("conversionEventRequired", {}, "conversionEvent.eventName"));
    else if (s.conversionEvent.datasetId) {
      const ds = state.meta.datasets[s.conversionEvent.datasetId];
      if (ds && !ds.accountIds.includes(s.accountId)) errors.push(err("datasetNotConnected", {}, "conversionEvent.datasetId"));
      if (ds && s.conversionEvent.eventName !== "custom_conversion" && !ds.trackedEvents.some((t) => t.eventName === s.conversionEvent!.eventName)) warnings.push({ message: "This dataset hasn't received this event recently. Your ad set may not deliver until the event is set up.", field: "conversionEvent.eventName" });
    }
  }
  if (LOCATIONS_REQUIRING_PAGE.includes(s.conversionLocation) && !s.pageId) errors.push(err("pageRequired", {}, "pageId"));
  if (LOCATIONS_REQUIRING_APP.includes(s.conversionLocation) && !s.appId) errors.push(err("appRequired", {}, "appId"));
  if (c.catalogId && !s.productSetId) errors.push(err("productSetRequired", {}, "productSetId"));
  // Budget
  const min = minDailyBudget(s.performanceGoal, s.billingEvent);
  if (c.advantageCampaignBudget) {
    if (s.budget) errors.push(err("adSetBudgetWithCbo", {}, "budget"));
  } else {
    if (!s.budget || !(s.budget.amount > 0)) errors.push(err("adSetBudgetRequired", {}, "budget.amount"));
    else if (s.budget.type === "DAILY" && s.budget.amount < min) errors.push(err("budgetTooLow", { min: formatMoney(min) }, "budget.amount"));
    else if (s.budget.type === "LIFETIME") {
      if (!s.schedule.endTime) errors.push(err("lifetimeNeedsEndDate", {}, "schedule.endTime"));
      else {
        const lmin = minLifetimeBudget(min, s.schedule.startTime, s.schedule.endTime);
        if (s.budget.amount < lmin) errors.push(err("lifetimeBudgetTooLow", { min: formatMoney(lmin) }, "budget.amount"));
      }
    }
    if (s.dayparting.length && s.budget?.type !== "LIFETIME") errors.push(err("daypartingNeedsLifetime", {}, "dayparting"));
    const bs = s.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP";
    if (!goal.bidStrategies.includes(bs)) errors.push(err("bidStrategyNotAllowed", { strategy: BID_STRATEGIES[bs].label }, "bidStrategy"));
    const info = BID_STRATEGIES[bs];
    if (info.amountField === "bidAmount" && !(s.bidAmount && s.bidAmount > 0)) errors.push(err("bidAmountRequired", { label: (info.amountLabel ?? "bid").toLowerCase() }, "bidAmount"));
    if (info.amountField === "roasGoal") {
      if (s.performanceGoal !== "VALUE") errors.push(err("roasNeedsValue", {}, "bidStrategy"));
      else if (!(s.roasGoal && s.roasGoal >= ROAS_GOAL_LIMITS.min && s.roasGoal <= ROAS_GOAL_LIMITS.max)) errors.push(err("roasOutOfRange", {}, "roasGoal"));
    }
  }
  if (s.schedule.endTime && s.schedule.endTime <= s.schedule.startTime) errors.push(err("endBeforeStart", {}, "schedule.endTime"));
  else if (s.schedule.endTime && !s.publishedAt && s.schedule.endTime <= state.now) errors.push(err("endInPast", {}, "schedule.endTime"));
  // Audience
  const a = s.audience;
  if (a.locations.include.length === 0) errors.push(err("locationRequired", {}, "audience.locations"));
  if (a.ageMin < 18 || a.ageMax > 65 || a.ageMin > a.ageMax) errors.push(err("ageRange", {}, "audience.ageMin"));
  if (a.advantageAudience && a.minAgeControl > 25) errors.push(err("advantageAgeMin", {}, "audience.minAgeControl"));
  if (a.detailedTargetingExclusions.length) errors.push(err("detailedExclusionsRemoved", {}, "audience.detailedTargetingExclusions"));
  for (const id of [...a.customAudienceIds, ...a.excludedCustomAudienceIds]) {
    const ca = state.meta.customAudiences[id];
    if (ca && (ca.status === "too_small" || ca.status === "error" || ca.status === "populating")) errors.push(err("customAudienceNotReady", { name: ca.name }, "audience.customAudienceIds"));
  }
  const restricted = restrictsTargeting(c.specialAdCategories);
  if (restricted) {
    if (!a.advantageAudience && (a.ageMin !== RESTRICTED_CATEGORY_RULES.ageMin || a.ageMax !== RESTRICTED_CATEGORY_RULES.ageMax)) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.ageLocked, field: "audience.ageMin" });
    if (a.gender !== "all") errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.genderLocked, field: "audience.gender" });
    if (a.locations.include.some((l) => l.type === "zip")) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.zipNotAllowed, field: "audience.locations" });
    if (a.locations.include.some((l) => (l.type === "city" || l.type === "pin") && (l.radius ?? 0) < (l.radiusUnit === "kilometer" ? RESTRICTED_CATEGORY_RULES.minRadiusKm : RESTRICTED_CATEGORY_RULES.minRadiusMiles))) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.radiusTooSmall, field: "audience.locations" });
    if (a.locations.exclude.length) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.exclusionsNotAllowed, field: "audience.locations" });
    if (a.savedAudienceId) errors.push({ message: SPECIAL_AD_CATEGORY_MESSAGES.savedAudienceNotAllowed, field: "audience" });
    errors.push(...specialCategoryAudienceIssues(c.specialAdCategories, a, (id) => state.meta.customAudiences[id]?.type === "lookalike"));
  }
  if (a.locations.include.some((l) => EU.has(l.countryCode)) && (!s.dsaBeneficiary?.trim() || !s.dsaPayor?.trim())) errors.push(err("beneficiaryRequired", {}, "dsaBeneficiary"));
  if (s.placements.mode === "manual" && s.placements.positions.length === 0) errors.push(err("placementsRequired", {}, "placements"));
  if (s.publishedAt && s.draft) {
    const sig = significantEdits("adset", s, s.draft.changes);
    if (sig.length) warnings.push({ message: LEARNING_MESSAGES.willReenter, field: sig[0] });
  }
  if (!s.publishedAt && adsOf(state, s.id).length === 0) warnings.push({ message: "This ad set doesn't have any ads yet. Add an ad so it can deliver." });
  return { level: "adset", id: s.id, name: s.name, errors, warnings };
}

function validateAd(state: SimState, ad: MetaAd, s: MetaAdSet | null): ValidationItem {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const cr = ad.creative;
  if (!ad.name.trim()) errors.push(err("nameRequired", { level: "ad" }, "name"));
  if (!ad.identity.pageId) errors.push(err("identityRequired", {}, "identity.pageId"));
  const checkMedia = (ids: { kind: string; id: string }[], field: string) => {
    for (const m of ids) {
      if (m.kind === "image" && !state.meta.images[m.id]) errors.push(err("mediaNotFound", {}, field));
      if (m.kind === "video") {
        const v = state.meta.videos[m.id];
        if (!v) errors.push(err("mediaNotFound", {}, field));
        else if (v.status === "processing") errors.push(err("videoProcessing", {}, field));
      }
    }
  };
  if (cr.format === "SINGLE_IMAGE" || cr.format === "SINGLE_VIDEO") {
    if (cr.media.length === 0) errors.push(err("mediaRequired", {}, "creative.media"));
    checkMedia(cr.media, "creative.media");
  } else if (cr.format === "CAROUSEL") {
    const n = cr.carousel?.cards.length ?? 0;
    if (n < CAROUSEL_LIMITS.minCards || n > CAROUSEL_LIMITS.maxCards) errors.push(err("carouselCards", {}, "creative.carousel.cards"));
    cr.carousel?.cards.forEach((card, i) => {
      checkMedia([card.media], `creative.carousel.cards.${i}.media`);
      if (cr.destination.type === "WEBSITE" && card.url && !isValidUrl(card.url)) errors.push(err("urlInvalid", {}, `creative.carousel.cards.${i}.url`));
    });
  } else if (cr.format === "FLEXIBLE") {
    if (cr.media.length === 0) errors.push(err("mediaRequired", {}, "creative.media"));
    if (cr.media.length > FLEXIBLE_LIMITS.maxMedia) errors.push(err("flexibleMedia", {}, "creative.media"));
    checkMedia(cr.media, "creative.media");
  } else if (cr.format === "EXISTING_POST") {
    if (!cr.existingPost || !state.meta.posts[cr.existingPost.postId]) errors.push(err("postNotFound", {}, "creative.existingPost"));
  } else if (cr.format === "CATALOG") {
    const c = state.meta.campaigns[ad.campaignId];
    if (!c?.catalogId && !cr.catalog?.catalogId) errors.push(err("catalogRequired", {}, "creative.catalog"));
  } else if (cr.format === "COLLECTION") {
    if (!cr.collection?.coverMedia) errors.push(err("mediaRequired", {}, "creative.collection"));
    if (!cr.collection?.catalogId) errors.push(err("catalogRequired", {}, "creative.collection"));
  }
  const texts: [string[], keyof typeof TEXT_LIMITS, string, string][] = [
    [cr.primaryTexts, "primaryText", "creative.primaryTexts", "primary text"],
    [cr.headlines, "headline", "creative.headlines", "headline"],
    [cr.descriptions, "description", "creative.descriptions", "description"],
  ];
  for (const [list, key, field, noun] of texts) {
    const lim = TEXT_LIMITS[key];
    if (list.length > lim.maxOptions) errors.push(err("tooManyTextOptions", { max: lim.maxOptions, field: noun }, field));
    list.forEach((t, i) => {
      if (t.length > lim.max) errors.push(err("textTooLong", { field: lim.label, max: lim.max }, `${field}.${i}`));
      else if (t.length > lim.recommended) warnings.push({ message: `${lim.label} is longer than the recommended ${lim.recommended} characters and may be truncated in some placements.`, field: `${field}.${i}` });
    });
  }
  const d = cr.destination;
  if (d.type === "WEBSITE" && cr.format !== "EXISTING_POST") {
    if (!d.url) errors.push(err("urlRequired", {}, "creative.destination.url"));
    else if (!isValidUrl(d.url)) errors.push(err("urlInvalid", {}, "creative.destination.url"));
  }
  if (d.type === "INSTANT_FORM") {
    const f = d.leadFormId ? state.meta.leadForms[d.leadFormId] : undefined;
    if (!f || f.status !== "published") errors.push(err("leadFormRequired", {}, "creative.destination.leadFormId"));
  }
  if (d.type === "PHONE_CALL" && !d.phoneNumber) errors.push({ message: "Enter a phone number for people to call.", field: "creative.destination.phoneNumber", title: "Enter a phone number" });
  const allowed = CTAS_BY_DESTINATION[d.type] ?? CTAS_BY_DESTINATION.WEBSITE!;
  if (cr.format !== "EXISTING_POST" && !allowed.includes(cr.callToAction)) errors.push(err("ctaNotAllowed", { cta: cr.callToAction }, "creative.callToAction"));
  if (s) {
    const live = adsOf(state, s.id).filter((a) => a.status !== "ARCHIVED");
    if (live.length > ADS_PER_AD_SET_LIMIT) errors.push(err("tooManyAds", {}, "adSetId"));
    if (s.conversionLocation.startsWith("WEBSITE") && PERFORMANCE_GOALS[s.performanceGoal].requiresConversionEvent) {
      if (!ad.tracking.websiteEvents) errors.push({ message: "Turn on website events tracking. Your ad set optimizes for a website conversion.", field: "tracking.websiteEvents", title: "Website events required" });
      else if (!ad.tracking.datasetId) errors.push(err("datasetRequired", {}, "tracking.datasetId"));
    }
    const verticalPlacement = s.placements.mode === "advantage" || s.placements.positions.some((p) => PLACEMENTS[p]?.aspectRatio === "9:16");
    if (verticalPlacement && (cr.format === "SINGLE_IMAGE" || cr.format === "SINGLE_VIDEO") && cr.media[0]) {
      const m = cr.media[0];
      const w = m.kind === "image" ? state.meta.images[m.id]?.width : state.meta.videos[m.id]?.width;
      const h = m.kind === "image" ? state.meta.images[m.id]?.height : state.meta.videos[m.id]?.height;
      if (w && h && w / h > 0.7 && !cr.placementCustomizations.stories_status_reels) warnings.push({ message: "Add 9:16 media for Stories and Reels. Your current media will be cropped or letterboxed in vertical placements.", field: "creative.placementCustomizations" });
    }
  }
  if (ad.publishedAt && ad.draft) {
    const sig = significantEdits("ad", ad, ad.draft.changes);
    if (sig.length) warnings.push({ message: "Editing this ad will send it for review again and cause its ad set to re-enter the learning phase.", field: sig[0] });
  }
  return { level: "ad", id: ad.id, name: ad.name, errors, warnings };
}

/** Validate a set of entities (default: the given campaign tree). */
export function validateEntities(state: SimState | null, accountId: string, ids: { level: MetaLevel; id: string }[]): ValidationResult {
  if (!state) return { ok: true, items: [], source: "local" };
  const q = safeQuery<{ ok: boolean; items: ValidationItem[] }>(state, "meta.drafts.validate", { accountId, ids: ids.map((i) => i.id) });
  if (q && Array.isArray(q.items)) {
    const items = q.items.map((it) => ({ ...it, errors: (it.errors ?? []).map((e) => ({ ...e, message: strip(e.message), field: e.field ? normalizeField(e.field) : undefined })), warnings: (it.warnings ?? []).map((w) => ({ ...w, field: w.field ? normalizeField(w.field) : undefined })) }));
    // The engine validates drafts only; keep items for every requested id so the tree can show state.
    return { ok: q.ok, items, source: "engine" };
  }
  return validateEntitiesLocal(state, ids);
}

/** The local mirror of the publish validation (used when the engine query isn't registered). */
export function validateEntitiesLocal(state: SimState, ids: { level: MetaLevel; id: string }[]): ValidationResult {
  const items: ValidationItem[] = [];
  for (const { level, id } of ids) {
    if (level === "campaign") {
      const c = state.meta.campaigns[id];
      if (c && c.status !== "DELETED") items.push(validateCampaign(state, withDraft(c)));
    } else if (level === "adset") {
      const s = state.meta.adSets[id];
      const c = s ? state.meta.campaigns[s.campaignId] : undefined;
      if (s && c && s.status !== "DELETED") items.push(validateAdSet(state, withDraft(s), withDraft(c)));
    } else {
      const a = state.meta.ads[id];
      const s = a ? state.meta.adSets[a.adSetId] : undefined;
      if (a && a.status !== "DELETED") items.push(validateAd(state, withDraft(a), s ? withDraft(s) : null));
    }
  }
  return { ok: items.every((i) => i.errors.length === 0), items, source: "local" };
}

/** All campaign/ad set/ad ids in a campaign tree (non-deleted). */
export function treeIds(state: SimState | null, campaignId: string): { level: MetaLevel; id: string }[] {
  if (!state || !state.meta.campaigns[campaignId]) return [];
  const out: { level: MetaLevel; id: string }[] = [{ level: "campaign", id: campaignId }];
  for (const s of adSetsOf(state, campaignId)) {
    out.push({ level: "adset", id: s.id });
    for (const a of adsOf(state, s.id)) out.push({ level: "ad", id: a.id });
  }
  return out;
}

export const hasUnpublished = (e: { publishedAt: string | null; draft: unknown }) => !isPublished(e) || e.draft !== null;

// OWNER: meta commands team. Validation for campaigns, ad sets and ads.
//
// Two modes:
//   - "lenient": saving a draft (Ads Manager autosave). Only shape and hard limits (lengths, counts,
//     ids that don't exist, mutually exclusive settings). Missing-required checks are skipped.
//   - "full": publishing ("Review and publish") or a live API write. Everything.
// Validators RETURN errors (SimError[]) so publish can collect them per item; live writes throw the
// first one. Fields are entity-relative dot paths (see shared.ts).
import type { Ctx, SimError, SimState } from "../../core/types.ts";
import type { MetaAd, MetaAdEditable, MetaAdSet, MetaAdSetEditable, MetaCampaign, MetaCampaignEditable, MetaAudienceTargeting } from "../types.ts";
import { minDailyBudget, minLifetimeBudget, formatMoney, adsOf, adSetsOf, LEVEL_LABEL } from "../model.ts";
import { OBJECTIVES, PERFORMANCE_GOALS, goalsFor, LOCATIONS_REQUIRING_PAGE, LOCATIONS_REQUIRING_APP, LOCATIONS_USING_DATASET } from "../spec/objectives.ts";
import { BID_STRATEGIES, ROAS_GOAL_LIMITS, BID_AMOUNT_LIMITS, BUDGET_SCHEDULING, CAMPAIGN_SPENDING_LIMIT_MIN_USD } from "../spec/bidding.ts";
import { SPECIAL_AD_CATEGORIES, RESTRICTED_CATEGORY_RULES, SPECIAL_AD_CATEGORY_MESSAGES } from "../spec/special-ad-categories.ts";
import { ADVANTAGE_AUDIENCE, AGE_LIMITS, LOCATIONS_PER_AD_SET, RADIUS_LIMITS } from "../spec/audiences.ts";
import { findDetailedTargetingOption, META_LANGUAGES, COUNTRIES } from "../spec/targeting.ts";
import { LIMITED_SPEND, MANUAL_PLACEMENTS_REMOVED_OBJECTIVES, PLACEMENTS } from "../spec/placements.ts";
import { TEXT_LIMITS, CAROUSEL_LIMITS, FLEXIBLE_LIMITS, CTAS_BY_DESTINATION, CTA_LABELS, ADS_PER_AD_SET_LIMIT } from "../spec/creative.ts";
import { OBJECT_LIMITS } from "../spec/tools.ts";
import { LEARNING_MESSAGES } from "../spec/learning.ts";
import { err, customErr, isValidUrl, same } from "./shared.ts";

export type ValidationMode = "lenient" | "full";

export interface VCtx {
  state: SimState;
  ctx: Pick<Ctx, "actor">;
  mode: ValidationMode;
  now: string;
}

export interface ValidationWarning {
  message: string;
  field?: string;
}

const full = (v: VCtx) => v.mode === "full";

const EU = new Set(COUNTRIES.filter((c) => c.eu).map((c) => c.key));

function validName(v: VCtx, name: string, level: "campaign" | "adset" | "ad", out: SimError[]) {
  const label = LEVEL_LABEL[level];
  if (!name.trim()) {
    if (full(v)) out.push(err(v.ctx, "nameRequired", { level: label }, "name"));
  } else if (name.length > 400) out.push(err(v.ctx, "nameTooLong", { level: label, max: 400 }, "name"));
}

/** Countries an ad set's audience reaches. */
export function audienceCountries(a: MetaAudienceTargeting): string[] {
  return [...new Set(a.locations.include.map((l) => l.countryCode))];
}

/** The ad account's currency (minimum budgets are set per currency; sim accounts are USD). */
const accountCurrency = (state: SimState, accountId: string): string => state.accounts[accountId]?.currency ?? "USD";

/** Campaign minimum daily budget for Advantage+ campaign budget: the highest minimum of its ad sets (at least the
 * impressions tier of the currency's minimum_budgets row). */
export function campaignMinDailyBudget(adSets: MetaAdSetEditable[], currency = "USD"): number {
  let min = minDailyBudget("IMPRESSIONS", "IMPRESSIONS", currency);
  for (const s of adSets) if (s.status !== "DELETED") min = Math.max(min, minDailyBudget(s.performanceGoal, s.billingEvent, currency));
  return min;
}

function validateBudgetAmount(
  v: VCtx,
  budget: { type: "DAILY" | "LIFETIME"; amount: number },
  dailyMin: number,
  schedule: { startTime: string; endTime: string | null } | null,
  out: SimError[],
  fieldPrefix: string,
) {
  if (budget.type === "DAILY") {
    if (budget.amount < dailyMin) out.push(err(v.ctx, "budgetTooLow", { min: formatMoney(dailyMin) }, `${fieldPrefix}.amount`));
  } else {
    if (!schedule?.endTime) {
      if (full(v)) out.push(err(v.ctx, "lifetimeNeedsEndDate", {}, "schedule.endTime"));
    } else {
      const min = minLifetimeBudget(dailyMin, schedule.startTime, schedule.endTime);
      if (budget.amount < min) out.push(err(v.ctx, "lifetimeBudgetTooLow", { min: formatMoney(min) }, `${fieldPrefix}.amount`));
    }
  }
}

function validateBid(
  v: VCtx,
  e: { bidStrategy: MetaCampaignEditable["bidStrategy"]; bidAmount: number | null; roasGoal: number | null },
  goals: MetaAdSetEditable["performanceGoal"][],
  out: SimError[],
) {
  const s = e.bidStrategy;
  if (!s) return;
  for (const g of goals) {
    if (!PERFORMANCE_GOALS[g].bidStrategies.includes(s)) {
      if (s === "LOWEST_COST_WITH_MIN_ROAS") out.push(err(v.ctx, "roasNeedsValue", {}, "bidStrategy"));
      else out.push(err(v.ctx, "bidStrategyNotAllowed", { strategy: BID_STRATEGIES[s].label }, "bidStrategy"));
      break;
    }
  }
  const info = BID_STRATEGIES[s];
  if (info.amountField === "bidAmount") {
    if (e.bidAmount === null) {
      if (full(v)) out.push(err(v.ctx, "bidAmountRequired", { label: (info.amountLabel ?? "bid amount").toLowerCase() }, "bidAmount"));
    } else if (e.bidAmount < BID_AMOUNT_LIMITS.min || e.bidAmount > BID_AMOUNT_LIMITS.max)
      out.push(customErr(v.ctx, { title: "Invalid amount", message: `Enter an amount between ${formatMoney(BID_AMOUNT_LIMITS.min)} and ${formatMoney(BID_AMOUNT_LIMITS.max)}.`, field: "bidAmount" }));
  }
  if (info.amountField === "roasGoal") {
    if (e.roasGoal === null) {
      if (full(v)) out.push(err(v.ctx, "bidAmountRequired", { label: "ROAS goal" }, "roasGoal"));
    } else if (e.roasGoal < ROAS_GOAL_LIMITS.min || e.roasGoal > ROAS_GOAL_LIMITS.max) out.push(err(v.ctx, "roasOutOfRange", {}, "roasGoal"));
  }
}

function validateBudgetSchedules(v: VCtx, budget: { type: string } | null, schedules: MetaCampaignEditable["budgetSchedules"], out: SimError[]) {
  if (!schedules.length) return;
  if (!budget || budget.type !== "DAILY") {
    out.push(customErr(v.ctx, { title: "Budget scheduling unavailable", message: "You can only schedule budget increases for campaigns and ad sets with a daily budget.", field: "budgetSchedules" }));
    return;
  }
  if (schedules.length > BUDGET_SCHEDULING.maxPeriods)
    out.push(customErr(v.ctx, { title: "Too many periods", message: `You can schedule up to ${BUDGET_SCHEDULING.maxPeriods} budget increase periods.`, field: "budgetSchedules" }));
  const sorted = [...schedules].sort((a, b) => a.startTime.localeCompare(b.startTime));
  sorted.forEach((s, i) => {
    const idx = schedules.indexOf(s);
    if (s.endTime <= s.startTime) out.push(err(v.ctx, "endBeforeStart", {}, `budgetSchedules.${idx}.endTime`));
    else if ((new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 3_600_000 < BUDGET_SCHEDULING.minPeriodHours)
      out.push(customErr(v.ctx, { title: "Period too short", message: `Each scheduled period must be at least ${BUDGET_SCHEDULING.minPeriodHours} hours long.`, field: `budgetSchedules.${idx}.endTime` }));
    if (s.value <= 0) out.push(customErr(v.ctx, { title: "Invalid increase", message: "Enter an increase greater than 0.", field: `budgetSchedules.${idx}.value` }));
    if (s.increaseType === "PERCENT" && s.value > 1000) out.push(customErr(v.ctx, { title: "Invalid increase", message: "Budget increases can be up to 1,000%.", field: `budgetSchedules.${idx}.value` }));
    const next = sorted[i + 1];
    if (next && next.startTime < s.endTime) out.push(err(v.ctx, "budgetScheduleOverlap", {}, `budgetSchedules.${schedules.indexOf(next)}.startTime`));
  });
}

// ---------------------------------------------------------------------------------------------
// Campaign
// ---------------------------------------------------------------------------------------------

export function validateCampaign(
  v: VCtx,
  c: MetaCampaignEditable & { id: string; accountId: string },
  published: MetaCampaign | null,
  adSets: MetaAdSetEditable[],
): SimError[] {
  const out: SimError[] = [];
  const { state } = v;
  validName(v, c.name, "campaign", out);
  const obj = OBJECTIVES[c.objective];
  if (published && published.publishedAt) {
    if (c.objective !== published.objective) out.push(err(v.ctx, "objectiveImmutable", {}, "objective"));
    if (!same([...c.specialAdCategories].sort(), [...published.specialAdCategories].sort())) out.push(err(v.ctx, "specialAdCategoryImmutable", {}, "specialAdCategories"));
    if (published.budget && c.budget && published.budget.type !== c.budget.type) out.push(err(v.ctx, "budgetTypeMismatch", { level: "campaign" }, "budget.type"));
    if (c.budget && c.budget.type === "LIFETIME" && c.budget.amount < published.delivery.lifetimeSpend)
      out.push(err(v.ctx, "budgetBelowSpent", { spent: formatMoney(published.delivery.lifetimeSpend) }, "budget.amount"));
  }
  if (c.advantagePlusSetup && !obj.advantagePlusEligible)
    out.push(customErr(v.ctx, { title: "Advantage+ unavailable", message: `Advantage+ campaign setup isn't available for the ${obj.label} objective.`, field: "advantagePlusSetup" }));
  if (c.advantagePlusSetup && !c.advantageCampaignBudget)
    out.push(customErr(v.ctx, { title: "Advantage+ campaign budget required", message: "Advantage+ campaigns use Advantage+ campaign budget. Turn off Advantage+ to set budgets at the ad set level.", field: "advantageCampaignBudget" }));
  if (c.buyingType === "RESERVED" && c.objective !== "OUTCOME_AWARENESS" && c.objective !== "OUTCOME_ENGAGEMENT")
    out.push(customErr(v.ctx, { title: "Buying type unavailable", message: "Reservation is only available for Awareness and Engagement campaigns.", field: "buyingType" }));

  // Special ad categories
  if (c.specialAdCategories.length) {
    if (!c.specialAdCategoryCountries.length) {
      if (full(v)) out.push(err(v.ctx, "specialAdCountryRequired", {}, "specialAdCategoryCountries"));
    }
    for (const code of c.specialAdCategoryCountries)
      if (!COUNTRIES.some((x) => x.key === code)) out.push(customErr(v.ctx, { title: "Invalid country", message: `"${code}" isn't a valid country.`, field: "specialAdCategoryCountries" }));
    if (c.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS")) {
      const blocked = c.specialAdCategoryCountries.filter((x) => SPECIAL_AD_CATEGORIES.ISSUES_ELECTIONS_POLITICS.blockedCountries.includes(x));
      if (blocked.length) out.push(customErr(v.ctx, { title: "Country unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.countryBlocked, field: "specialAdCategoryCountries" }));
      if (full(v)) {
        const biz = Object.values(state.meta.businesses).find((b) => b.adAccountIds.includes(c.accountId));
        if (biz?.politicalAuthorization.status !== "authorized")
          out.push(customErr(v.ctx, { code: "authorization_required", title: "Authorization required", message: SPECIAL_AD_CATEGORY_MESSAGES.authorizationRequired, field: "specialAdCategories" }));
        else if (!biz.politicalAuthorization.disclaimers.length)
          out.push(customErr(v.ctx, { code: "authorization_required", title: "Add a disclaimer", message: SPECIAL_AD_CATEGORY_MESSAGES.disclaimerRequired, field: "specialAdCategories" }));
      }
    }
  } else if (c.specialAdCategoryCountries.length) {
    out.push(customErr(v.ctx, { title: "Invalid parameter", message: "Countries can only be set when you declare a special ad category.", field: "specialAdCategoryCountries" }));
  }

  // Budget
  if (c.advantageCampaignBudget) {
    if (!c.budget) {
      if (full(v)) out.push(err(v.ctx, "cboBudgetRequired", {}, "budget"));
    } else {
      validateBudgetAmount(v, c.budget, campaignMinDailyBudget(adSets, accountCurrency(state, c.accountId)), c.budget.type === "LIFETIME" ? (c.schedule ?? lifetimeScheduleFromAdSets(adSets)) : null, out, "budget");
    }
    validateBid(v, c, adSets.filter((s) => s.status !== "DELETED").map((s) => s.performanceGoal), out);
    validateBudgetSchedules(v, c.budget, c.budgetSchedules, out);
  } else {
    if (c.budget) out.push(customErr(v.ctx, { title: "Budget is set at the ad set level", message: "Turn on Advantage+ campaign budget to set a budget at the campaign level.", field: "budget" }));
    if (c.budgetSchedules.length) out.push(customErr(v.ctx, { title: "Budget is set at the ad set level", message: "Schedule budget increases on your ad sets, or turn on Advantage+ campaign budget.", field: "budgetSchedules" }));
    if (c.bidStrategy) out.push(customErr(v.ctx, { title: "Bid strategy is set at the ad set level", message: "Turn on Advantage+ campaign budget to set a bid strategy at the campaign level.", field: "bidStrategy" }));
  }
  if (c.spendCap !== null) {
    if (c.spendCap < CAMPAIGN_SPENDING_LIMIT_MIN_USD)
      out.push(customErr(v.ctx, { title: "Spending limit too low", message: `Your campaign spending limit must be at least ${formatMoney(CAMPAIGN_SPENDING_LIMIT_MIN_USD)}.`, field: "spendCap" }));
    const spent = published?.delivery.lifetimeSpend ?? 0;
    if (c.spendCap < spent) out.push(customErr(v.ctx, { title: "Spending limit too low", message: `Your campaign spending limit can't be lower than the amount already spent (${formatMoney(spent)}).`, field: "spendCap" }));
  }
  if (c.catalogId) {
    if (c.objective !== "OUTCOME_SALES" && c.objective !== "OUTCOME_APP_PROMOTION" && c.objective !== "OUTCOME_LEADS")
      out.push(customErr(v.ctx, { title: "Catalog unavailable", message: "Advantage+ catalog ads are available for Sales, App promotion and Leads campaigns.", field: "catalogId" }));
    const cat = state.meta.catalogs[c.catalogId];
    if (!cat) out.push(err(v.ctx, "notFound", { id: c.catalogId }, "catalogId"));
    else {
      if (!cat.accountIds.includes(c.accountId) && !state.meta.businesses[cat.businessId]?.adAccountIds.includes(c.accountId))
        out.push(err(v.ctx, "wrongAccount", { kind: "catalog" }, "catalogId"));
      if (full(v) && !Object.values(state.meta.products).some((p) => p.catalogId === cat.id)) out.push(err(v.ctx, "catalogEmpty", {}, "catalogId"));
    }
  }
  if (c.schedule && c.schedule.endTime && c.schedule.endTime <= c.schedule.startTime) out.push(err(v.ctx, "endBeforeStart", {}, "schedule.endTime"));
  return out;
}

function lifetimeScheduleFromAdSets(adSets: MetaAdSetEditable[]): { startTime: string; endTime: string | null } | null {
  const live = adSets.filter((s) => s.status !== "DELETED");
  if (!live.length) return null;
  const start = live.map((s) => s.schedule.startTime).sort()[0]!;
  const ends = live.map((s) => s.schedule.endTime);
  if (ends.some((e) => !e)) return { startTime: start, endTime: null };
  return { startTime: start, endTime: (ends as string[]).sort().at(-1)! };
}

// ---------------------------------------------------------------------------------------------
// Ad set
// ---------------------------------------------------------------------------------------------

export function validateAudience(
  v: VCtx,
  a: MetaAudienceTargeting,
  campaign: MetaCampaignEditable & { accountId: string },
  out: SimError[],
  prefix = "audience",
) {
  const { state } = v;
  const f = (p: string) => `${prefix}.${p}`;
  if (!a.locations.include.length) {
    if (full(v)) out.push(err(v.ctx, "locationRequired", {}, f("locations.include")));
  }
  if (a.locations.include.length + a.locations.exclude.length > LOCATIONS_PER_AD_SET)
    out.push(customErr(v.ctx, { title: "Too many locations", message: `You can add up to ${LOCATIONS_PER_AD_SET} locations to an ad set.`, field: f("locations.include") }));
  a.locations.include.forEach((l, i) => {
    if (l.radius !== null) {
      const mi = l.radiusUnit === "kilometer" ? l.radius / 1.609 : l.radius;
      if (l.radiusUnit === "kilometer" ? l.radius < RADIUS_LIMITS.minKm || l.radius > RADIUS_LIMITS.maxKm : mi < RADIUS_LIMITS.minMiles || mi > RADIUS_LIMITS.maxMiles)
        out.push(customErr(v.ctx, { title: "Invalid radius", message: l.radiusUnit === "kilometer" ? `Radius must be between ${RADIUS_LIMITS.minKm} and ${RADIUS_LIMITS.maxKm} km.` : `Radius must be between ${RADIUS_LIMITS.minMiles} and ${RADIUS_LIMITS.maxMiles} miles.`, field: f(`locations.include.${i}.radius`) }));
    }
  });
  if (a.ageMin < AGE_LIMITS.min || a.ageMax > AGE_LIMITS.max || a.ageMin > a.ageMax) out.push(err(v.ctx, "ageRange", {}, f("ageMin")));
  if (a.advantageAudience && a.minAgeControl > ADVANTAGE_AUDIENCE.maxMinimumAgeControl) out.push(err(v.ctx, "advantageAgeMin", {}, f("minAgeControl")));
  if (a.detailedTargetingExclusions.length) out.push(err(v.ctx, "detailedExclusionsRemoved", {}, f("detailedTargetingExclusions")));
  for (const lang of a.languages)
    if (!META_LANGUAGES.some((l) => l.key === lang)) out.push(customErr(v.ctx, { title: "Invalid language", message: `Language ${lang} isn't available.`, field: f("languages") }));
  a.detailedTargeting.forEach((group, gi) =>
    group.forEach((item, ii) => {
      if (!findDetailedTargetingOption(item.id))
        out.push(customErr(v.ctx, { title: "Option unavailable", message: `The detailed targeting option "${item.name}" is no longer available. Remove it to continue.`, field: f(`detailedTargeting.${gi}.${ii}`) }));
    }),
  );
  const checkAudiences = (ids: string[], key: string) =>
    ids.forEach((id, i) => {
      const ca = state.meta.customAudiences[id];
      if (!ca || ca.status === "deleted") out.push(err(v.ctx, "notFound", { id }, f(`${key}.${i}`)));
      else if (ca.accountId !== campaign.accountId) out.push(err(v.ctx, "wrongAccount", { kind: "audience" }, f(`${key}.${i}`)));
      else if (ca.status !== "ready" && !(ca.status === "populating" && !full(v)) && ca.status !== "expiring")
        out.push(err(v.ctx, "customAudienceNotReady", { name: ca.name }, f(`${key}.${i}`)));
    });
  checkAudiences(a.customAudienceIds, "customAudienceIds");
  checkAudiences(a.excludedCustomAudienceIds, "excludedCustomAudienceIds");

  // Special ad categories (housing / employment / financial)
  const restricted = campaign.specialAdCategories.some((c) => SPECIAL_AD_CATEGORIES[c].restrictsTargeting);
  if (restricted) {
    const R = RESTRICTED_CATEGORY_RULES;
    if (!a.advantageAudience && (a.ageMin !== R.ageMin || a.ageMax !== R.ageMax))
      out.push(customErr(v.ctx, { title: "Age can't be changed", message: SPECIAL_AD_CATEGORY_MESSAGES.ageLocked, field: f("ageMin") }));
    if (a.advantageAudience && a.minAgeControl !== 18) out.push(customErr(v.ctx, { title: "Age can't be changed", message: SPECIAL_AD_CATEGORY_MESSAGES.ageLocked, field: f("minAgeControl") }));
    if (a.gender !== "all") out.push(customErr(v.ctx, { title: "Gender can't be changed", message: SPECIAL_AD_CATEGORY_MESSAGES.genderLocked, field: f("gender") }));
    a.locations.include.forEach((l, i) => {
      if ((R.disallowedLocationTypes as readonly string[]).includes(l.type))
        out.push(customErr(v.ctx, { title: "Location unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.zipNotAllowed, field: f(`locations.include.${i}`) }));
      if ((l.type === "city" || l.type === "pin") && l.radius !== null) {
        const eu = EU.has(l.countryCode);
        const tooSmall = l.radiusUnit === "kilometer" ? l.radius < (eu ? R.minRadiusKmEurope : R.minRadiusKm) : l.radius < R.minRadiusMiles;
        if (tooSmall) out.push(customErr(v.ctx, { title: "Radius too small", message: SPECIAL_AD_CATEGORY_MESSAGES.radiusTooSmall, field: f(`locations.include.${i}.radius`) }));
      }
    });
    if (a.locations.exclude.length) out.push(customErr(v.ctx, { title: "Exclusions unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.exclusionsNotAllowed, field: f("locations.exclude") }));
    // Custom and lookalike audience exclusions ("audience exclusion targeting") aren't available.
    if (!R.allowCustomAudienceExclusion && a.excludedCustomAudienceIds.length) out.push(customErr(v.ctx, { title: "Exclusions unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.audienceExclusionsNotAllowed, field: f("excludedCustomAudienceIds") }));
    if (a.customAudienceIds.some((id) => state.meta.customAudiences[id]?.type === "lookalike") || a.advantageLookalike)
      out.push(err(v.ctx, "lookalikeInSpecialCategory", {}, f("customAudienceIds")));
    if (a.savedAudienceId) out.push(customErr(v.ctx, { title: "Saved audiences unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.savedAudienceNotAllowed, field: f("savedAudienceId") }));
    a.detailedTargeting.forEach((group, gi) =>
      group.forEach((item, ii) => {
        const opt = findDetailedTargetingOption(item.id);
        if (opt && (!opt.allowedInSpecialAdCategories || opt.type !== "interests"))
          out.push(customErr(v.ctx, { title: "Option unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.interestNotAllowed, field: f(`detailedTargeting.${gi}.${ii}`) }));
      }),
    );
    if (a.detailedTargeting.length > 1) out.push(customErr(v.ctx, { title: "Narrowing unavailable", message: "Narrowing your audience isn't available for ads in a special ad category.", field: f("detailedTargeting") }));
  }
  if (campaign.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS") && audienceCountries(a).some((c) => EU.has(c)))
    out.push(customErr(v.ctx, { title: "Location unavailable", message: SPECIAL_AD_CATEGORY_MESSAGES.countryBlocked, field: f("locations.include") }));
  if (campaign.specialAdCategoryCountries.length && full(v)) {
    const outside = audienceCountries(a).filter((c) => !campaign.specialAdCategoryCountries.includes(c));
    if (outside.length)
      out.push(customErr(v.ctx, { title: "Location outside your special ad category countries", message: `Your audience includes ${outside.join(", ")}, which isn't one of the countries you selected for your special ad category.`, field: f("locations.include") }));
  }
}

export function validateAdSet(
  v: VCtx,
  s: MetaAdSetEditable & { id: string; accountId: string; campaignId: string },
  campaign: MetaCampaignEditable & { id: string; accountId: string },
  published: MetaAdSet | null,
  siblings: MetaAdSetEditable[],
): SimError[] {
  const out: SimError[] = [];
  const { state } = v;
  validName(v, s.name, "adset", out);
  const obj = OBJECTIVES[campaign.objective];
  const loc = s.conversionLocation;
  const expectedLocations = obj.conversionLocations.length ? obj.conversionLocations : ["NONE"];
  if (!(expectedLocations as string[]).includes(loc)) out.push(err(v.ctx, "conversionLocationNotAllowed", {}, "conversionLocation"));
  else if (!goalsFor(campaign.objective, loc).includes(s.performanceGoal)) out.push(err(v.ctx, "goalNotAllowed", {}, "performanceGoal"));
  const goal = PERFORMANCE_GOALS[s.performanceGoal];

  // Conversion event
  if (goal.requiresConversionEvent) {
    const ev = s.conversionEvent;
    const appGoal = s.performanceGoal === "APP_EVENTS" || (s.performanceGoal === "VALUE" && loc === "APP");
    if (!ev) {
      if (full(v)) out.push(err(v.ctx, appGoal ? "appRequired" : "conversionEventRequired", {}, "conversionEvent"));
    } else if (appGoal) {
      if (!ev.appId && !s.appId && full(v)) out.push(err(v.ctx, "appRequired", {}, "conversionEvent.appId"));
    } else if (LOCATIONS_USING_DATASET.includes(loc) || s.performanceGoal === "QUALITY_LEAD") {
      if (!ev.datasetId) {
        if (full(v)) out.push(err(v.ctx, "datasetRequired", {}, "conversionEvent.datasetId"));
      } else {
        const ds = state.meta.datasets[ev.datasetId];
        if (!ds) out.push(err(v.ctx, "notFound", { id: ev.datasetId }, "conversionEvent.datasetId"));
        else if (!ds.accountIds.includes(s.accountId)) out.push(err(v.ctx, "datasetNotConnected", {}, "conversionEvent.datasetId"));
      }
      if (ev.eventName === "custom_conversion") {
        const cc = ev.customConversionId ? state.meta.customConversions[ev.customConversionId] : undefined;
        if (!ev.customConversionId) {
          if (full(v)) out.push(err(v.ctx, "conversionEventRequired", {}, "conversionEvent.customConversionId"));
        } else if (!cc || cc.status === "archived") out.push(err(v.ctx, "notFound", { id: ev.customConversionId }, "conversionEvent.customConversionId"));
        else if (cc.accountId !== s.accountId) out.push(err(v.ctx, "wrongAccount", { kind: "custom conversion" }, "conversionEvent.customConversionId"));
      } else if (ev.eventName.startsWith("fb_mobile")) out.push(err(v.ctx, "conversionEventRequired", {}, "conversionEvent.eventName"));
    }
  }
  if (LOCATIONS_REQUIRING_PAGE.includes(loc) || s.performanceGoal === "PAGE_LIKES") {
    if (!s.pageId) {
      if (full(v)) out.push(err(v.ctx, "pageRequired", {}, "pageId"));
    } else if (!state.meta.pages[s.pageId]) out.push(err(v.ctx, "notFound", { id: s.pageId }, "pageId"));
  }
  if (LOCATIONS_REQUIRING_APP.includes(loc) || campaign.objective === "OUTCOME_APP_PROMOTION") {
    if (!s.appId) {
      if (full(v)) out.push(err(v.ctx, "appRequired", {}, "appId"));
    } else if (!state.meta.apps[s.appId]) out.push(err(v.ctx, "notFound", { id: s.appId }, "appId"));
  }
  if (loc === "MESSAGING_APPS") {
    if (!s.messagingApps.length && full(v))
      out.push(customErr(v.ctx, { title: "Select a messaging app", message: "Select at least one message destination: Messenger, Instagram or WhatsApp.", field: "messagingApps" }));
    if (s.messagingApps.includes("whatsapp") && s.pageId && !state.meta.pages[s.pageId]?.whatsappNumber)
      out.push(customErr(v.ctx, { title: "Connect WhatsApp", message: "Connect a WhatsApp Business account to your Facebook Page to use WhatsApp as a message destination.", field: "messagingApps" }));
  }

  // Budget & bidding
  const dailyMin = minDailyBudget(s.performanceGoal, s.billingEvent, accountCurrency(state, s.accountId));
  if (!goal.billingEvents.includes(s.billingEvent))
    out.push(customErr(v.ctx, { title: "Billing event unavailable", message: `You can't be charged per ${s.billingEvent.toLowerCase().replace(/_/g, " ")} with the performance goal "${goal.label}".`, field: "billingEvent" }));
  if (campaign.advantageCampaignBudget) {
    if (s.budget) out.push(err(v.ctx, "adSetBudgetWithCbo", {}, "budget"));
    if (s.bidStrategy) out.push(customErr(v.ctx, { title: "Bid strategy is set at the campaign level", message: "Your campaign uses Advantage+ campaign budget, so the bid strategy is set at the campaign level.", field: "bidStrategy" }));
    if (s.budgetSchedules.length) out.push(customErr(v.ctx, { title: "Budget is set at the campaign level", message: "Schedule budget increases on the campaign when it uses Advantage+ campaign budget.", field: "budgetSchedules" }));
    if (s.spendLimits && campaign.budget) {
      const { min, max } = s.spendLimits;
      if (min !== null && max !== null && min > max)
        out.push(customErr(v.ctx, { title: "Invalid spend limits", message: "Your minimum spend limit can't be more than your maximum spend limit.", field: "spendLimits.min" }));
      if (max !== null && max > campaign.budget.amount)
        out.push(customErr(v.ctx, { title: "Invalid spend limits", message: "Your maximum spend limit can't be more than your campaign budget.", field: "spendLimits.max" }));
      const sumMin = [s, ...siblings.filter((x) => x !== s && x.status !== "DELETED")].reduce((acc, x) => acc + (x.spendLimits?.min ?? 0), 0);
      if (sumMin > campaign.budget.amount) out.push(err(v.ctx, "spendLimitsExceedBudget", {}, "spendLimits.min"));
    }
    if (campaign.budget?.type === "LIFETIME" && full(v) && !s.schedule.endTime && !campaign.schedule?.endTime) out.push(err(v.ctx, "lifetimeNeedsEndDate", {}, "schedule.endTime"));
  } else {
    if (s.spendLimits && (s.spendLimits.min !== null || s.spendLimits.max !== null))
      out.push(customErr(v.ctx, { title: "Spend limits unavailable", message: "Ad set spend limits are only available when your campaign uses Advantage+ campaign budget.", field: "spendLimits" }));
    if (!s.budget) {
      if (full(v)) out.push(err(v.ctx, "adSetBudgetRequired", {}, "budget"));
    } else validateBudgetAmount(v, s.budget, dailyMin, s.schedule, out, "budget");
    validateBid(v, s, [s.performanceGoal], out);
    validateBudgetSchedules(v, s.budget, s.budgetSchedules, out);
    if (published?.publishedAt) {
      if (published.budget && s.budget && published.budget.type !== s.budget.type) out.push(err(v.ctx, "budgetTypeMismatch", { level: "ad set" }, "budget.type"));
      if (s.budget?.type === "LIFETIME" && s.budget.amount < published.delivery.lifetimeSpend)
        out.push(err(v.ctx, "budgetBelowSpent", { spent: formatMoney(published.delivery.lifetimeSpend) }, "budget.amount"));
    }
  }
  if (s.roasGoal !== null && !campaign.advantageCampaignBudget && s.performanceGoal !== "VALUE") out.push(err(v.ctx, "roasNeedsValue", {}, "roasGoal"));

  // Schedule
  if (s.schedule.endTime && s.schedule.endTime <= s.schedule.startTime) out.push(err(v.ctx, "endBeforeStart", {}, "schedule.endTime"));
  else if (s.schedule.endTime && s.schedule.endTime <= v.now && (!published || published.schedule.endTime !== s.schedule.endTime)) out.push(err(v.ctx, "endInPast", {}, "schedule.endTime"));
  if (published?.publishedAt && published.schedule.startTime <= v.now && s.schedule.startTime !== published.schedule.startTime)
    out.push(customErr(v.ctx, { title: "Start date can't be changed", message: "You can't change the start date of an ad set that has already started running.", field: "schedule.startTime" }));
  const budgetType = campaign.advantageCampaignBudget ? campaign.budget?.type : s.budget?.type;
  if (s.dayparting.length) {
    if (budgetType !== "LIFETIME") out.push(err(v.ctx, "daypartingNeedsLifetime", {}, "dayparting"));
    s.dayparting.forEach((d, i) => {
      if (d.endMinute <= d.startMinute || d.startMinute % 60 || d.endMinute % 60)
        out.push(customErr(v.ctx, { title: "Invalid ad schedule", message: "Each ad schedule period must start and end on the hour, and end after it starts.", field: `dayparting.${i}` }));
    });
  }
  if (s.frequencyCap) {
    if (!PERFORMANCE_GOALS[s.performanceGoal].frequencyCap)
      out.push(customErr(v.ctx, { title: "Frequency cap unavailable", message: 'Frequency caps are only available with the performance goal "Maximize reach of ads".', field: "frequencyCap" }));
    else if (s.frequencyCap.impressions < 1 || s.frequencyCap.impressions > 90 || s.frequencyCap.days < 1 || s.frequencyCap.days > 90)
      out.push(customErr(v.ctx, { title: "Invalid frequency cap", message: "Frequency cap must be between 1 and 90 impressions every 1 to 90 days.", field: "frequencyCap" }));
  }

  // Catalog
  if (campaign.catalogId) {
    if (!s.productSetId) {
      if (full(v)) out.push(err(v.ctx, "productSetRequired", {}, "productSetId"));
    } else {
      const ps = state.meta.productSets[s.productSetId];
      if (!ps) out.push(err(v.ctx, "notFound", { id: s.productSetId }, "productSetId"));
      else if (ps.catalogId !== campaign.catalogId)
        out.push(customErr(v.ctx, { title: "Product set unavailable", message: "This product set belongs to a different catalog than the one selected for your campaign.", field: "productSetId" }));
    }
  } else if (s.productSetId) out.push(err(v.ctx, "catalogRequired", {}, "productSetId"));

  // Audience
  validateAudience(v, s.audience, campaign, out);
  if (campaign.advantagePlusSetup && !s.audience.advantageAudience)
    out.push(customErr(v.ctx, { title: "Advantage+ audience required", message: "Advantage+ campaigns use Advantage+ audience. Turn off Advantage+ to use original audience options.", field: "audience.advantageAudience" }));

  // Placements
  if (s.placements.mode === "manual") {
    if (!s.placements.positions.length) {
      if (full(v)) out.push(err(v.ctx, "placementsRequired", {}, "placements.positions"));
    }
    // Sales, Leads and App promotion: no manual placements at the ad set level any more (Help Center
    // 1546753450586085); placements are only excluded, in the ad account's placement controls by objective.
    // Awareness, Traffic and Engagement keep manual placements. Ad sets that already had manual placements (before
    // the change) keep them until their placements are edited.
    // "Allow limited spending" isn't a placement choice, so toggling it keeps a grandfathered selection.
    const grandfathered = published?.placements.mode === "manual" && same({ ...published.placements, limitedSpend: [] }, { ...s.placements, limitedSpend: [] });
    if (MANUAL_PLACEMENTS_REMOVED_OBJECTIVES.includes(campaign.objective) && !grandfathered && !campaign.advantagePlusSetup)
      out.push(
        customErr(v.ctx, {
          title: "Manual placements aren't available",
          message: `You no longer choose placements manually at the ad set level for ${OBJECTIVES[campaign.objective].label} campaigns. Use Advantage+ placements. To keep ads out of a placement, add a placement exclusion for the ${OBJECTIVES[campaign.objective].label} objective in your ad account's placement controls. It applies to every ${OBJECTIVES[campaign.objective].label} campaign in the account.`,
          field: "placements.mode",
        }),
      );
  }
  if ((s.placements.limitedSpend ?? []).length && !LIMITED_SPEND.objectives.includes(campaign.objective))
    out.push(
      customErr(v.ctx, {
        title: "Limited spending isn't available",
        message: `${LIMITED_SPEND.label} is only available for Sales, Leads, Traffic, Engagement and App promotion campaigns.`,
        field: "placements.limitedSpend",
      }),
    );
  if (campaign.advantagePlusSetup && s.placements.mode !== "advantage")
    out.push(customErr(v.ctx, { title: "Advantage+ placements required", message: "Advantage+ campaigns use Advantage+ placements. Turn off Advantage+ to choose placements manually.", field: "placements.mode" }));

  // Attribution
  if (s.attribution.model === "INCREMENTAL" && !goal.requiresConversionEvent)
    out.push(customErr(v.ctx, { title: "Incremental attribution unavailable", message: "Incremental attribution is only available for ad sets that optimize for conversions.", field: "attribution.model" }));

  // EU DSA
  if (full(v) && audienceCountries(s.audience).some((c) => EU.has(c)) && (!s.dsaBeneficiary?.trim() || !s.dsaPayor?.trim()))
    out.push(err(v.ctx, "beneficiaryRequired", {}, s.dsaBeneficiary?.trim() ? "dsaPayor" : "dsaBeneficiary"));

  if (!published && siblings.filter((x) => x.status !== "DELETED").length > OBJECT_LIMITS.adSetsPerCampaign) out.push(err(v.ctx, "tooManyAdSets", {}, "campaignId"));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Ad
// ---------------------------------------------------------------------------------------------

/** Ad destinations allowed for an ad set's conversion location. */
export function destinationsFor(loc: MetaAdSetEditable["conversionLocation"], goal: MetaAdSetEditable["performanceGoal"]): string[] {
  switch (loc) {
    case "WEBSITE":
    case "WEBSITE_AND_IN_STORE":
      return ["WEBSITE", "INSTANT_EXPERIENCE"];
    case "WEBSITE_AND_APP":
      return ["WEBSITE", "APP"];
    case "APP":
      return ["APP"];
    case "MESSAGING_APPS":
      return ["MESSENGER", "WHATSAPP", "INSTAGRAM_DIRECT"];
    case "INSTANT_FORMS":
    case "INSTANT_FORMS_AND_MESSENGER":
      return ["INSTANT_FORM", "MESSENGER"];
    case "WEBSITE_AND_INSTANT_FORMS":
      return ["WEBSITE", "INSTANT_FORM"];
    case "CALLS":
      return ["PHONE_CALL"];
    case "FACEBOOK_PAGE":
      return ["FACEBOOK_PAGE", "NONE"];
    case "INSTAGRAM_OR_FACEBOOK":
      return goal === "VISIT_INSTAGRAM_PROFILE" ? ["INSTAGRAM_PROFILE"] : ["INSTAGRAM_PROFILE", "FACEBOOK_PAGE"];
    case "ON_YOUR_AD":
    case "NONE":
    default:
      return ["WEBSITE", "NONE", "INSTANT_EXPERIENCE", "FACEBOOK_PAGE", "MESSENGER", "PHONE_CALL"];
  }
}

function checkText(v: VCtx, list: string[], limit: { label: string; max: number; maxOptions: number }, field: string, out: SimError[]) {
  if (list.length > limit.maxOptions) out.push(err(v.ctx, "tooManyTextOptions", { max: limit.maxOptions, field: limit.label.toLowerCase() }, field));
  list.forEach((t, i) => {
    if (t.length > limit.max) out.push(err(v.ctx, "textTooLong", { field: limit.label, max: limit.max.toLocaleString("en-US") }, `${field}.${i}`));
  });
}

function checkMedia(v: VCtx, ref: { kind: string; id: string }, accountId: string, field: string, out: SimError[]) {
  const { state } = v;
  if (ref.kind === "image") {
    const img = state.meta.images[ref.id];
    if (!img) out.push(err(v.ctx, "mediaNotFound", {}, field));
    else if (img.accountId !== accountId) out.push(err(v.ctx, "wrongAccount", { kind: "image" }, field));
  } else {
    const vid = state.meta.videos[ref.id];
    if (!vid) out.push(err(v.ctx, "mediaNotFound", {}, field));
    else if (vid.accountId !== accountId) out.push(err(v.ctx, "wrongAccount", { kind: "video" }, field));
    else if (vid.status !== "ready" && full(v)) out.push(err(v.ctx, vid.status === "error" ? "mediaNotFound" : "videoProcessing", {}, field));
  }
}

export function validateAd(
  v: VCtx,
  ad: MetaAdEditable & { id: string; accountId: string; adSetId: string },
  adSet: MetaAdSetEditable & { id: string },
  campaign: MetaCampaignEditable & { id: string; accountId: string },
  published: MetaAd | null,
): SimError[] {
  const out: SimError[] = [];
  const { state } = v;
  validName(v, ad.name, "ad", out);
  const biz = Object.values(state.meta.businesses).find((b) => b.adAccountIds.includes(ad.accountId));
  // Identity
  if (!ad.identity.pageId) {
    if (full(v)) out.push(err(v.ctx, "identityRequired", {}, "identity.pageId"));
  } else if (!state.meta.pages[ad.identity.pageId]) out.push(err(v.ctx, "notFound", { id: ad.identity.pageId }, "identity.pageId"));
  else if (biz && !biz.pageIds.includes(ad.identity.pageId)) out.push(err(v.ctx, "permission", {}, "identity.pageId"));
  if (ad.identity.instagramAccountId && !state.meta.instagramAccounts[ad.identity.instagramAccountId])
    out.push(err(v.ctx, "notFound", { id: ad.identity.instagramAccountId }, "identity.instagramAccountId"));

  const c = ad.creative;
  // Format
  switch (c.format) {
    case "SINGLE_IMAGE":
    case "SINGLE_VIDEO": {
      if (c.media.length === 0) {
        if (full(v)) out.push(err(v.ctx, "mediaRequired", {}, "creative.media"));
      } else if (c.media.length > 1)
        out.push(customErr(v.ctx, { title: "Too much media", message: "Single image or video ads can have 1 image or video. Use the flexible format to add more.", field: "creative.media" }));
      if (c.media[0] && c.format === "SINGLE_VIDEO" && c.media[0].kind !== "video")
        out.push(customErr(v.ctx, { title: "Add a video", message: "Choose a video for this ad.", field: "creative.media.0" }));
      break;
    }
    case "FLEXIBLE":
      if (c.media.length === 0 && full(v)) out.push(err(v.ctx, "mediaRequired", {}, "creative.media"));
      if (c.media.length > FLEXIBLE_LIMITS.maxMedia) out.push(err(v.ctx, "flexibleMedia", {}, "creative.media"));
      break;
    case "CAROUSEL": {
      const n = c.carousel?.cards.length ?? 0;
      if (n > CAROUSEL_LIMITS.maxCards || (full(v) && n < CAROUSEL_LIMITS.minCards)) out.push(err(v.ctx, "carouselCards", {}, "creative.carousel.cards"));
      c.carousel?.cards.forEach((card, i) => {
        checkMedia(v, card.media, ad.accountId, `creative.carousel.cards.${i}.media`, out);
        if (card.headline.length > TEXT_LIMITS.carouselCardHeadline.max) out.push(err(v.ctx, "textTooLong", { field: "Headline", max: 255 }, `creative.carousel.cards.${i}.headline`));
        if (card.description.length > TEXT_LIMITS.carouselCardDescription.max) out.push(err(v.ctx, "textTooLong", { field: "Description", max: 255 }, `creative.carousel.cards.${i}.description`));
        if (card.url && !isValidUrl(card.url)) out.push(err(v.ctx, "urlInvalid", {}, `creative.carousel.cards.${i}.url`));
      });
      break;
    }
    case "COLLECTION":
      if (!c.collection) {
        if (full(v)) out.push(err(v.ctx, "mediaRequired", {}, "creative.collection.coverMedia"));
      } else {
        checkMedia(v, c.collection.coverMedia, ad.accountId, "creative.collection.coverMedia", out);
        if (full(v) && !c.collection.productSetId && !c.collection.catalogId) out.push(err(v.ctx, "catalogRequired", {}, "creative.collection.catalogId"));
      }
      break;
    case "CATALOG":
      if (!campaign.catalogId) out.push(err(v.ctx, "catalogRequired", {}, "creative.catalog.catalogId"));
      else if (!adSet.productSetId && full(v)) out.push(err(v.ctx, "productSetRequired", {}, "creative.catalog.productSetId"));
      if (c.catalog && campaign.catalogId && c.catalog.catalogId !== campaign.catalogId)
        out.push(customErr(v.ctx, { title: "Catalog mismatch", message: "Your ad must use the catalog selected for the campaign.", field: "creative.catalog.catalogId" }));
      break;
    case "EXISTING_POST": {
      const pid = c.existingPost?.postId;
      if (!pid) {
        if (full(v)) out.push(err(v.ctx, "postNotFound", {}, "creative.existingPost.postId"));
      } else {
        const post = state.meta.posts[pid];
        if (!post || !post.eligibleForAds) out.push(err(v.ctx, "postNotFound", {}, "creative.existingPost.postId"));
        else if (post.pageId && ad.identity.pageId && post.pageId !== ad.identity.pageId && post.platform === "facebook")
          out.push(customErr(v.ctx, { title: "Post unavailable", message: "This post was published by a different Facebook Page than the one selected for your ad.", field: "creative.existingPost.postId" }));
      }
      break;
    }
  }
  if (c.format !== "CAROUSEL" && c.format !== "EXISTING_POST") c.media.forEach((m, i) => checkMedia(v, m, ad.accountId, `creative.media.${i}`, out));
  for (const [k, m] of Object.entries(c.placementCustomizations)) if (m) checkMedia(v, m, ad.accountId, `creative.placementCustomizations.${k}`, out);

  // Text
  checkText(v, c.primaryTexts, TEXT_LIMITS.primaryText, "creative.primaryTexts", out);
  checkText(v, c.headlines, TEXT_LIMITS.headline, "creative.headlines", out);
  checkText(v, c.descriptions, TEXT_LIMITS.description, "creative.descriptions", out);
  if (c.destination.displayLink && c.destination.displayLink.length > TEXT_LIMITS.displayLink.max)
    out.push(err(v.ctx, "textTooLong", { field: "Display link", max: TEXT_LIMITS.displayLink.max }, "creative.destination.displayLink"));
  if (full(v) && c.format !== "EXISTING_POST" && c.format !== "CATALOG" && !c.primaryTexts.some((t) => t.trim()))
    out.push(customErr(v.ctx, { title: "Add primary text", message: "Enter primary text for your ad.", field: "creative.primaryTexts.0" }));

  // Destination
  const dest = c.destination;
  const allowed = destinationsFor(adSet.conversionLocation, adSet.performanceGoal);
  if (!allowed.includes(dest.type))
    out.push(customErr(v.ctx, { title: "Destination unavailable", message: `This destination isn't available for the "${adSet.conversionLocation.toLowerCase().replace(/_/g, " ")}" conversion location of your ad set.`, field: "creative.destination.type" }));
  if (dest.type === "WEBSITE" && c.format !== "EXISTING_POST") {
    const needsUrl = adSet.conversionLocation !== "ON_YOUR_AD" && adSet.conversionLocation !== "NONE";
    if (!dest.url) {
      if (full(v) && (needsUrl || c.callToAction !== "NO_BUTTON")) out.push(err(v.ctx, "urlRequired", {}, "creative.destination.url"));
    } else if (!isValidUrl(dest.url)) out.push(err(v.ctx, "urlInvalid", {}, "creative.destination.url"));
  }
  if (dest.type === "INSTANT_FORM") {
    const form = dest.leadFormId ? state.meta.leadForms[dest.leadFormId] : undefined;
    if (!dest.leadFormId) {
      if (full(v)) out.push(err(v.ctx, "leadFormRequired", {}, "creative.destination.leadFormId"));
    } else if (!form) out.push(err(v.ctx, "notFound", { id: dest.leadFormId }, "creative.destination.leadFormId"));
    else if (full(v) && (form.status !== "published" || (ad.identity.pageId && form.pageId !== ad.identity.pageId)))
      out.push(err(v.ctx, "leadFormRequired", {}, "creative.destination.leadFormId"));
  }
  if (dest.type === "PHONE_CALL" && full(v) && !/^\+?[\d\s().-]{7,20}$/.test(dest.phoneNumber ?? ""))
    out.push(customErr(v.ctx, { title: "Enter a phone number", message: "Enter a valid phone number for people to call.", field: "creative.destination.phoneNumber" }));
  if (dest.type === "APP" && full(v) && !(dest.appId ?? adSet.appId)) out.push(err(v.ctx, "appRequired", {}, "creative.destination.appId"));
  const ctas = CTAS_BY_DESTINATION[dest.type] ?? CTAS_BY_DESTINATION.NONE!;
  if (c.format !== "EXISTING_POST" && !ctas.includes(c.callToAction)) out.push(err(v.ctx, "ctaNotAllowed", { cta: CTA_LABELS[c.callToAction] }, "creative.callToAction"));

  // Placement / format compatibility (manual placements)
  if (adSet.placements.mode === "manual" && adSet.placements.positions.length && c.media.length && (c.format === "SINGLE_IMAGE" || c.format === "SINGLE_VIDEO")) {
    const kind = c.media[0]!.kind;
    const bad = adSet.placements.positions.filter((p) => (kind === "image" ? !PLACEMENTS[p].supportsImage : !PLACEMENTS[p].supportsVideo));
    if (bad.length === adSet.placements.positions.length) out.push(err(v.ctx, "placementFormatMismatch", { placement: PLACEMENTS[bad[0]!].label }, "creative.media.0"));
  }
  if (c.format === "CAROUSEL" && adSet.placements.mode === "manual" && adSet.placements.positions.length && adSet.placements.positions.every((p) => !PLACEMENTS[p].supportsCarousel))
    out.push(err(v.ctx, "placementFormatMismatch", { placement: PLACEMENTS[adSet.placements.positions[0]!].label }, "creative.format"));

  // Tracking
  if (ad.tracking.urlParameters.length > TEXT_LIMITS.urlParameters.max) out.push(err(v.ctx, "textTooLong", { field: "URL parameters", max: 1024 }, "tracking.urlParameters"));
  if (ad.tracking.datasetId) {
    const ds = state.meta.datasets[ad.tracking.datasetId];
    if (!ds) out.push(err(v.ctx, "notFound", { id: ad.tracking.datasetId }, "tracking.datasetId"));
    else if (!ds.accountIds.includes(ad.accountId)) out.push(err(v.ctx, "datasetNotConnected", {}, "tracking.datasetId"));
  }
  if (full(v) && PERFORMANCE_GOALS[adSet.performanceGoal].requiresConversionEvent && LOCATIONS_USING_DATASET.includes(adSet.conversionLocation) && !ad.tracking.websiteEvents)
    out.push(customErr(v.ctx, { title: "Website events required", message: "Turn on website events tracking. Your ad set optimizes for a website conversion.", field: "tracking.websiteEvents" }));

  // Limits
  if (!published) {
    const count = adsOf(state, ad.adSetId).filter((a) => a.status !== "ARCHIVED" && a.id !== ad.id).length + 1;
    if (count > ADS_PER_AD_SET_LIMIT) out.push(err(v.ctx, "tooManyAds", {}, "adSetId"));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Warnings (meta.drafts.validate)
// ---------------------------------------------------------------------------------------------

export function adWarnings(ad: MetaAdEditable, adSet: MetaAdSetEditable, state: SimState): ValidationWarning[] {
  const w: ValidationWarning[] = [];
  const c = ad.creative;
  const long = (list: string[], lim: number, label: string, field: string) =>
    list.forEach((t, i) => {
      if (t.length > lim) w.push({ message: `${label} is longer than ${lim} characters and may be cut off in some placements.`, field: `${field}.${i}` });
    });
  long(c.primaryTexts, TEXT_LIMITS.primaryText.recommended, "Primary text", "creative.primaryTexts");
  long(c.headlines, TEXT_LIMITS.headline.recommended, "Headline", "creative.headlines");
  long(c.descriptions, TEXT_LIMITS.description.recommended, "Description", "creative.descriptions");
  if (adSet.placements.mode === "advantage" && c.media.length && !c.placementCustomizations.stories_status_reels) {
    const has916 = c.media.some((m) => {
      if (m.kind === "image") {
        const img = state.meta.images[m.id];
        return img ? img.height / img.width > 1.6 : false;
      }
      const vid = state.meta.videos[m.id];
      return vid ? vid.height / vid.width > 1.6 : false;
    });
    if (!has916) w.push({ message: "Add 9:16 media to look better in Stories and Reels placements.", field: "creative.media" });
  }
  if (c.destination.type === "WEBSITE" && !ad.tracking.urlParameters) w.push({ message: "Add URL parameters (like UTM tags) to track traffic from this ad in your analytics tools.", field: "tracking.urlParameters" });
  return w;
}

export function adSetWarnings(s: MetaAdSetEditable, campaign: MetaCampaignEditable, published: MetaAdSet | null, sig: string[]): ValidationWarning[] {
  const w: ValidationWarning[] = [];
  if (published?.publishedAt && sig.length && PERFORMANCE_GOALS[s.performanceGoal].learningPhase) w.push({ message: LEARNING_MESSAGES.willReenter, field: sig[0] });
  const budget = campaign.advantageCampaignBudget ? campaign.budget : s.budget;
  const bid = campaign.advantageCampaignBudget ? campaign.bidAmount : s.bidAmount;
  if (budget?.type === "DAILY" && bid && budget.amount < bid * 5)
    w.push({ message: `Your daily budget is low compared to your ${campaign.advantageCampaignBudget ? "campaign" : "ad set"} cost per result goal. Ad sets usually need a budget of at least 5 times the goal to exit the learning phase.`, field: "budget.amount" });
  if (budget?.type === "DAILY" && PERFORMANCE_GOALS[s.performanceGoal].frequency === "low" && budget.amount < 10)
    w.push({ message: "Your budget may be too low to get enough conversions to exit the learning phase.", field: "budget.amount" });
  if (!s.audience.advantageAudience && s.audience.detailedTargeting.length > 1) w.push({ message: "Narrowing your audience can make results more expensive. Try Advantage+ audience.", field: "audience.detailedTargeting" });
  if (s.placements.mode === "manual") w.push({ message: "Advantage+ placements usually get more results for your budget.", field: "placements.mode" });
  return w;
}

export function campaignWarnings(c: MetaCampaignEditable, published: MetaCampaign | null, sig: string[], adSetCount: number): ValidationWarning[] {
  const w: ValidationWarning[] = [];
  if (published?.publishedAt && sig.length && c.advantageCampaignBudget) w.push({ message: `This edit will cause the ad sets in this campaign to re-enter the learning phase.`, field: sig[0] });
  if (adSetCount === 0) w.push({ message: "This campaign doesn't have any ad sets, so it won't deliver.", field: "campaignId" });
  return w;
}

export { adSetsOf };

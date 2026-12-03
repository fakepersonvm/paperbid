// OWNER: meta commands team. Custom audiences (all sources), lookalikes, customer lists, saved audiences.
//
// Sources (verified 2026-11): see spec/audiences.ts header. Custom audiences need >= 100 matched
// people to deliver; up to 500 custom audiences per ad account; website retention up to 180 days,
// Meta sources up to 365; lookalikes 1-10% of the ad set's locations (no country picked any more), populate
// in up to 3 days, up to 6 per create.
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { addHours } from "../../core/time.ts";
import { newMetaId } from "../model.ts";
import { CUSTOM_AUDIENCE_SOURCES, CUSTOM_AUDIENCE_SOURCE_INFO, AUDIENCE_LIMITS, CUSTOMER_LIST_IDENTIFIERS, type MetaCustomAudienceSource } from "../spec/audiences.ts";
import { COUNTRIES } from "../spec/targeting.ts";
import type { MetaAudienceRule, MetaAudienceTargeting, MetaCustomAudience, MetaCampaignEditable } from "../types.ts";
import { zId, zAudience, err, raise, failCustom, metaAccount, normalizeAudience, applyAudienceInput, brandCountry } from "./shared.ts";
import { estimateTargetingSize } from "./audience-size.ts";
import { validateAudience, type VCtx } from "./validate.ts";

const zRule = z.object({
  option: z.string().optional().describe("Rule option for the source, e.g. 'all_website_visitors', 'people_who_visited_specific_pages', 'everyone_who_engaged', 'watched_thruplay', 'submitted'."),
  sourceIds: z.array(z.string()).optional().describe("Dataset, app, Page, Instagram account, lead form, catalog or video ids the audience is built from."),
  retentionDays: z.number().int().positive().nullable().optional(),
  urlRules: z.array(z.object({ operator: z.enum(["contains", "equals", "not_contains"]), value: z.string().min(1).max(500) })).max(50).optional(),
  events: z.array(z.string()).max(50).optional(),
  customerList: z.object({ rows: z.number().int().min(1).max(10_000_000), identifiers: z.array(z.enum(CUSTOMER_LIST_IDENTIFIERS)).min(1), includesValue: z.boolean().optional() }).nullable().optional(),
  exclude: z.object({ option: z.string(), retentionDays: z.number().int().positive().nullable() }).nullable().optional(),
});
type RuleInput = z.infer<typeof zRule>;

function activeAudiences(state: SimState, accountId: string) {
  return Object.values(state.meta.customAudiences).filter((a) => a.accountId === accountId && a.status !== "deleted");
}

function populateHours(ctx: Ctx, source: MetaCustomAudienceSource | "LOOKALIKE"): number {
  if (source === "LOOKALIKE") return ctx.rng.range(AUDIENCE_LIMITS.lookalike.populateHoursMin, AUDIENCE_LIMITS.lookalike.populateHoursMax);
  if (source === "CUSTOMER_LIST") return ctx.rng.range(AUDIENCE_LIMITS.customerListPopulateHours.min, AUDIENCE_LIMITS.customerListPopulateHours.max);
  return ctx.rng.range(AUDIENCE_LIMITS.websitePopulateHours.min, AUDIENCE_LIMITS.websitePopulateHours.max);
}

/** Validate and normalize a rule for a source. */
function buildRule(state: SimState, ctx: Ctx, accountId: string, source: MetaCustomAudienceSource, r: RuleInput, acceptTerms: boolean): MetaAudienceRule {
  const info = CUSTOM_AUDIENCE_SOURCE_INFO[source];
  const option = r.option ?? info.ruleOptions[0]!;
  if (!info.ruleOptions.includes(option)) failCustom(ctx, { title: "Invalid rule", message: `"${option}" isn't available for ${info.label} audiences. Choose one of: ${info.ruleOptions.join(", ")}.`, field: "rule.option" });
  const retention = info.maxRetentionDays === null ? null : (r.retentionDays ?? info.defaultRetentionDays);
  if (retention !== null && info.maxRetentionDays !== null && retention > info.maxRetentionDays) raise(err(ctx, "retentionTooLong", { max: info.maxRetentionDays }, "rule.retentionDays"));
  const settings = state.meta.accounts[accountId]!;
  const business = state.meta.businesses[settings.businessId]!;
  const sourceIds = [...new Set(r.sourceIds ?? [])];
  const check = (exists: (id: string) => boolean, kind: string) => {
    if (!sourceIds.length) failCustom(ctx, { title: "Choose a source", message: `Choose the ${kind} to build this audience from.`, field: "rule.sourceIds" });
    sourceIds.forEach((id, i) => {
      if (!exists(id)) raise(err(ctx, "notFound", { id }, `rule.sourceIds.${i}`));
    });
  };
  switch (source) {
    case "WEBSITE":
    case "OFFLINE_ACTIVITY":
      check((id) => !!state.meta.datasets[id]?.accountIds.includes(accountId), "dataset");
      break;
    case "APP_ACTIVITY":
      check((id) => business.appIds.includes(id), "app");
      break;
    case "CATALOG":
      check((id) => business.catalogIds.includes(id), "catalog");
      break;
    case "VIDEO":
      check((id) => state.meta.videos[id]?.accountId === accountId, "videos");
      break;
    case "LEAD_FORM":
      check((id) => !!state.meta.leadForms[id] && business.pageIds.includes(state.meta.leadForms[id]!.pageId), "lead forms");
      break;
    case "INSTAGRAM_ACCOUNT":
      check((id) => business.instagramAccountIds.includes(id), "Instagram account");
      break;
    case "SHOPPING":
      check((id) => business.pageIds.includes(id) || business.instagramAccountIds.includes(id), "Page or Instagram account");
      break;
    case "CUSTOMER_LIST":
      if (!acceptTerms) raise(err(ctx, "termsRequired", {}, "acceptTerms"));
      if (!r.customerList) failCustom(ctx, { title: "Upload a customer list", message: "Upload a file with at least one identifier, like email or phone number.", field: "rule.customerList" });
      break;
    default:
      check((id) => business.pageIds.includes(id), "Facebook Page");
  }
  if (source === "WEBSITE" && option === "people_who_visited_specific_pages" && !(r.urlRules?.length))
    failCustom(ctx, { title: "Add a URL rule", message: "Add at least one URL rule, like URL contains /pricing.", field: "rule.urlRules" });
  if (option === "from_your_events" && !(r.events?.length))
    failCustom(ctx, { title: "Choose an event", message: "Choose at least one event.", field: "rule.events" });
  if (r.exclude && !info.ruleOptions.includes(r.exclude.option)) failCustom(ctx, { title: "Invalid exclusion", message: `"${r.exclude.option}" isn't available for ${info.label} audiences.`, field: "rule.exclude.option" });
  if (r.exclude?.retentionDays && info.maxRetentionDays && r.exclude.retentionDays > info.maxRetentionDays) raise(err(ctx, "retentionTooLong", { max: info.maxRetentionDays }, "rule.exclude.retentionDays"));
  return {
    option,
    sourceIds,
    retentionDays: retention,
    urlRules: r.urlRules ?? [],
    events: r.events ?? [],
    customerList: r.customerList ? { rows: r.customerList.rows, identifiers: [...new Set(r.customerList.identifiers)], includesValue: !!r.customerList.includesValue } : null,
    exclude: r.exclude ?? null,
  };
}

function usedInActiveAdSets(state: SimState, audienceId: string) {
  return Object.values(state.meta.adSets).filter(
    (s) => s.publishedAt !== null && s.status === "ACTIVE" && (s.audience.customAudienceIds.includes(audienceId) || s.audience.excludedCustomAudienceIds.includes(audienceId)),
  );
}

const lookalikeName = (countries: string[], start: number, end: number, source: string) => `Lookalike (${countries.length ? `${countries.join(", ")}, ` : ""}${start === 0 ? `${end}%` : `${start}% to ${end}%`}) - ${source}`;

export const audienceCommands: CommandDef[] = [
  defineCommand({
    type: "meta.audience.createCustom",
    description:
      "Create a custom audience. Your sources: WEBSITE (dataset, up to 180 days), CUSTOMER_LIST (counts only, accept the Custom Audience terms), APP_ACTIVITY, OFFLINE_ACTIVITY, CATALOG. Meta sources (up to 365 days): VIDEO, LEAD_FORM, INSTANT_EXPERIENCE, SHOPPING, INSTAGRAM_ACCOUNT, FACEBOOK_PAGE, EVENTS, FACEBOOK_LISTINGS, MESSAGING. The audience is 'Populating' for a while; it needs at least 100 people to deliver. Limit 500 per ad account. Returns {id}.",
    schema: z.object({
      accountId: zId,
      name: z.string().min(1).max(200),
      description: z.string().max(500).optional(),
      source: z.enum(CUSTOM_AUDIENCE_SOURCES),
      rule: zRule.default({}),
      acceptTerms: z.boolean().default(false),
    }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      if (activeAudiences(draft, p.accountId).length >= AUDIENCE_LIMITS.customAudiencesPerAccount) raise(err(ctx, "audienceLimit", {}, "accountId"));
      const rule = buildRule(draft, ctx, p.accountId, p.source, p.rule, p.acceptTerms);
      const id = newMetaId(draft, ctx, "audience");
      const a: MetaCustomAudience = {
        id,
        accountId: p.accountId,
        name: p.name.trim(),
        description: p.description ?? "",
        type: "custom",
        source: p.source,
        rule,
        lookalike: null,
        status: "populating",
        populateCompletesAt: addHours(ctx.now, populateHours(ctx, p.source)),
        size: null,
        matchRate: null,
        termsAcceptedAt: p.acceptTerms ? ctx.now : null,
        createdAt: ctx.now,
        updatedAt: ctx.now,
        lastUsedAt: null,
      };
      draft.meta.customAudiences[id] = a;
      ctx.ref(id);
      return { id, status: a.status, populateCompletesAt: a.populateCompletesAt };
    },
  }),

  defineCommand({
    type: "meta.audience.createLookalike",
    description:
      "Create lookalike audiences from a ready custom audience with at least 100 people, with either `percents` (each p creates a 0-p% audience) or `percentRanges` ([start, end] within 0-10, up to 6). One audience per range, named like 'Lookalike (1%) - <source>'. Like Meta today, a lookalike doesn't pick a country: it uses the locations of each ad set it's added to (`countries` is accepted only for older API clients and is ignored for sizing in an ad set). Lookalikes can take up to 3 days to populate and can't be used in special ad categories. Returns {ids}.",
    schema: z.object({
      accountId: zId,
      sourceAudienceId: zId,
      countries: z.array(z.string().length(2)).max(30).optional().describe("Legacy: older lookalikes picked countries. New lookalikes use the ad set's locations; leave this out."),
      percents: z.array(z.number().int().min(1).max(10)).max(AUDIENCE_LIMITS.lookalike.maxAudiencesPerCreate).optional(),
      percentRanges: z.array(z.tuple([z.number().int().min(0).max(9), z.number().int().min(1).max(10)])).max(AUDIENCE_LIMITS.lookalike.maxAudiencesPerCreate).optional(),
    }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      const src = draft.meta.customAudiences[p.sourceAudienceId];
      if (!src || src.status === "deleted") raise(err(ctx, "notFound", { id: p.sourceAudienceId }, "sourceAudienceId"));
      if (src.accountId !== p.accountId) raise(err(ctx, "wrongAccount", { kind: "audience" }, "sourceAudienceId"));
      if (src.type === "lookalike") failCustom(ctx, { title: "Choose another source", message: "A lookalike audience can't be used as the source for another lookalike audience.", field: "sourceAudienceId" });
      if (src.status !== "ready" || !src.size || src.size.upper < AUDIENCE_LIMITS.lookalike.sourceMinPeopleInOneCountry) raise(err(ctx, "lookalikeSourceTooSmall", {}, "sourceAudienceId"));
      const countries = [...new Set((p.countries ?? []).map((c) => c.toUpperCase()))];
      countries.forEach((c, i) => {
        if (!COUNTRIES.some((x) => x.key === c)) failCustom(ctx, { title: "Invalid location", message: `"${c}" isn't a valid country.`, field: `countries.${i}` });
      });
      const ranges: [number, number][] = p.percentRanges ?? (p.percents ?? [1]).map((x) => [0, x] as [number, number]);
      if (!ranges.length) failCustom(ctx, { title: "Choose an audience size", message: "Choose at least one audience size between 1% and 10%.", field: "percents" });
      ranges.forEach(([s, e], i) => {
        if (e <= s) failCustom(ctx, { title: "Invalid audience size", message: "The end of each range must be greater than the start.", field: `percentRanges.${i}` });
      });
      const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
      if (p.percentRanges) for (let i = 1; i < sorted.length; i++) if (sorted[i]![0] < sorted[i - 1]![1]) failCustom(ctx, { title: "Overlapping sizes", message: "Lookalike audience ranges can't overlap.", field: "percentRanges" });
      const existing = activeAudiences(draft, p.accountId);
      if (existing.length + ranges.length > AUDIENCE_LIMITS.customAudiencesPerAccount) raise(err(ctx, "audienceLimit", {}, "accountId"));
      if (existing.filter((a) => a.lookalike?.sourceAudienceId === src.id).length + ranges.length > AUDIENCE_LIMITS.lookalike.maxPerSource)
        failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You can create up to ${AUDIENCE_LIMITS.lookalike.maxPerSource} lookalike audiences from one source.` });
      const ids: string[] = [];
      for (const [s, e] of ranges) {
        const id = newMetaId(draft, ctx, "audience");
        draft.meta.customAudiences[id] = {
          id,
          accountId: p.accountId,
          name: lookalikeName(countries, s, e, src.name).slice(0, 200),
          description: "",
          type: "lookalike",
          source: "LOOKALIKE",
          rule: null,
          lookalike: { sourceAudienceId: src.id, countries, startPercent: s, endPercent: e },
          status: "populating",
          populateCompletesAt: addHours(ctx.now, populateHours(ctx, "LOOKALIKE")),
          size: null,
          matchRate: null,
          termsAcceptedAt: null,
          createdAt: ctx.now,
          updatedAt: ctx.now,
          lastUsedAt: null,
        };
        ids.push(id);
        ctx.ref(id);
      }
      return { ids };
    },
  }),

  defineCommand({
    type: "meta.audience.update",
    description: "Edit a custom audience's name, description or rule (same source). Changing the rule repopulates the audience. Lookalike settings can't be edited: create a new lookalike instead.",
    schema: z.object({ audienceId: zId, name: z.string().min(1).max(200).optional(), description: z.string().max(500).optional(), rule: zRule.optional() }),
    handler(draft, p, ctx) {
      const a = draft.meta.customAudiences[p.audienceId];
      if (!a || a.status === "deleted") raise(err(ctx, "notFound", { id: p.audienceId }, "audienceId"));
      metaAccount(draft, ctx, a.accountId);
      if (p.name) a.name = p.name.trim();
      if (p.description !== undefined) a.description = p.description;
      if (p.rule) {
        if (a.type === "lookalike") failCustom(ctx, { title: "Can't edit lookalike", message: "Lookalike audience settings can't be edited. Create a new lookalike audience instead.", field: "rule" });
        const merged = { ...a.rule, ...p.rule };
        a.rule = buildRule(draft, ctx, a.accountId, a.source as MetaCustomAudienceSource, { ...merged, customerList: (merged.customerList ?? undefined) as RuleInput["customerList"] }, a.termsAcceptedAt !== null);
        a.status = "populating";
        a.populateCompletesAt = addHours(ctx.now, populateHours(ctx, a.source));
      }
      a.updatedAt = ctx.now;
      ctx.ref(a.id);
      return { id: a.id, status: a.status };
    },
  }),

  defineCommand({
    type: "meta.audience.delete",
    description: "Delete custom or lookalike audiences. Audiences used by active ad sets (included or excluded) can't be deleted.",
    schema: z.object({ audienceIds: z.array(zId).min(1).max(500) }),
    handler(draft, p, ctx) {
      for (const id of p.audienceIds) {
        const a = draft.meta.customAudiences[id];
        if (!a || a.status === "deleted") raise(err(ctx, "notFound", { id }, "audienceIds"));
        if (usedInActiveAdSets(draft, id).length) raise(err(ctx, "audienceInUse", {}, "audienceIds"));
      }
      for (const id of p.audienceIds) {
        const a = draft.meta.customAudiences[id]!;
        a.status = "deleted";
        a.updatedAt = ctx.now;
        ctx.ref(id);
      }
      return { deleted: p.audienceIds };
    },
  }),

  defineCommand({
    type: "meta.audience.addCustomerList",
    description: "Add customers to a customer list audience ('add') or replace its list ('replace'). Simulated: only counts and identifier types, never personal data. The audience repopulates.",
    schema: z.object({ audienceId: zId, rows: z.number().int().min(1).max(10_000_000), identifiers: z.array(z.enum(CUSTOMER_LIST_IDENTIFIERS)).min(1).optional(), mode: z.enum(["add", "replace"]).default("add") }),
    handler(draft, p, ctx) {
      const a = draft.meta.customAudiences[p.audienceId];
      if (!a || a.status === "deleted") raise(err(ctx, "notFound", { id: p.audienceId }, "audienceId"));
      if (a.source !== "CUSTOMER_LIST" || !a.rule) failCustom(ctx, { title: "Not a customer list", message: "You can only upload customers to a customer list audience.", field: "audienceId" });
      const cur = a.rule.customerList ?? { rows: 0, identifiers: [], includesValue: false };
      a.rule.customerList = {
        rows: Math.min(10_000_000, p.mode === "add" ? cur.rows + p.rows : p.rows),
        identifiers: [...new Set([...(p.mode === "add" ? cur.identifiers : []), ...(p.identifiers ?? cur.identifiers)])],
        includesValue: cur.includesValue,
      };
      a.status = "populating";
      a.populateCompletesAt = addHours(ctx.now, populateHours(ctx, "CUSTOMER_LIST"));
      a.updatedAt = ctx.now;
      ctx.ref(a.id);
      return { id: a.id, rows: a.rule.customerList.rows };
    },
  }),

  defineCommand({
    type: "meta.savedAudience.create",
    description: "Save an audience (original audience options: locations, age, gender, detailed targeting, custom audiences) to reuse in ad sets. Saved audiences can't be used in special ad categories. Returns {id}.",
    schema: z.object({ accountId: zId, name: z.string().min(1).max(200), targeting: zAudience }),
    handler(draft, p, ctx) {
      metaAccount(draft, ctx, p.accountId);
      if (Object.values(draft.meta.savedAudiences).filter((s) => s.accountId === p.accountId).length >= AUDIENCE_LIMITS.savedAudiencesPerAccount)
        failCustom(ctx, { code: "limit_reached", title: "Limit reached", message: `You can save up to ${AUDIENCE_LIMITS.savedAudiencesPerAccount} audiences per ad account.` });
      const targeting = { ...normalizeAudience(p.targeting, brandCountry(draft, p.accountId)), advantageAudience: false, savedAudienceId: null };
      checkTargeting(draft, ctx, p.accountId, targeting);
      const id = newMetaId(draft, ctx, "savedAudience");
      const est = estimateTargetingSize(draft, p.accountId, targeting);
      draft.meta.savedAudiences[id] = { id, accountId: p.accountId, name: p.name.trim(), targeting, createdAt: ctx.now, updatedAt: ctx.now, size: { lower: est.lower, upper: est.upper } };
      ctx.ref(id);
      return { id, size: { lower: est.lower, upper: est.upper } };
    },
  }),

  defineCommand({
    type: "meta.savedAudience.update",
    description: "Edit a saved audience's name or targeting (ad sets that used it keep their own copy).",
    schema: z.object({ savedAudienceId: zId, name: z.string().min(1).max(200).optional(), targeting: zAudience.optional() }),
    handler(draft, p, ctx) {
      const s = draft.meta.savedAudiences[p.savedAudienceId];
      if (!s) raise(err(ctx, "notFound", { id: p.savedAudienceId }, "savedAudienceId"));
      metaAccount(draft, ctx, s.accountId);
      if (p.name) s.name = p.name.trim();
      if (p.targeting) {
        s.targeting = { ...applyAudienceInput(s.targeting, p.targeting), advantageAudience: false, savedAudienceId: null };
        checkTargeting(draft, ctx, s.accountId, s.targeting);
        const est = estimateTargetingSize(draft, s.accountId, s.targeting);
        s.size = { lower: est.lower, upper: est.upper };
      }
      s.updatedAt = ctx.now;
      return { id: s.id };
    },
  }),

  defineCommand({
    type: "meta.savedAudience.delete",
    description: "Delete a saved audience. Ad sets that loaded it keep their own copy of the targeting.",
    schema: z.object({ savedAudienceId: zId }),
    handler(draft, p, ctx) {
      if (!draft.meta.savedAudiences[p.savedAudienceId]) raise(err(ctx, "notFound", { id: p.savedAudienceId }, "savedAudienceId"));
      delete draft.meta.savedAudiences[p.savedAudienceId];
      return { deleted: p.savedAudienceId };
    },
  }),
];

function checkTargeting(state: SimState, ctx: Ctx, accountId: string, t: MetaAudienceTargeting) {
  const v: VCtx = { state, ctx, mode: "full", now: ctx.now };
  const out: ReturnType<typeof err>[] = [];
  validateAudience(v, t, { accountId, specialAdCategories: [], specialAdCategoryCountries: [] } as unknown as MetaCampaignEditable & { accountId: string }, out, "targeting");
  if (out[0]) raise(out[0]);
}

// Curated Google Ads (simulated) MCP tools, modeled on the official Google Ads MCP server
// (list_accessible_customers, search with GAQL, resource metadata) plus friendly helpers for
// performance, search terms, keyword ideas and the common mutates. Every tool goes through the
// Google Ads API-compatible mapper (engine compat): GAQL in, REST-shaped rows out (lowerCamelCase,
// int64 as strings, money in micros). Money inputs are in dollars. OWNER: api-compat.

import { z } from "zod";
import { runQuery } from "@paperbid/store";
import { CONVERSION_METRICS, DURING_LITERALS, FROM_RESOURCES, RESOURCE_FIELDS, SEGMENT_FIELDS, METRIC_FIELDS, resolveCustomer } from "../../../../engine/src/compat/index.ts";
import { defineTool, type ToolDef } from "../types.ts";
import { customerDigits, googleAds, micros, result, state, workspaceId } from "./shared.ts";

const customerId = z.string().describe('Google Ads customer id, "1234567890" or "123-456-7890"');
const dateRange = z.enum(DURING_LITERALS).default("LAST_30_DAYS").describe("GAQL DURING date range");
const SIM = "Google Ads (simulated): paper money only, nothing reaches Google.";

function dateFilter(a: { date_range?: string; start_date?: string; end_date?: string }) {
  if (a.start_date && a.end_date) return `segments.date BETWEEN '${a.start_date}' AND '${a.end_date}'`;
  return `segments.date DURING ${a.date_range ?? "LAST_30_DAYS"}`;
}

function search(cid: string, query: string, ws?: string, extra: Record<string, unknown> = {}) {
  const r = googleAds("POST", `customers/${customerDigits(cid)}/googleAds:search`, { query, ...extra }, ws);
  const out = result(r, { query });
  if (out.ok && !("results" in out)) out.results = [];
  return out;
}

const rnOf = (cid: string, kind: string, ...ids: string[]) => `customers/${customerDigits(cid)}/${kind}/${ids.join("~")}`;

export function googleTools(): ToolDef[] {
  return [
    defineTool({
      name: "google_list_accessible_customers",
      title: "List Google Ads accounts",
      description: `CustomerService.ListAccessibleCustomers: resource names of the Google Ads accounts in this workspace, with name, currency and time zone. ${SIM}`,
      schema: z.object({ workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const r = googleAds("GET", "customers:listAccessibleCustomers", {}, a.workspaceId);
        if (!r.ok) return result(r);
        const s = state(a.workspaceId);
        const names = (r.body as { resourceNames: string[] }).resourceNames;
        return {
          ok: true,
          resourceNames: names,
          customers: names.map((n) => {
            const id = resolveCustomer(s, n.split("/")[1]!)!;
            const c = s.google.customers[id];
            return { resourceName: n, id: n.split("/")[1], descriptiveName: c?.descriptiveName ?? s.accounts[id]?.name, currencyCode: "USD", timeZone: c?.timeZone ?? s.accounts[id]?.timezone, paperMoneyBalance: s.accounts[id]?.balance };
          }),
        };
      },
    }),
    defineTool({
      name: "google_search",
      title: "Run a GAQL query",
      description:
        "GoogleAdsService.Search with Google Ads Query Language, e.g. \"SELECT campaign.id, campaign.name, metrics.clicks, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_7_DAYS ORDER BY metrics.clicks DESC LIMIT 10\". FROM: customer, campaign, campaign_budget, ad_group, ad_group_ad, ad_group_criterion, keyword_view, search_term_view, asset_group. Errors come back as the real QueryError (UNRECOGNIZED_FIELD, EXPECTED_FILTERS_ON_DATE_RANGE...). Use google_get_resource_metadata to see selectable fields.",
      schema: z.object({ customer_id: customerId, query: z.string(), summary_row: z.boolean().default(false), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        return search(a.customer_id, a.query, a.workspaceId, { summaryRowSetting: a.summary_row ? "SUMMARY_ROW_WITH_RESULTS" : "NO_SUMMARY_ROW", returnTotalResultsCount: true });
      },
    }),
    defineTool({
      name: "google_get_resource_metadata",
      title: "Fields you can query for a resource",
      description: "GoogleAdsFieldService-style metadata for a GAQL FROM resource: attribute fields (including attributed resources), segments and metrics that Paperbid serves, with their types and enum values.",
      schema: z.object({ resource: z.enum(Object.keys(FROM_RESOURCES) as [string, ...string[]]) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const from = FROM_RESOURCES[a.resource]!;
        const attrs = from.attributed.flatMap((res) => [...(RESOURCE_FIELDS[res]?.values() ?? [])].map((f) => ({ name: f.name, type: f.type, repeated: !!f.repeated, enumValues: f.enumValues })));
        return {
          ok: true,
          resource: a.resource,
          attributeResources: from.attributed,
          attributes: attrs,
          segments: SEGMENT_FIELDS.filter((f) => from.segments.includes(f.name)).map((f) => ({ name: f.name, type: f.type, enumValues: f.enumValues })),
          metrics: from.level ? METRIC_FIELDS.filter((f) => a.resource !== "conversion_action" || CONVERSION_METRICS.has(f.name)).map((f) => ({ name: f.name, type: f.type })) : [],
          notes: [
            "Selecting segments.date / week / month needs a date filter (WHERE segments.date DURING LAST_30_DAYS or BETWEEN 'YYYY-MM-DD' AND 'YYYY-MM-DD').",
            "Rows with all-zero metrics are omitted, like the real API. Money is in micros (1,000,000 = $1).",
            "Several non-date segments can be combined (device x ad_network_type x hour x conversion action). Each single-segment total is exact; cross cells are split proportionally, because the sim stores one non-date segment per row.",
          ],
        };
      },
    }),
    defineTool({
      name: "google_get_performance",
      title: "Google Ads performance",
      description:
        "Performance for campaigns, ad groups, keywords, ads, asset groups or the whole account (impressions, clicks, cost, conversions, conversion value, CTR, avg. CPC, impression share) over a date range, optionally by day. Returns the GAQL it ran so you can adapt it with google_search. Conversions keep arriving for days after the click (reported by click date).",
      schema: z.object({
        customer_id: customerId,
        level: z.enum(["customer", "campaign", "ad_group", "keyword", "ad", "asset_group"]).default("campaign"),
        date_range: dateRange,
        start_date: z.string().optional(),
        end_date: z.string().optional(),
        by_date: z.boolean().default(false),
        campaign_id: z.string().optional(),
        limit: z.number().int().min(1).max(10_000).default(200),
        workspaceId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const from = { customer: "customer", campaign: "campaign", ad_group: "ad_group", keyword: "keyword_view", ad: "ad_group_ad", asset_group: "asset_group" }[a.level];
        const dims: Record<string, string[]> = {
          customer: ["customer.id", "customer.descriptive_name"],
          campaign: ["campaign.id", "campaign.name", "campaign.status", "campaign.advertising_channel_type", "campaign.bidding_strategy_type"],
          ad_group: ["campaign.name", "ad_group.id", "ad_group.name", "ad_group.status"],
          keyword: ["campaign.name", "ad_group.name", "ad_group_criterion.criterion_id", "ad_group_criterion.keyword.text", "ad_group_criterion.keyword.match_type", "ad_group_criterion.quality_info.quality_score"],
          ad: ["campaign.name", "ad_group.name", "ad_group_ad.ad.id", "ad_group_ad.ad.type", "ad_group_ad.status", "ad_group_ad.ad_strength"],
          asset_group: ["campaign.name", "asset_group.id", "asset_group.name", "asset_group.status", "asset_group.ad_strength"],
        };
        const metrics = ["metrics.impressions", "metrics.clicks", "metrics.ctr", "metrics.average_cpc", "metrics.cost_micros", "metrics.conversions", "metrics.conversions_value", "metrics.cost_per_conversion"];
        if (a.level === "campaign" || a.level === "customer" || a.level === "keyword") metrics.push("metrics.search_impression_share");
        const select = [...(a.by_date ? ["segments.date"] : []), ...dims[a.level]!, ...metrics];
        const where = [dateFilter(a)];
        if (a.campaign_id && a.level !== "customer") where.push(`campaign.id = ${a.campaign_id}`);
        const q = `SELECT ${select.join(", ")} FROM ${from} WHERE ${where.join(" AND ")} ORDER BY ${a.by_date ? "segments.date ASC" : "metrics.cost_micros DESC"} LIMIT ${a.limit}`;
        return search(a.customer_id, q, a.workspaceId, { summaryRowSetting: "SUMMARY_ROW_WITH_RESULTS" });
      },
    }),
    defineTool({
      name: "google_get_search_terms",
      title: "Search terms report",
      description: "What people actually searched before clicking your Search ads (search_term_view): search term, Added/Excluded/None status, match type, triggering keyword, clicks, cost, conversions. Use it to find new keywords and negatives (google_add_keywords with negative=true).",
      schema: z.object({ customer_id: customerId, date_range: dateRange, start_date: z.string().optional(), end_date: z.string().optional(), campaign_id: z.string().optional(), min_impressions: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(10_000).default(100), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const where = [dateFilter(a)];
        if (a.campaign_id) where.push(`campaign.id = ${a.campaign_id}`);
        if (a.min_impressions) where.push(`metrics.impressions >= ${a.min_impressions}`);
        const q = `SELECT search_term_view.search_term, search_term_view.status, segments.search_term_match_type, segments.keyword.info.text, campaign.name, ad_group.name, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM search_term_view WHERE ${where.join(" AND ")} ORDER BY metrics.clicks DESC LIMIT ${a.limit}`;
        return search(a.customer_id, q, a.workspaceId);
      },
    }),
    defineTool({
      name: "google_keyword_ideas",
      title: "Keyword ideas (Keyword Planner)",
      description: "KeywordPlanIdeaService-style ideas from seed keywords and/or a URL: average monthly searches (ranges for low-spend accounts, like the real Keyword Planner), competition, top-of-page bid range and 3-month / YoY change.",
      schema: z.object({ customer_id: customerId, keywords: z.array(z.string()).max(10).optional(), url: z.string().optional(), include_brand: z.boolean().default(false), limit: z.number().int().min(1).max(500).default(50), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const s = state(a.workspaceId);
        const cid = resolveCustomer(s, a.customer_id);
        if (!cid) return { ok: false, error: { message: "authorizationError.USER_PERMISSION_DENIED: User doesn't have permission to access customer." } };
        if (!a.keywords?.length && !a.url) return { ok: false, error: { message: "keywordPlanIdeaError.INVALID_SEED: Add at least one keyword or a URL." } };
        const r = runQuery<{ ideas?: unknown[]; rows?: unknown[] } & Record<string, unknown>>("google.keywordPlanner.ideas", { customerId: cid, seeds: a.keywords, url: a.url, includeBrand: a.include_brand }, { workspaceId: a.workspaceId });
        const list = (r.ideas ?? r.rows ?? []) as unknown[];
        return { ok: true, ...r, ...(r.ideas ? { ideas: list.slice(0, a.limit) } : r.rows ? { rows: list.slice(0, a.limit) } : {}) };
      },
    }),
    defineTool({
      name: "google_create_campaign",
      title: "Create a Google Ads campaign",
      description:
        "Creates a campaign and its own budget in one atomic googleAds:mutate (campaign_budget with a temporary id, then campaign). channel SEARCH (default), DISPLAY, SHOPPING, PERFORMANCE_MAX, DEMAND_GEN, VIDEO. Bidding: MANUAL_CPC, MAXIMIZE_CLICKS (target_spend), MAXIMIZE_CONVERSIONS (optional target_cpa), MAXIMIZE_CONVERSION_VALUE (optional target_roas, 4 = 400%), TARGET_IMPRESSION_SHARE. Created PAUSED by default. Targets the United States until you change locations in the UI or REST API.",
      schema: z.object({
        customer_id: customerId,
        name: z.string(),
        daily_budget: z.number().positive().describe("Average daily budget in dollars"),
        channel: z.enum(["SEARCH", "DISPLAY", "SHOPPING", "PERFORMANCE_MAX", "DEMAND_GEN", "VIDEO"]).default("SEARCH"),
        bidding: z.enum(["MANUAL_CPC", "MAXIMIZE_CLICKS", "MAXIMIZE_CONVERSIONS", "MAXIMIZE_CONVERSION_VALUE", "TARGET_IMPRESSION_SHARE"]).default("MAXIMIZE_CLICKS"),
        target_cpa: z.number().positive().optional(),
        target_roas: z.number().positive().optional(),
        max_cpc_limit: z.number().positive().optional(),
        impression_share_location: z.enum(["ANYWHERE_ON_PAGE", "TOP_OF_PAGE", "ABSOLUTE_TOP_OF_PAGE"]).default("TOP_OF_PAGE"),
        impression_share_target: z.number().min(0.01).max(1).default(0.5),
        search_partners: z.boolean().default(false),
        display_network: z.boolean().default(false),
        start_date: z.string().optional(),
        end_date: z.string().optional(),
        status: z.enum(["ENABLED", "PAUSED"]).default("PAUSED"),
        validate_only: z.boolean().default(false),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        const bidding: Record<string, unknown> =
          a.bidding === "MANUAL_CPC"
            ? { manualCpc: {} }
            : a.bidding === "MAXIMIZE_CLICKS"
              ? { targetSpend: a.max_cpc_limit ? { cpcBidCeilingMicros: micros(a.max_cpc_limit) } : {} }
              : a.bidding === "MAXIMIZE_CONVERSIONS"
                ? { maximizeConversions: a.target_cpa ? { targetCpaMicros: micros(a.target_cpa) } : {} }
                : a.bidding === "MAXIMIZE_CONVERSION_VALUE"
                  ? { maximizeConversionValue: a.target_roas ? { targetRoas: a.target_roas } : {} }
                  : { targetImpressionShare: { location: a.impression_share_location, locationFractionMicros: String(Math.round(a.impression_share_target * 1e6)), ...(a.max_cpc_limit ? { cpcBidCeilingMicros: micros(a.max_cpc_limit) } : {}) } };
        const campaign: Record<string, unknown> = {
          resourceName: `customers/${c}/campaigns/-2`,
          name: a.name,
          advertisingChannelType: a.channel,
          status: a.status,
          campaignBudget: `customers/${c}/campaignBudgets/-1`,
          containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
          ...bidding,
        };
        if (a.channel === "SEARCH") campaign.networkSettings = { targetGoogleSearch: true, targetSearchNetwork: a.search_partners, targetContentNetwork: a.display_network };
        if (a.start_date) campaign.startDate = a.start_date;
        if (a.end_date) campaign.endDate = a.end_date;
        return result(
          googleAds(
            "POST",
            `customers/${c}/googleAds:mutate`,
            {
              validateOnly: a.validate_only,
              mutateOperations: [
                { campaignBudgetOperation: { create: { resourceName: `customers/${c}/campaignBudgets/-1`, name: `${a.name} budget`, amountMicros: micros(a.daily_budget), deliveryMethod: "STANDARD", explicitlyShared: false } } },
                { campaignOperation: { create: campaign } },
              ],
            },
            a.workspaceId,
          ),
        );
      },
    }),
    defineTool({
      name: "google_create_ad_group",
      title: "Create an ad group",
      description: "adGroups:mutate create in a campaign. cpc_bid (dollars) is the default max CPC for Manual CPC campaigns.",
      schema: z.object({ customer_id: customerId, campaign_id: z.string(), name: z.string(), cpc_bid: z.number().positive().optional(), status: z.enum(["ENABLED", "PAUSED"]).default("ENABLED"), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        return result(googleAds("POST", `customers/${c}/adGroups:mutate`, { operations: [{ create: { name: a.name, campaign: rnOf(c, "campaigns", a.campaign_id), status: a.status, ...(a.cpc_bid ? { cpcBidMicros: micros(a.cpc_bid) } : {}) } }] }, a.workspaceId));
      },
    }),
    defineTool({
      name: "google_add_keywords",
      title: "Add keywords or negative keywords",
      description: "adGroupCriteria:mutate with partial failure: each keyword is added or reported separately (duplicates, policy, length). match_type EXACT, PHRASE or BROAD. negative=true adds ad group negative keywords.",
      schema: z.object({
        customer_id: customerId,
        ad_group_id: z.string(),
        keywords: z.array(z.object({ text: z.string(), match_type: z.enum(["EXACT", "PHRASE", "BROAD"]).default("BROAD"), cpc_bid: z.number().positive().optional() })).min(1).max(1000),
        negative: z.boolean().default(false),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        const operations = a.keywords.map((k) => ({ create: { adGroup: rnOf(c, "adGroups", a.ad_group_id), status: "ENABLED", negative: a.negative, keyword: { text: k.text, matchType: k.match_type }, ...(k.cpc_bid ? { cpcBidMicros: micros(k.cpc_bid) } : {}) } }));
        return result(googleAds("POST", `customers/${c}/adGroupCriteria:mutate`, { operations, partialFailure: true }, a.workspaceId));
      },
    }),
    defineTool({
      name: "google_create_responsive_search_ad",
      title: "Create a responsive search ad",
      description: "adGroupAds:mutate create with ad.responsive_search_ad: 3-15 headlines (30 characters), 2-4 descriptions (90 characters), optional path1/path2 (15 characters) and pins (HEADLINE_1..3, DESCRIPTION_1..2). Editorial problems are rejected immediately; other policies are reviewed asynchronously (Under review).",
      schema: z.object({
        customer_id: customerId,
        ad_group_id: z.string(),
        final_url: z.string(),
        headlines: z.array(z.union([z.string(), z.object({ text: z.string(), pinned_field: z.enum(["HEADLINE_1", "HEADLINE_2", "HEADLINE_3"]).optional() })])).min(1).max(15),
        descriptions: z.array(z.union([z.string(), z.object({ text: z.string(), pinned_field: z.enum(["DESCRIPTION_1", "DESCRIPTION_2"]).optional() })])).min(1).max(4),
        path1: z.string().optional(),
        path2: z.string().optional(),
        status: z.enum(["ENABLED", "PAUSED"]).default("ENABLED"),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        const asset = (x: string | { text: string; pinned_field?: string }) => (typeof x === "string" ? { text: x } : { text: x.text, ...(x.pinned_field ? { pinnedField: x.pinned_field } : {}) });
        return result(
          googleAds(
            "POST",
            `customers/${c}/adGroupAds:mutate`,
            { operations: [{ create: { adGroup: rnOf(c, "adGroups", a.ad_group_id), status: a.status, ad: { finalUrls: [a.final_url], responsiveSearchAd: { headlines: a.headlines.map(asset), descriptions: a.descriptions.map(asset), path1: a.path1, path2: a.path2 } } } }] },
            a.workspaceId,
          ),
        );
      },
    }),
    defineTool({
      name: "google_update_status",
      title: "Enable, pause or remove",
      description: "Enable, pause or remove a campaign, ad group, keyword (ad group criterion) or ad. Keywords and ads also need ad_group_id. Removing can't be undone.",
      schema: z.object({ customer_id: customerId, entity: z.enum(["campaign", "ad_group", "keyword", "ad"]), id: z.string(), ad_group_id: z.string().optional(), status: z.enum(["ENABLED", "PAUSED", "REMOVED"]), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        const svc = { campaign: "campaigns", ad_group: "adGroups", keyword: "adGroupCriteria", ad: "adGroupAds" }[a.entity];
        if ((a.entity === "keyword" || a.entity === "ad") && !a.ad_group_id) return { ok: false, error: { message: "requestError.RESOURCE_NAME_MALFORMED: keywords and ads are addressed as {ad_group_id}~{id}; pass ad_group_id." } };
        const name = a.entity === "keyword" || a.entity === "ad" ? rnOf(c, svc!, a.ad_group_id!, a.id) : rnOf(c, svc!, a.id);
        const op = a.status === "REMOVED" ? { remove: name } : { update: { resourceName: name, status: a.status }, updateMask: "status" };
        return result(googleAds("POST", `customers/${c}/${svc}:mutate`, { operations: [op] }, a.workspaceId));
      },
    }),
    defineTool({
      name: "google_update_budget",
      title: "Change a campaign's daily budget",
      description: "campaignBudgets:mutate update of the budget a campaign uses (amount_micros). Mid-month changes reset the monthly charging limit; Smart Bidding may re-enter learning after big changes.",
      schema: z.object({ customer_id: customerId, campaign_id: z.string(), daily_budget: z.number().positive(), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        const s = state(a.workspaceId);
        const camp = s.google.campaigns[a.campaign_id];
        if (!camp || customerDigits(camp.customerId) !== c) return { ok: false, error: { message: `mutateError.RESOURCE_NOT_FOUND: Campaign ${a.campaign_id} wasn't found in customers/${c}.` } };
        return result(googleAds("POST", `customers/${c}/campaignBudgets:mutate`, { operations: [{ update: { resourceName: rnOf(c, "campaignBudgets", camp.budgetId), amountMicros: micros(a.daily_budget) }, updateMask: "amount_micros" }] }, a.workspaceId));
      },
    }),
    defineTool({
      name: "google_mutate",
      title: "Raw googleAds:mutate",
      description:
        "GoogleAdsService.Mutate with REST-shaped mutateOperations (campaignBudgetOperation, campaignOperation, adGroupOperation, adGroupCriterionOperation, adGroupAdOperation), temporary ids (-1, -2...) to link new resources, partial_failure and validate_only. Exactly what a Google Ads API client library would send.",
      schema: z.object({ customer_id: customerId, mutate_operations: z.array(z.record(z.string(), z.unknown())).min(1).max(1000), partial_failure: z.boolean().default(false), validate_only: z.boolean().default(false), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a) {
        const c = customerDigits(a.customer_id);
        return result(googleAds("POST", `customers/${c}/googleAds:mutate`, { mutateOperations: a.mutate_operations, partialFailure: a.partial_failure, validateOnly: a.validate_only, responseContentType: "MUTABLE_RESOURCE" }, a.workspaceId));
      },
    }),
  ];
}

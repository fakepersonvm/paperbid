// Curated Meta Ads (simulated) MCP tools, modeled on the official Meta Ads MCP tool style
// (get ad accounts, get entities, insights, create campaign / ad set / ad, update an entity).
// Every tool goes through the Graph-compatible mapper (engine compat), so inputs and outputs use
// Marketing API names (objective, optimization_goal, targeting, actions, purchase_roas...).
// Money uses Graph's units: daily_budget / lifetime_budget / bid_amount are minor units of the
// account currency ("5000" = $50.00), exactly like the Marketing API and /api/compat/meta, so a
// learner moving between the tools and the API never makes a 100x budget mistake. Each also has
// a *_dollars alternative (50 = $50.00). Outputs keep Graph's minor-unit strings. OWNER: api-compat.

import { z } from "zod";
import { defineTool, type ToolDef } from "../types.ts";
import { dollars, graph, graphMinor, minorUnits, result, state, workspaceId } from "./shared.ts";

const OBJECTIVES = ["OUTCOME_AWARENESS", "OUTCOME_TRAFFIC", "OUTCOME_ENGAGEMENT", "OUTCOME_LEADS", "OUTCOME_APP_PROMOTION", "OUTCOME_SALES"] as const;
const OPT_GOALS = ["REACH", "IMPRESSIONS", "AD_RECALL_LIFT", "THRUPLAY", "TWO_SECOND_CONTINUOUS_VIDEO_VIEWS", "LANDING_PAGE_VIEWS", "LINK_CLICKS", "VISIT_INSTAGRAM_PROFILE", "CONVERSATIONS", "POST_ENGAGEMENT", "PAGE_LIKES", "EVENT_RESPONSES", "REMINDERS_SET", "QUALITY_CALL", "OFFSITE_CONVERSIONS", "VALUE", "LEAD_GENERATION", "QUALITY_LEAD", "APP_INSTALLS"] as const;
const BID_STRATEGIES = ["LOWEST_COST_WITHOUT_CAP", "COST_CAP", "LOWEST_COST_WITH_BID_CAP", "LOWEST_COST_WITH_MIN_ROAS"] as const;
const DATE_PRESETS = ["today", "yesterday", "this_month", "last_month", "this_quarter", "maximum", "last_3d", "last_7d", "last_14d", "last_28d", "last_30d", "last_90d", "last_week_mon_sun", "last_week_sun_sat", "last_quarter", "last_year", "this_week_mon_today", "this_week_sun_today", "this_year"] as const;
const SIM = "Meta Ads (simulated): paper money only, nothing reaches Meta.";

const timeRange = z.object({ since: z.string().describe("YYYY-MM-DD"), until: z.string().describe("YYYY-MM-DD") });

function accountOf(id: string, ws?: string): string | null {
  const s = state(ws);
  const m = s.meta;
  return m.campaigns[id]?.accountId ?? m.adSets[id]?.accountId ?? m.ads[id]?.accountId ?? null;
}

export function metaTools(): ToolDef[] {
  return [
    defineTool({
      name: "meta_get_ad_accounts",
      title: "List Meta ad accounts",
      description: `List the Meta ad accounts in the workspace (GET /me/adaccounts): id (act_...), name, account_status (1 active, 2 disabled, 3 unsettled), currency, amount_spent and spend_cap in cents, business, and the paper-money funding source. ${SIM}`,
      schema: z.object({ workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        return result(graph("GET", "me/adaccounts", { fields: "id,account_id,name,account_status,currency,timezone_name,amount_spent,spend_cap,balance,business,funding_source_details,created_time", limit: 100 }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_get_account_assets",
      title: "Pages, pixels and images for an ad account",
      description: "Assets you need to build ads: Facebook Pages the account can promote (page_id for creatives), datasets/pixels (pixel_id for promoted_object) and uploaded images (image_hash).",
      schema: z.object({ account_id: z.string().describe("act_..."), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const pages = graph("GET", `${a.account_id}/promote_pages`, { fields: "id,name,category", limit: 50 }, a.workspaceId);
        if (!pages.ok) return result(pages);
        const pixels = graph("GET", `${a.account_id}/adspixels`, { fields: "id,name,last_fired_time", limit: 50 }, a.workspaceId);
        const images = graph("GET", `${a.account_id}/adimages`, { fields: "hash,name,width,height,url", limit: 50 }, a.workspaceId);
        return { ok: true, pages: pages.body.data, pixels: pixels.body.data, images: images.body.data };
      },
    }),
    defineTool({
      name: "meta_get_ad_entities",
      title: "Get campaigns, ad sets, ads or creatives",
      description:
        "Read Meta campaigns, ad sets, ads or ad creatives with Marketing API fields: status, effective_status (ACTIVE, PAUSED, PENDING_REVIEW, DISAPPROVED, CAMPAIGN_PAUSED, ADSET_PAUSED, WITH_ISSUES...), budgets (cents), optimization_goal, targeting, learning_stage_info, creative specs. Pass ids to fetch specific objects, or account_id + level to list (newest first). Archived/deleted items are hidden unless effective_status includes ARCHIVED/DELETED.",
      schema: z.object({
        account_id: z.string().optional().describe("act_... (required unless ids are given)"),
        level: z.enum(["campaign", "adset", "ad", "creative"]).default("campaign"),
        ids: z.array(z.string()).max(50).optional(),
        effective_status: z.array(z.string()).optional(),
        fields: z.array(z.string()).optional().describe("Graph fields; defaults to a useful set for the level."),
        limit: z.number().int().min(1).max(500).default(50),
        after: z.string().optional().describe("Paging cursor from paging.cursors.after"),
        workspaceId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const defaults: Record<string, string> = {
          campaign: "id,name,objective,status,effective_status,daily_budget,lifetime_budget,bid_strategy,special_ad_categories,start_time,stop_time,issues_info",
          adset: "id,name,campaign_id,status,effective_status,optimization_goal,billing_event,daily_budget,lifetime_budget,bid_amount,bid_strategy,promoted_object,targeting,learning_stage_info,start_time,end_time",
          ad: "id,name,adset_id,campaign_id,status,effective_status,creative,ad_review_feedback,issues_info",
          creative: "id,name,title,body,image_hash,call_to_action_type,object_story_spec,asset_feed_spec",
        };
        const fields = a.fields?.join(",") ?? defaults[a.level]!;
        if (a.ids?.length) {
          const out = a.ids.map((id) => graph("GET", id, { fields }, a.workspaceId));
          const bad = out.find((r) => !r.ok);
          if (bad) return result(bad);
          return { ok: true, data: out.map((r) => r.body) };
        }
        if (!a.account_id) return { ok: false, error: { message: "Pass account_id (act_...) or ids." } };
        const edge = { campaign: "campaigns", adset: "adsets", ad: "ads", creative: "adcreatives" }[a.level];
        return result(graph("GET", `${a.account_id}/${edge}`, { fields, limit: a.limit, after: a.after, effective_status: a.effective_status }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_get_insights",
      title: "Meta performance insights",
      description:
        "Ads reporting (GET /{object}/insights) for an ad account (act_...), campaign, ad set or ad: impressions, reach, frequency, spend, clicks, ctr, cpc, cpm, actions / action_values (purchases, leads, link clicks...), cost_per_action_type, purchase_roas, results. Supports level, date_preset (default last_30d; last_Nd ends yesterday) or time_range, time_increment (1 = daily), breakdowns (age, gender, country, region, publisher_platform, platform_position, impression_device, device_platform) and action_attribution_windows (1d_click, 7d_click, 28d_click, 1d_ev, 1d_view). Recent conversions are still arriving (attribution lag), like on Meta.",
      schema: z.object({
        object_id: z.string().describe("act_... or a campaign / ad set / ad id"),
        level: z.enum(["account", "campaign", "adset", "ad"]).optional(),
        fields: z.array(z.string()).optional(),
        date_preset: z.enum(DATE_PRESETS).optional(),
        time_range: timeRange.optional(),
        time_increment: z.union([z.number().int().min(1).max(90), z.literal("monthly"), z.literal("all_days")]).optional(),
        breakdowns: z.array(z.string()).max(3).optional(),
        action_attribution_windows: z.array(z.enum(["1d_click", "7d_click", "28d_click", "1d_ev", "1d_view"])).optional(),
        filtering: z.array(z.object({ field: z.string(), operator: z.string(), value: z.unknown() })).optional(),
        sort: z.string().optional().describe("e.g. spend_descending"),
        limit: z.number().int().min(1).max(500).default(100),
        workspaceId,
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const fields =
          a.fields?.join(",") ??
          ["account_name", "campaign_name", "adset_name", "ad_name", "impressions", "reach", "frequency", "spend", "clicks", "ctr", "cpc", "cpm", "inline_link_clicks", "actions", "action_values", "cost_per_action_type", "purchase_roas", "results", "cost_per_result"].join(",");
        return result(
          graph("GET", `${a.object_id}/insights`, { fields, level: a.level, date_preset: a.date_preset, time_range: a.time_range, time_increment: a.time_increment, breakdowns: a.breakdowns, action_attribution_windows: a.action_attribution_windows, filtering: a.filtering, sort: a.sort ? [a.sort] : undefined, limit: a.limit }, a.workspaceId),
        );
      },
    }),
    defineTool({
      name: "meta_create_campaign",
      title: "Create a Meta campaign",
      description:
        "POST /act_{id}/campaigns. objective is one of the six outcome objectives; special_ad_categories is required ([] when none apply: FINANCIAL_PRODUCTS_SERVICES, EMPLOYMENT, HOUSING, ISSUES_ELECTIONS_POLITICS, ONLINE_GAMBLING_AND_GAMING). Set daily_budget or lifetime_budget here for Advantage+ campaign budget, or leave it off and budget each ad set. Budgets are Graph minor units like the Marketing API (daily_budget \"5000\" = $50.00/day); use daily_budget_dollars / lifetime_budget_dollars to pass dollars instead. Created PAUSED by default so nothing spends until you activate it.",
      schema: z.object({
        account_id: z.string(),
        name: z.string(),
        objective: z.enum(OBJECTIVES),
        special_ad_categories: z.array(z.string()).default([]),
        special_ad_category_country: z.array(z.string()).optional(),
        daily_budget: graphMinor("Advantage+ campaign budget per day"),
        daily_budget_dollars: dollars("Advantage+ campaign budget per day", "daily_budget"),
        lifetime_budget: graphMinor("Advantage+ campaign lifetime budget (needs start_time/stop_time)"),
        lifetime_budget_dollars: dollars("Advantage+ campaign lifetime budget", "lifetime_budget"),
        bid_strategy: z.enum(BID_STRATEGIES).optional(),
        start_time: z.string().optional(),
        stop_time: z.string().optional(),
        status: z.enum(["ACTIVE", "PAUSED"]).default("PAUSED"),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(
          graph("POST", `${a.account_id}/campaigns`, { name: a.name, objective: a.objective, special_ad_categories: a.special_ad_categories, special_ad_category_country: a.special_ad_category_country, daily_budget: minorUnits("daily_budget", a.daily_budget, a.daily_budget_dollars), lifetime_budget: minorUnits("lifetime_budget", a.lifetime_budget, a.lifetime_budget_dollars), bid_strategy: a.bid_strategy, start_time: a.start_time, stop_time: a.stop_time, status: a.status }, a.workspaceId),
        );
      },
    }),
    defineTool({
      name: "meta_create_ad_set",
      title: "Create a Meta ad set",
      description:
        "POST /act_{id}/adsets in a campaign: optimization_goal (e.g. OFFSITE_CONVERSIONS, LINK_CLICKS, LANDING_PAGE_VIEWS, REACH), billing_event (usually IMPRESSIONS), daily_budget / lifetime_budget in Graph minor units (\"2000\" = $20.00; or *_dollars) unless the campaign has an Advantage+ campaign budget, bid_amount in minor units too (or bid_amount_dollars), targeting (Graph targeting spec; or use countries/age/genders shortcuts), promoted_object for conversion goals ({pixel_id, custom_event_type:'PURCHASE'}), schedule and attribution_spec. Created PAUSED by default.",
      schema: z.object({
        campaign_id: z.string(),
        name: z.string(),
        optimization_goal: z.enum(OPT_GOALS),
        billing_event: z.enum(["IMPRESSIONS", "LINK_CLICKS", "THRUPLAY", "POST_ENGAGEMENT", "PAGE_LIKES", "APP_INSTALLS"]).default("IMPRESSIONS"),
        destination_type: z.string().optional().describe("WEBSITE, APP, ON_AD (instant forms), MESSENGER, WHATSAPP, PHONE_CALL, ON_POST..."),
        daily_budget: graphMinor("Ad set daily budget"),
        daily_budget_dollars: dollars("Ad set daily budget", "daily_budget"),
        lifetime_budget: graphMinor("Ad set lifetime budget"),
        lifetime_budget_dollars: dollars("Ad set lifetime budget", "lifetime_budget"),
        bid_strategy: z.enum(BID_STRATEGIES).optional(),
        bid_amount: graphMinor("Bid cap / cost per result goal"),
        bid_amount_dollars: dollars("Bid cap / cost per result goal", "bid_amount"),
        targeting: z.record(z.string(), z.unknown()).optional().describe('Graph targeting spec, e.g. {"geo_locations":{"countries":["US"]},"age_min":18,"targeting_automation":{"advantage_audience":1}}'),
        countries: z.array(z.string()).optional().describe("Shortcut for targeting.geo_locations.countries (default: US)"),
        age_min: z.number().int().min(13).max(65).optional(),
        age_max: z.number().int().min(13).max(65).optional(),
        genders: z.array(z.union([z.literal(1), z.literal(2)])).optional().describe("1 men, 2 women; omit for all"),
        advantage_audience: z.boolean().optional(),
        promoted_object: z.record(z.string(), z.unknown()).optional(),
        attribution_spec: z.array(z.object({ event_type: z.enum(["CLICK_THROUGH", "VIEW_THROUGH", "ENGAGED_VIDEO_VIEW"]), window_days: z.number().int() })).optional(),
        start_time: z.string().optional(),
        end_time: z.string().optional(),
        status: z.enum(["ACTIVE", "PAUSED"]).default("PAUSED"),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const acct = accountOf(a.campaign_id, a.workspaceId);
        if (!acct) return { ok: false, error: { message: `(#100) Campaign ${a.campaign_id} not found. Use meta_get_ad_entities to list campaigns.` } };
        const targeting: Record<string, unknown> = a.targeting ? { ...a.targeting } : { geo_locations: { countries: a.countries ?? ["US"] } };
        if (!a.targeting && a.countries) targeting.geo_locations = { countries: a.countries };
        if (a.age_min !== undefined) targeting.age_min = a.age_min;
        if (a.age_max !== undefined) targeting.age_max = a.age_max;
        if (a.genders) targeting.genders = a.genders;
        if (a.advantage_audience !== undefined) targeting.targeting_automation = { advantage_audience: a.advantage_audience ? 1 : 0 };
        return result(
          graph(
            "POST",
            `${acct}/adsets`,
            { campaign_id: a.campaign_id, name: a.name, optimization_goal: a.optimization_goal, billing_event: a.billing_event, destination_type: a.destination_type, daily_budget: minorUnits("daily_budget", a.daily_budget, a.daily_budget_dollars), lifetime_budget: minorUnits("lifetime_budget", a.lifetime_budget, a.lifetime_budget_dollars), bid_strategy: a.bid_strategy, bid_amount: minorUnits("bid_amount", a.bid_amount, a.bid_amount_dollars), targeting, promoted_object: a.promoted_object, attribution_spec: a.attribution_spec, start_time: a.start_time, end_time: a.end_time, status: a.status },
            a.workspaceId,
          ),
        );
      },
    }),
    defineTool({
      name: "meta_create_ad",
      title: "Create a Meta ad",
      description:
        "POST /act_{id}/ads in an ad set. Reuse a creative (creative_id) or describe a link ad: page_id (defaults to the account's Page), image_hash (from meta_upload_image or meta_get_account_assets) or video_id, link, message (primary text), headline, description and call_to_action (SHOP_NOW, LEARN_MORE, SIGN_UP...). New ads go through simulated ad review before they deliver. Created PAUSED by default.",
      schema: z.object({
        adset_id: z.string(),
        name: z.string(),
        creative_id: z.string().optional(),
        page_id: z.string().optional(),
        image_hash: z.string().optional(),
        video_id: z.string().optional(),
        link: z.string().optional(),
        message: z.string().optional(),
        headline: z.string().optional(),
        description: z.string().optional(),
        call_to_action: z.string().default("LEARN_MORE"),
        url_tags: z.string().optional().describe("URL parameters, e.g. utm_source=facebook&utm_medium=paid"),
        status: z.enum(["ACTIVE", "PAUSED"]).default("PAUSED"),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        const acct = accountOf(a.adset_id, a.workspaceId);
        if (!acct) return { ok: false, error: { message: `(#100) Ad set ${a.adset_id} not found.` } };
        let creative: Record<string, unknown>;
        if (a.creative_id) creative = { creative_id: a.creative_id };
        else {
          const page = a.page_id ?? state(a.workspaceId).meta.accounts[acct]?.defaultPageId ?? undefined;
          const cta = { type: a.call_to_action, ...(a.link ? { value: { link: a.link } } : {}) };
          const story: Record<string, unknown> = { page_id: page };
          if (a.video_id) story.video_data = { video_id: a.video_id, image_hash: a.image_hash, message: a.message, title: a.headline, link_description: a.description, call_to_action: cta };
          else story.link_data = { link: a.link, message: a.message, name: a.headline, description: a.description, image_hash: a.image_hash, call_to_action: cta };
          creative = { object_story_spec: story };
        }
        return result(graph("POST", `${acct}/ads`, { adset_id: a.adset_id, name: a.name, creative, url_tags: a.url_tags, status: a.status }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_upload_image",
      title: "Upload an ad image",
      description: "POST /act_{id}/adimages from base64 bytes or a URL (stored by reference, never downloaded). Returns the image_hash to use in meta_create_ad.",
      schema: z.object({ account_id: z.string(), name: z.string().default("image.png"), base64: z.string().optional(), url: z.string().optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(graph("POST", `${a.account_id}/adimages`, { name: a.name, bytes: a.base64, url: a.url, width: a.width, height: a.height }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_update_entity",
      title: "Update a campaign, ad set or ad",
      description:
        "POST /{id}: change status (ACTIVE, PAUSED, ARCHIVED, DELETED), name, budget (Graph minor units, \"2500\" = $25.00, or *_dollars), bid amount, end time, or targeting. Large budget or bid changes and targeting edits are significant edits that can send an ad set back into the learning phase, exactly like Ads Manager.",
      schema: z.object({
        id: z.string(),
        status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"]).optional(),
        name: z.string().optional(),
        daily_budget: graphMinor("Daily budget"),
        daily_budget_dollars: dollars("Daily budget", "daily_budget"),
        lifetime_budget: graphMinor("Lifetime budget"),
        lifetime_budget_dollars: dollars("Lifetime budget", "lifetime_budget"),
        bid_amount: graphMinor("Bid cap / cost per result goal"),
        bid_amount_dollars: dollars("Bid cap / cost per result goal", "bid_amount"),
        bid_strategy: z.enum(BID_STRATEGIES).optional(),
        end_time: z.string().optional(),
        targeting: z.record(z.string(), z.unknown()).optional(),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a) {
        return result(graph("POST", a.id, { status: a.status, name: a.name, daily_budget: minorUnits("daily_budget", a.daily_budget, a.daily_budget_dollars), lifetime_budget: minorUnits("lifetime_budget", a.lifetime_budget, a.lifetime_budget_dollars), bid_amount: minorUnits("bid_amount", a.bid_amount, a.bid_amount_dollars), bid_strategy: a.bid_strategy, end_time: a.end_time, targeting: a.targeting }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_duplicate_entity",
      title: "Duplicate a campaign, ad set or ad",
      description: "POST /{id}/copies. deep_copy also copies children (ad sets and ads). Copies start PAUSED unless status_option is INHERITED_FROM_SOURCE, and new ads are reviewed again.",
      schema: z.object({ id: z.string(), deep_copy: z.boolean().default(true), status_option: z.enum(["PAUSED", "INHERITED_FROM_SOURCE"]).default("PAUSED"), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(graph("POST", `${a.id}/copies`, { deep_copy: a.deep_copy, status_option: a.status_option }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_get_leads",
      title: "Download leads from an instant form",
      description: "Lead retrieval (GET /{form_id}/leads or /{ad_id}/leads): id, created_time, ad/ad set/campaign ids and names, is_organic, platform and field_data [{name, values}]. Pass since (unix seconds) for leads after a time. Use meta_get_lead_forms to find form ids. Leads are simulated people with fake contact details.",
      schema: z.object({ form_id: z.string().optional(), ad_id: z.string().optional(), since: z.number().int().optional().describe("Only leads created after this unix time (seconds)."), limit: z.number().int().positive().max(500).default(100), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        const node = a.form_id ?? a.ad_id;
        if (!node) return { ok: false, error: { message: "Pass form_id or ad_id." } };
        const filtering = a.since !== undefined ? [{ field: "time_created", operator: "GREATER_THAN", value: a.since }] : undefined;
        return result(graph("GET", `${node}/leads`, { fields: "id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,is_organic,platform,field_data", limit: a.limit, filtering }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_get_lead_forms",
      title: "List instant forms for a Page",
      description: "GET /{page_id}/leadgen_forms: instant forms with status (DRAFT, ACTIVE, ARCHIVED), leads_count and questions (each question's key is the field_data name in leads).",
      schema: z.object({ page_id: z.string(), workspaceId }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      handler(a) {
        return result(graph("GET", `${a.page_id}/leadgen_forms`, { fields: "id,name,status,locale,leads_count,created_time,questions", limit: 100 }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_send_conversion_events",
      title: "Send Conversions API events",
      description:
        "Conversions API (POST /{dataset_id}/events). Each event needs event_name, event_time (unix seconds, within the last 7 days; 62 for physical_store), action_source (website, app, email, phone_call, chat, physical_store, system_generated, business_messaging, other) and user_data with at least one SHA-256 hashed key (em, ph, ...) or fbp/fbc/client_ip_address. Website events also need event_source_url and user_data.client_user_agent; Purchase needs custom_data.value and currency. Accepted events are recorded as server events in Events Manager; with test_event_code (Events Manager > Test events) they also show up in the Test events tool. One bad event fails the whole call. Max 1,000 events per call. Hashed values are validated, never stored.",
      schema: z.object({ dataset_id: z.string(), data: z.array(z.record(z.string(), z.unknown())).min(1).max(1000), test_event_code: z.string().optional(), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(graph("POST", `${a.dataset_id}/events`, { data: a.data, test_event_code: a.test_event_code }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_create_custom_audience",
      title: "Create a custom or lookalike audience",
      description:
        "POST /act_{id}/customaudiences. subtype CUSTOM = customer list (then add people with meta_add_audience_users), WEBSITE = people who visited (rule with event_sources [{id: dataset_id, type: 'pixel'}], retention_seconds, URL filters), LOOKALIKE = origin_audience_id + lookalike_spec {country, ratio 0.01-0.10}. Audiences take hours to populate and must reach about 100 people (1,000 for some uses) before they can deliver.",
      schema: z.object({
        account_id: z.string(),
        name: z.string(),
        subtype: z.enum(["CUSTOM", "WEBSITE", "LOOKALIKE"]).default("CUSTOM"),
        description: z.string().optional(),
        rule: z.record(z.string(), z.unknown()).optional(),
        origin_audience_id: z.string().optional(),
        lookalike_spec: z.record(z.string(), z.unknown()).optional(),
        workspaceId,
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(graph("POST", `${a.account_id}/customaudiences`, { name: a.name, subtype: a.subtype, description: a.description, rule: a.rule, origin_audience_id: a.origin_audience_id, lookalike_spec: a.lookalike_spec }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_add_audience_users",
      title: "Add or remove people in a customer list",
      description: "POST /{audience_id}/users (or remove=true for DELETE, replace=true for /usersreplace) with payload {schema: ['EMAIL_SHA256'], data: [[sha256], ...]}. Values must be SHA-256 hashes of normalized identifiers (MADID and EXTERN_ID are sent as is). Returns num_received and num_invalid_entries. Only counts are kept.",
      schema: z.object({ audience_id: z.string(), schema: z.union([z.string(), z.array(z.string())]), data: z.array(z.union([z.string(), z.array(z.string())])).min(1).max(10000), remove: z.boolean().default(false), replace: z.boolean().default(false), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a) {
        const payload = { schema: a.schema, data: a.data };
        if (a.remove) return result(graph("DELETE", `${a.audience_id}/users`, { payload }, a.workspaceId));
        return result(graph("POST", `${a.audience_id}/${a.replace ? "usersreplace" : "users"}`, { payload }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_create_creative",
      title: "Create an ad creative",
      description: "POST /act_{id}/adcreatives with an object_story_spec (page_id + link_data / video_data) or asset_feed_spec. Reuse it in meta_create_ad with creative_id. Images must already be uploaded (meta_upload_image).",
      schema: z.object({ account_id: z.string(), name: z.string().optional(), object_story_spec: z.record(z.string(), z.unknown()).optional(), asset_feed_spec: z.record(z.string(), z.unknown()).optional(), url_tags: z.string().optional(), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      handler(a) {
        return result(graph("POST", `${a.account_id}/adcreatives`, { name: a.name, object_story_spec: a.object_story_spec, asset_feed_spec: a.asset_feed_spec, url_tags: a.url_tags }, a.workspaceId));
      },
    }),
    defineTool({
      name: "meta_batch",
      title: "Graph batch request",
      description: "Run up to 50 Graph calls in one request (POST / with batch): [{method, relative_url, body?, name?, depends_on?}]. relative_url looks like 'act_123/campaigns?fields=id,name'; body is form-encoded ('name=X&status=PAUSED'). Later calls can use earlier results with {result=<name>:$.id}. Each call succeeds or fails on its own; the response is an array of {code, body}.",
      schema: z.object({ batch: z.array(z.object({ method: z.enum(["GET", "POST", "DELETE"]).default("GET"), relative_url: z.string(), body: z.string().optional(), name: z.string().optional(), depends_on: z.string().optional(), omit_response_on_success: z.boolean().optional() })).min(1).max(50), workspaceId }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      handler(a) {
        const r = graph("POST", "", { batch: a.batch, include_headers: "false" }, a.workspaceId);
        if (!r.ok) return result(r);
        const body = r.body as unknown as Array<{ code: number; body: string } | null>;
        return { ok: true, responses: body.map((x) => (x ? { code: x.code, body: JSON.parse(x.body) as unknown } : null)) };
      },
    }),
  ];
}

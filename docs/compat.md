# Platform-compatible APIs (Meta Marketing API and Google Ads API)

Paperbid's simulated accounts can be read and changed through endpoints that look like the real
**Meta Marketing API (Graph API v27.0)** and **Google Ads API (v26, REST)**: same paths, parameters,
field names, enums, money units, paging and error envelopes. Code you write against Paperbid (scripts,
notebooks, dashboards, agents) needs only a different base URL to talk to the real platforms later,
and everything you learn about the real APIs applies here.

Everything is simulated: paper money, fictional or bring-your-own brands, no request ever leaves your
machine, and nothing is affiliated with Meta or Google. These endpoints exist only in **local mode**
(`paperbid serve` / `npm run local`), like the rest of the API ([api.md](api.md)).

- [Base URLs and authentication](#base-urls-and-authentication)
- [Meta Marketing API (simulated)](#meta-marketing-api-simulated)
- [Google Ads API (simulated)](#google-ads-api-simulated)
- [Daily exports for data platforms](#daily-exports-for-data-platforms)
- [MCP tools](#mcp-tools)
- [What is and isn't simulated](#what-is-and-isnt-simulated)
- [Sources](#sources)

## Base URLs and authentication

| API | Base URL (default port 4100) | Version |
|---|---|---|
| Meta Marketing API | `http://localhost:4100/api/compat/meta/v27.0/` | v27.0 (also v25.0, v26.0; unversioned = latest) |
| Google Ads API | `http://localhost:4100/api/compat/google/v26/` | v26 (also v23, v24, v25) |
| Daily export | `http://localhost:4100/api/compat/export` | n/a |

- **Tokens.** With `PAPERBID_API_TOKEN` unset (the default on localhost) any token or none works, so
  SDK placeholders like `access_token=anything` are fine. With a token set, send it the way the real
  API expects: `Authorization: Bearer <token>` (both APIs), `access_token=<token>` (Meta) or
  `?token=` (export). A wrong token gets Meta's `(#190) Invalid OAuth access token` or Google's
  `401 UNAUTHENTICATED`.
- **OAuth.** Tools that insist on an OAuth flow can use the local authorization server: Graph-style
  `GET /dialog/oauth` and `GET /oauth/access_token` (code exchange, `fb_exchange_token` for a 60-day
  token) and `GET /debug_token` on the Meta base URL, and `/api/oauth/authorize` +
  `/api/oauth/token` for Google-style clients (point the client's auth and token URLs there). The
  issued `psat_...` tokens work as bearer tokens on both APIs. Details:
  [api.md, OAuth](api.md#oauth-for-tools-that-need-it).
- Google's `developer-token` and `login-customer-id` headers are accepted and ignored.
- **Workspace.** Calls use the current workspace; target another with `X-Paperbid-Workspace: <id>`
  or `?workspace=<id>`.
- Host / Origin / `Sec-Fetch-Site` protection is the same as the REST API
  ([api.md, Security model](api.md#security-model)). The local web UI's session cookie is accepted
  too; a `Sec-Fetch-Site` header on its own never is.
- **Limits.** Request bodies (JSON, form or multipart image uploads) are capped at 8 MB, counted
  while streaming (`413`). Parameter names `__proto__`, `prototype` and `constructor` are ignored.
- **Actor.** Writes are engine commands with actor `api` (or `mcp` from the MCP tools): they appear
  in Activity / change history, go through simulated ad review, can hit chaos errors (retry
  transient ones), and are deterministic.

## Meta Marketing API (simulated)

### Reads

| Request | Returns |
|---|---|
| `GET /me` | `{id, name}` of the simulated user |
| `GET /me/adaccounts` | Ad accounts (`id` `act_...`, `account_id`, `name`, `account_status` 1/2/3/101, `currency`, `amount_spent`, `spend_cap`, `balance`, `business`, `funding_source_details`...) |
| `GET /me/businesses`, `GET /{business_id}/owned_ad_accounts`, `/owned_pages`, `/adspixels` | Business portfolio assets |
| `GET /act_{id}` | Ad account |
| `GET /act_{id}/campaigns` \| `/adsets` \| `/ads` \| `/adcreatives` | Lists, newest first |
| `GET /act_{id}/insights` | Ads reporting (below) |
| `GET /act_{id}/adimages` \| `/advideos` \| `/customaudiences` \| `/promote_pages` \| `/adspixels` | Media library, audiences, Pages, datasets |
| `GET /act_{id}/minimum_budgets` | Minimum daily budgets, one row per currency (`min_daily_budget_imp`, `_video_views`, `_high_freq`, `_low_freq`, minor units). Meta returns these per account; Paperbid's amounts are sim values (`meta.adAccount.minimumBudgets`) |
| `GET /{campaign_id}`, `/{adset_id}`, `/{ad_id}`, `/{creative_id}` | One object |
| `GET /{campaign_id}/adsets` \| `/ads` \| `/insights`, `GET /{adset_id}/ads` \| `/insights`, `GET /{ad_id}/adcreatives` \| `/insights` | Children and reporting |
| `GET /{audience_id}` | Custom audience (`subtype`, `approximate_count_lower_bound` / `upper_bound`, `operation_status`, `delivery_status`, `lookalike_spec`) |
| `GET /{page_id}/leadgen_forms` | Instant forms (`status` DRAFT / ACTIVE / ARCHIVED, `leads_count`, `questions` with the `key` each answer uses) |
| `GET /{form_id}/leads`, `GET /{ad_id}/leads` | Lead retrieval, newest first: `id`, `created_time`, `ad_id` / `ad_name`, `adset_*`, `campaign_*`, `form_id`, `is_organic`, `platform`, `field_data: [{name, values}]`. `filtering=[{"field":"time_created","operator":"GREATER_THAN","value":<unix>}]` |
| `GET /{lead_id}` | One lead |

Graph conventions that apply everywhere:

- `fields=` picks fields. Without it you get the default (usually just `id`), like Graph. Nested
  expansion and modifiers work: `fields=name,adsets.limit(5){name,daily_budget},insights.date_preset(last_7d){spend,actions}`.
  Reference fields expand too: `adset{name,targeting}`, `creative{object_story_spec}`.
- Unknown fields fail with `(#100) Tried accessing nonexisting field (x) on node type (AdCampaignGroup)`.
- Lists are paged with cursors: `{data, paging:{cursors:{before, after}, next}}`; pass `limit`
  (default 25) and `after`.
- Edges hide `ARCHIVED` and `DELETED` objects unless you ask: `effective_status=["ACTIVE","PAUSED","DELETED"]`
  or `filtering=[{"field":"effective_status","operator":"IN","value":["ARCHIVED"]}]`.
- Money on objects is in the account currency's **minor unit** as a string: `"daily_budget":"5000"`
  is $50.00. Insights `spend` is in dollars (`"51.19"`). Times look like `2026-11-30T09:00:00+0000`.
- Ads Manager **drafts** are invisible to the API (as on Meta): publish them in the UI first.
- `status` is what you set; `effective_status` includes the parents and review
  (`CAMPAIGN_PAUSED`, `ADSET_PAUSED`, `PENDING_REVIEW`, `DISAPPROVED`, `WITH_ISSUES`, `PENDING_BILLING_INFO`...).
- Ad sets carry `learning_stage_info` (`LEARNING`, `SUCCESS`, `FAIL` = learning limited) with
  `conversions` and `last_sig_edit_ts`.

### Insights

`GET /{act_id|campaign_id|adset_id|ad_id}/insights` with the real parameters:

| Parameter | Notes |
|---|---|
| `fields` | Default `impressions,spend,date_start,date_stop`. Supported: account/campaign/adset/ad ids and names, `objective`, `optimization_goal`, `buying_type`, `attribution_setting`, `impressions`, `reach`, `frequency`, `spend`, `clicks`, `cpc`, `cpm`, `cpp`, `ctr`, `inline_link_clicks`, `inline_link_click_ctr`, `cost_per_inline_link_click`, `outbound_clicks`, `inline_post_engagement`, `actions`, `action_values`, `conversions`, `cost_per_action_type`, `purchase_roas`, `website_purchase_roas`, `video_*_watched_actions`, `cost_per_thruplay`, `quality_ranking`, `engagement_rate_ranking`, `conversion_rate_ranking`, `results`, `cost_per_result`, `estimated_ad_recallers` and more (error lists them all) |
| `level` | `account`, `campaign`, `adset`, `ad` (not above the node you query) |
| `date_preset` | `today`, `yesterday`, `last_3d` ... `last_90d`, `this_month`, `last_month`, `this_quarter`, `maximum`, ... Default `last_30d`. `last_Nd` ends yesterday |
| `time_range`, `time_ranges` | `{"since":"2026-11-01","until":"2026-11-30"}`; max 37 months back |
| `time_increment` | `1`..`90`, `monthly`, `all_days` (default) |
| `breakdowns` | `age`, `gender`, `country`, `region`, `publisher_platform`, `platform_position`, `impression_device`, `device_platform`, `hourly_stats_aggregated_by_advertiser_time_zone`, `product_id` (one family at a time) |
| `action_attribution_windows` | `1d_click`, `7d_click`, `28d_click`, `1d_ev`, `1d_view`. `7d_view` / `28d_view` were removed on 2026-01-12 and return nothing |
| `action_report_time` | `impression` (default), `conversion`, `mixed` |
| `use_account_attribution_setting` | Report every ad set with the account default attribution |
| `filtering`, `sort`, `summary` / `default_summary`, `limit`, `after` | As on Graph |

Every number is a string. Conversions come as arrays:

```json
"actions": [
  {"action_type": "link_click", "value": "242"},
  {"action_type": "omni_purchase", "value": "5", "1d_click": "4", "7d_click": "4", "1d_view": "1"},
  {"action_type": "offsite_conversion.fb_pixel_purchase", "value": "5", "1d_click": "4", "7d_click": "4", "1d_view": "1"}
],
"action_values": [{"action_type": "omni_purchase", "value": "484.08"}],
"purchase_roas": [{"action_type": "omni_purchase", "value": "1.322948"}]
```

`value` uses each ad set's attribution setting (7-day click, 1-day engaged-view, 1-day view by
default). Conversions are reported on the impression date and **keep arriving for days**, so
yesterday's purchases grow over the next week: the simulated attribution lag is the lesson.

**Async reports**: `POST /act_{id}/insights` (same params) returns `{report_run_id}`;
`GET /{report_run_id}` shows `async_status: "Job Completed"`; `GET /{report_run_id}/insights` pages
the results. Report runs live in server memory until restart.

### Writes

| Request | Maps to |
|---|---|
| `POST /act_{id}/campaigns` | `meta.campaign.create`. Requires `name`, `objective` (`OUTCOME_*`; legacy objectives like `CONVERSIONS` fail with subcode 2490408) and `special_ad_categories` (`[]` or `["NONE"]` when none apply). `daily_budget` / `lifetime_budget` here = Advantage+ campaign budget. `bid_strategy`, `spend_cap`, `start_time`, `stop_time`, `status` |
| `POST /act_{id}/adsets` | `meta.adset.create`: `campaign_id`, `name`, `optimization_goal`, `billing_event`, `destination_type`, budgets, `bid_amount`, `bid_strategy`, `bid_constraints.roas_average_floor`, `targeting`, `promoted_object` (`pixel_id` + `custom_event_type`), `attribution_spec`, `start_time`, `end_time`, `frequency_control_specs`, `adset_schedule`, `daily_min_spend_target` / `daily_spend_cap` |
| `POST /act_{id}/ads` | `meta.ad.create`: `adset_id`, `name`, `status`, `creative` = `{"creative_id": "..."}` or an inline `{"object_story_spec": {...}}` / `{"asset_feed_spec": {...}}` / `{"object_story_id": "..."}`, `url_tags` |
| `POST /act_{id}/adimages` | `meta.media.uploadImage` from `bytes` (base64, or a multipart file) or `url` (stored by reference). Returns `{images:{name:{hash,url}}}` |
| `POST /{campaign|adset|ad id}` | Updates (`name`, budgets, bids, targeting, creative...). `status` `ACTIVE`/`PAUSED` toggles, `ARCHIVED` archives, `DELETED` deletes. Returns `{"success": true}` |
| `POST /{id}/copies` | `meta.entities.duplicate` (`deep_copy`, `status_option`, `campaign_id` / `adset_id` for ad sets / ads) |
| `DELETE /{id}` | `meta.entities.delete` (custom audiences: `meta.audience.delete`) |
| `POST /act_{id}/adcreatives` | `meta.creative.create`: standalone creative from `object_story_spec` / `asset_feed_spec` / `object_story_id` (+ `name`) -> `{id}`, listed under `/act_{id}/adcreatives` and reusable as `creative={"creative_id": ...}`. Images and videos must already be in the account's media library |
| `POST /act_{id}/customaudiences` | `subtype=CUSTOM` (customer list, starts empty), `WEBSITE` (`rule` with `inclusions.rules[].event_sources [{id, type:"pixel"}]`, `retention_seconds`, URL `filter`), `ENGAGEMENT` (`rule` with `event_sources [{id, type:"page"\|"ig_business"\|"video"}]`, `retention_seconds` and an `event` filter: `page_engaged`, `page_visited`, `page_post_interaction`, `page_cta_clicked`, `page_messaged`, `page_or_post_save`, `page_liked`, `ig_business_profile_all`, `ig_business_profile_visit`, `ig_user_interacted_ad_or_organic`, `ig_user_messaged_business`, `ig_user_saved_media`, `ig_business_profile_follow`, `lead_generation_opened` / `_dropoff` / `_submitted` (optional `lead_gen_form_id` filter), `video_watched`, `video_view_10s`, `video_view_25_percent` ... `video_completed`), or `LOOKALIKE` (`origin_audience_id`, `lookalike_spec {ratio, starting_ratio}`; `country` is optional and legacy, since lookalikes now use the ad set's locations) -> `{id}` |
| `POST /{audience_id}` | Update `name`, `description`, `rule` / `retention_days` (website audiences) |
| `POST /{audience_id}/users`, `DELETE /{audience_id}/users`, `POST /{audience_id}/usersreplace` | Customer list rows: `payload={"schema":["EMAIL_SHA256",...],"data":[["<sha256>",...],...]}` (max 10,000 rows per call). Values must be SHA-256 hashes (`MADID`, `EXTERN_ID` plain). Returns `{audience_id, session_id, num_received, num_invalid_entries, invalid_entry_samples}`. Only counts and identifier types are kept |
| `POST /{dataset_id}/events` | Conversions API, see below |
| `POST /` (or `/v27.0`) with `batch=[...]` | Batch requests, see below |

**Conversions API.** `POST /{dataset_id}/events` with `data=[...]` (up to 1,000 events) and optional
`test_event_code`. Each event is validated like Meta does: `event_name`, `event_time` (unix seconds,
not in the future, at most 7 days old, 62 for `physical_store`: subcode 2804003 "Event Timestamp Too Old"), `action_source`
(`website`, `app`, `email`, `phone_call`, `chat`, `physical_store`, `system_generated`,
`business_messaging`, `other`), `user_data` with at least one customer information parameter
(`em`, `ph`, `fn`, `ln`, `ct`, `st`, `zp`, `country` must be SHA-256 hashed; `fbp`, `fbc`,
`client_ip_address`, `client_user_agent`, `external_id`), website events also need
`event_source_url` and `client_user_agent`, app events need `app_data.extinfo`, and `Purchase` needs `custom_data.value` and `currency`.
The response is `{events_received, messages, fbtrace_id}` (`messages` warns about events the
dataset doesn't track yet). Accepted events of every action source are recorded in Events Manager
as server events (with `event_id` and a browser twin they count as deduplicated), and with
`test_event_code` (open Events Manager > Test events first; a stale code is rejected) they also
appear in the Test events tool. `physical_store` events may be up to 62 days old. One bad event
fails the whole request, as on Meta. User data is reduced to which keys were sent and never stored.

**Batch requests.** `POST /` (Graph root, also `/api/compat/meta/v27.0`) with
`batch=[{"method":"POST","relative_url":"act_1/campaigns","body":"name=X&objective=OUTCOME_TRAFFIC&special_ad_categories=[]","name":"camp"},{"method":"GET","relative_url":"{result=camp:$.id}?fields=name","depends_on":"camp"}]`.
At most 50 requests; they run in order on one workspace. `relative_url` may start with a version
(`v27.0/me`). The response is an array of `{code, headers, body}` with `body` as a JSON string
(`include_headers=false` drops headers). A named request that others depend on is answered with
`null` on success unless `omit_response_on_success: false`. JSONPath references
`{result=<name>:$.<path>}` (with `[0]` / `[*]`) read earlier results. As on Graph, a failed request
doesn't roll back the others, and requests that depend on it fail.

`execution_options=["validate_only"]` validates without saving. Params can be form fields, multipart
or JSON; objects such as `targeting` may be JSON strings, like the SDKs send them. Graph's
`POST ...?method=DELETE` tunneling and `suppress_http_code=1` work.

Unlike Graph, **`GET ...?method=POST` is not supported**: writes need a real `POST` (or `DELETE`).
A GET can be sent by any web page you visit (an `<img>` or a link, with no `Origin` header), so
tunneling writes through GET would let other sites change your local workspace. Such a GET answers
`(#100) Unsupported request - method type: get`.

Targeting: `geo_locations` (`countries`, `regions` with Paperbid keys like `US-TX`, `cities`, `zips`
`US:77479`, `custom_locations`, `location_types`), `excluded_geo_locations`, `age_min`, `age_max`,
`genders` (`[1]` men, `[2]` women), `locales`, `custom_audiences`, `excluded_custom_audiences`,
`flexible_spec`, `targeting_automation.advantage_audience`, `publisher_platforms` +
`facebook_positions` / `instagram_positions` / ... (manual placements; omit for Advantage+
placements), `device_platforms`, `user_os`. Detailed targeting `exclusions` fail, as they do since 2025.

### Errors

```json
{"error": {"message": "(#100) Objective CONVERSIONS is invalid. Use one of the following: ...",
  "type": "OAuthException", "code": 100, "error_subcode": 2490408, "is_transient": false,
  "error_user_title": "Objective is no longer available", "error_user_msg": "...", "fbtrace_id": "A..."}}
```

Rejections from the simulated platform keep their Ads Manager copy (`(#100) Your daily budget must
be at least $1.00.`). Unknown ids: code 100, subcode 33, `GraphMethodException`. Expired versions
(v24.0 and older): code 2635. Chaos errors are codes 1, 2, 17 or 80004 with `is_transient: true`
(HTTP 500 for 1/2): retry them.

### Example

```sh
G=http://localhost:4100/api/compat/meta/v27.0
curl -s "$G/me/adaccounts?fields=id,name,account_status,amount_spent"
ACT=act_1000123456789001
curl -s -X POST "$G/$ACT/campaigns" -d name="Holiday traffic" -d objective=OUTCOME_TRAFFIC \
  -d special_ad_categories='[]' -d status=PAUSED
curl -s "$G/$ACT/insights" --get -d level=campaign -d date_preset=last_7d \
  -d fields=campaign_name,spend,impressions,actions,purchase_roas \
  --data-urlencode 'action_attribution_windows=["7d_click","1d_view"]'
```

Python, with the official `facebook-business` SDK (point its Graph base URL at Paperbid; the attribute
lives on `FacebookSession` in current SDK versions, check yours):

```python
from facebook_business.api import FacebookAdsApi, FacebookSession
from facebook_business.adobjects.adaccount import AdAccount
FacebookSession.GRAPH = "http://localhost:4100/api/compat/meta"
FacebookAdsApi.init(access_token="paperbid", api_version="v27.0")
print(AdAccount("act_1000123456789001").get_insights(fields=["spend", "actions"], params={"date_preset": "last_7d"}))
```

## Google Ads API (simulated)

### Methods

| Request | Notes |
|---|---|
| `GET customers:listAccessibleCustomers` | `{resourceNames: ["customers/1234567890"]}` |
| `POST customers/{id}/googleAds:search` | `{query, pageToken?, returnTotalResultsCount?, summaryRowSetting?}` -> `{results, fieldMask, nextPageToken?, totalResultsCount?, summaryRow?}`. Fixed page size 10,000; `pageSize` fails with `PAGE_SIZE_NOT_SUPPORTED` |
| `POST customers/{id}/googleAds:searchStream` | Same query; returns a JSON array of batches `[{results, fieldMask, requestId}]` |
| `POST customers/{id}/googleAds:mutate` | `mutateOperations` with `campaignBudgetOperation`, `campaignOperation`, `adGroupOperation`, `adGroupCriterionOperation`, `adGroupAdOperation`; temporary ids (`customers/{id}/campaigns/-1`) link resources created in the same request |
| `POST customers/{id}/campaignBudgets:mutate`, `campaigns:mutate`, `adGroups:mutate`, `adGroupCriteria:mutate`, `adGroupAds:mutate` | `{operations:[{create \| update + updateMask \| remove}], partialFailure?, validateOnly?, responseContentType?}` -> `{results:[{resourceName}], partialFailureError?}` |

Customer ids are the 10 digits without dashes (`customers/4601464682`). JSON uses lowerCamelCase,
int64 values are strings (`"clicks": "1159"`), money is in micros (`"costMicros": "414920000"` =
$414.92), enums are names. Every response carries a `request-id` header.

### GAQL

`SELECT ... FROM ... [WHERE ... AND ...] [ORDER BY ... [ASC|DESC]] [LIMIT n] [PARAMETERS include_drafts=true, omit_unselected_resource_names=true]`

- Operators: `=`, `!=`, `>`, `>=`, `<`, `<=`, `IN`, `NOT IN`, `LIKE`, `NOT LIKE` (`%`, `_`),
  `CONTAINS ANY|ALL|NONE`, `IS NULL`, `IS NOT NULL`, `REGEXP_MATCH`, `NOT REGEXP_MATCH`, `BETWEEN`, `DURING`.
- Dates: `segments.date DURING LAST_7_DAYS` (also `TODAY`, `YESTERDAY`, `LAST_14_DAYS`,
  `LAST_30_DAYS`, `THIS_MONTH`, `LAST_MONTH`, `THIS_WEEK_SUN_TODAY`, `THIS_WEEK_MON_TODAY`,
  `LAST_WEEK_SUN_SAT`, `LAST_WEEK_MON_SUN`, `LAST_BUSINESS_WEEK`), `BETWEEN 'YYYY-MM-DD' AND 'YYYY-MM-DD'`,
  comparisons, and `segments.week|month|quarter|year` filters (first day of the period).
  `LAST_7_DAYS` ends yesterday. Selecting a date segment requires a date filter
  (`EXPECTED_FILTERS_ON_DATE_RANGE`); with no date filter metrics cover all time.
- FROM resources (17): `customer`, `campaign`, `campaign_budget`, `bidding_strategy` (portfolio
  strategies; metrics summed over the campaigns using them), `ad_group`, `ad_group_ad`,
  `ad_group_criterion` and `campaign_criterion` (no metrics, like the API), `keyword_view`,
  `search_term_view`, `asset_group`, `asset` (asset library: text, image, sitelink, callout,
  snippet, call, lead form, promotion, app, page feed fields), `conversion_action` (settings, plus
  conversion metrics only), `label`, `geographic_view` and `user_location_view` (traffic split over
  the campaign's targeted locations, with `segments.geo_target_most_specific_location` / `_region` /
  `_state` / `_city` / `_metro`), `landing_page_view` (`unexpanded_final_url`).
  Each can select its attributed resources (e.g. `campaign.*` and `customer.*` FROM `ad_group`).
  Ask the `google_get_resource_metadata` MCP tool, or read
  `packages/engine/src/compat/google/resources.ts`, for every field.
- Segments: `segments.date`, `week`, `month`, `quarter`, `year`, `day_of_week`, `hour`, `device`,
  `ad_network_type`, `conversion_action`, `conversion_action_name`, `conversion_action_category`,
  `geo_target_*` (location views), and for search terms `search_term_match_type`,
  `search_term_match_source`, `keyword.info.text`, `keyword.info.match_type`. Non-date segments used
  in WHERE must be selected.
- **Segments below the level the sim stores them at** work too: device is stored per ad group and hour
  per campaign, so `keyword_view` / `ad_group_ad` x `segments.device` and `ad_group` / `ad_group_ad` /
  `keyword_view` x `segments.hour` split each row by its ad group's (or campaign's) segment shares.
  Per-entity totals stay exact; the cells are estimates.
- **Several segments per query** work: `segments.date, segments.device, segments.ad_network_type`
  or `segments.hour, segments.device`. The sim stores one non-date segment per stat row (to keep
  workspaces small), so cross cells are estimated: each metric is split by every segment's share for
  that entity and day. Every single-segment total stays exact (sum the device x network rows over
  networks and you get the device report); the split inside a cell assumes the segments are
  independent, which real traffic isn't quite.
- Metrics: `impressions`, `clicks`, `cost_micros`, `ctr`, `average_cpc`, `average_cpm`,
  `average_cost`, `interactions`, `interaction_rate`, `conversions`, `conversions_value`,
  `all_conversions`, `cost_per_conversion`, `conversions_from_interactions_rate`,
  `value_per_conversion`, `conversions_by_conversion_date`, `search_impression_share` (`< 10%` =
  0.0999, `> 90%` = 0.9001), `search_budget_lost_impression_share`, `search_rank_lost_impression_share`,
  `search_top_impression_share`, `search_absolute_top_impression_share`, `top_impression_percentage`,
  `absolute_top_impression_percentage`, `invalid_clicks`...
- Rows whose metrics are all zero are left out, as the API does.
- Errors are real `QueryError` reasons: `UNRECOGNIZED_FIELD`, `BAD_ENUM_CONSTANT`,
  `PROHIBITED_RESOURCE_TYPE_IN_SELECT_CLAUSE`, `PROHIBITED_METRIC_IN_SELECT_OR_WHERE_CLAUSE`,
  `EXPECTED_REFERENCED_FIELD_IN_SELECT_CLAUSE`, `INVALID_STRING_VALUE`, `STRING_NOT_TERMINATED`...

```sh
GA=http://localhost:4100/api/compat/google/v26
curl -s "$GA/customers:listAccessibleCustomers"
curl -s -X POST "$GA/customers/4601464682/googleAds:search" -H 'content-type: application/json' -d '{
  "query": "SELECT campaign.name, metrics.clicks, metrics.cost_micros, metrics.search_impression_share FROM campaign WHERE segments.date DURING LAST_7_DAYS ORDER BY metrics.cost_micros DESC"}'
```

### Mutates

- **Budgets** (`campaign_budget`): `name`, `amount_micros` (multiple of 10,000), `delivery_method`,
  `explicitly_shared` (default true, like the API), `total_amount_micros` (with its campaign only).
- **Campaigns**: `name`, `status`, `advertising_channel_type` (`SEARCH`, `DISPLAY`, `SHOPPING`,
  `PERFORMANCE_MAX`, `DEMAND_GEN`, `VIDEO`, `MULTI_CHANNEL`), `campaign_budget`, one bidding scheme
  (`manual_cpc`, `target_spend` = Maximize clicks, `maximize_conversions{target_cpa_micros}`,
  `maximize_conversion_value{target_roas}`, `target_impression_share`, `target_cpa`, `target_roas`,
  `bidding_strategy` for portfolios), `network_settings`, `start_date`, `end_date`,
  `tracking_url_template`, `final_url_suffix`, `geo_target_type_setting`. Updates need `updateMask`
  (`FIELD_MASK_MISSING` otherwise); `status: REMOVED` needs a `remove` operation.
- **Ad groups**: `name`, `campaign`, `status`, `type`, `cpc_bid_micros`, `cpm_bid_micros`,
  `target_cpa_micros`, `target_roas`, `ad_rotation_mode`.
- **Ad group criteria**: keywords (`keyword.text`, `keyword.match_type`), `negative`, `status`,
  `cpc_bid_micros`, `final_urls`. Resource names are `adGroupCriteria/{adGroupId}~{criterionId}`.
- **Ad group ads**: `ad.responsive_search_ad` (headlines, descriptions, pins, paths), `ad.final_urls`,
  `status`. Updates change `status` only (edit ad content in the UI or REST API: Google Ads replaces
  edited ads with new ones).

Errors and partial failures use `GoogleAdsFailure` with `location.fieldPathElements`:

```json
{"error": {"code": 400, "message": "Request contains an invalid argument.", "status": "INVALID_ARGUMENT",
  "details": [{"@type": "type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure",
    "errors": [{"errorCode": {"campaignBudgetError": "NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT"},
      "message": "...", "location": {"fieldPathElements": [{"fieldName": "operations", "index": 0},
      {"fieldName": "create"}, {"fieldName": "amount_micros"}]}}], "requestId": "..."}]}}
```

Without `partialFailure` a request is atomic: one bad operation rejects everything. Chaos errors map
to `internalError.TRANSIENT_ERROR` (500), `quotaError.RESOURCE_EXHAUSTED` (429) and
`databaseError.CONCURRENT_MODIFICATION` (409): retry with backoff. Unknown customers get
`403 PERMISSION_DENIED` / `authorizationError.USER_PERMISSION_DENIED`.

**Client libraries.** Google's official libraries (Python, Java, .NET, PHP, Ruby, Perl) use gRPC and
can't be pointed at a REST URL. Use plain REST (any HTTP client), the Paperbid MCP tools, or the
REST-based community clients that accept a base URL.

## Daily exports for data platforms

`GET /api/compat/export?platform=meta|google&level=...&since=YYYY-MM-DD&until=YYYY-MM-DD&format=csv|json[&account_id=...]`

| Platform | Levels | Extra columns |
|---|---|---|
| `meta` | `account`, `campaign` (default), `adset`, `ad` | `reach`, `frequency`, `link_clicks`, `landing_page_views`, `purchases`, `purchase_value`, `leads`, `add_to_cart`, `initiate_checkout`, `results`, `result_type`, `cost_per_result` |
| `google` | `account`, `campaign` (default), `ad_group`, `ad`, `keyword` | `keyword_id`, `keyword_text`, `match_type`, `quality_score`, `interactions`, `all_conversions`, `search_impression_share`, `search_budget_lost_impression_share`, `search_rank_lost_impression_share` |

Both start with the same columns (`date, platform, account_id, account_name, currency, campaign_id,
campaign_name, group_id, group_name, ad_id, ad_name, impressions, clicks, spend, conversions,
conversion_value, ctr, cpc, cpm, cost_per_conversion, roas`), so Meta and Google rows blend in one
sheet. Default range: the last 30 days through today. One row per day and entity with delivery.
CSV is RFC 4180 (`download=0` shows it inline). Text cells that a spreadsheet would run as a
formula (starting with `=`, `+`, `-`, `@`, tab or carriage return, for example a campaign named
`=HYPERLINK(...)` in an imported workspace) are prefixed with `'`, following
[OWASP's CSV injection guidance](https://owasp.org/www-community/attacks/CSV_Injection); numbers
(and numeric text like `-12.5`) are written as-is. JSON output is never altered. Numbers equal what the simulated UIs show at the
current sim time, including reporting delay and attribution lag: re-export after a few simulated
days and recent conversions will have grown.

## MCP tools

The MCP server (`paperbid mcp`, or `/api/mcp`) includes curated tools that speak these APIs, modeled
on the official Meta Ads and Google Ads MCP servers. Outputs keep the API shapes.

**Money units differ by platform, exactly as in the real APIs:**

| | This compat API | `meta_*` MCP tools | `google_*` MCP tools |
|---|---|---|---|
| Meta budgets / bids | minor units: `daily_budget="5000"` = $50.00 | same minor units (`daily_budget: "5000"`), or `daily_budget_dollars: 50` | n/a |
| Google budgets / bids | micros: `amountMicros="50000000"` = $50.00 | n/a | dollars (`daily_budget: 50`), converted to `amountMicros` |

So a `meta_*` tool call and a Graph request with the same field name always mean the same amount;
pass either `daily_budget` or `daily_budget_dollars`, not both (that is a `(#100)` error).

| Meta | Google |
|---|---|
| `meta_get_ad_accounts` | `google_list_accessible_customers` |
| `meta_get_account_assets` (Pages, pixels, images) | `google_search` (GAQL) |
| `meta_get_ad_entities` (campaigns, ad sets, ads, creatives) | `google_get_resource_metadata` |
| `meta_get_insights` | `google_get_performance` (returns the GAQL it ran) |
| `meta_create_campaign` | `google_get_search_terms` |
| `meta_create_ad_set` | `google_keyword_ideas` |
| `meta_create_ad` | `google_create_campaign` (budget + campaign, one atomic mutate) |
| `meta_upload_image` | `google_create_ad_group` |
| `meta_update_entity` | `google_add_keywords` (partial failure) |
| `meta_duplicate_entity` | `google_create_responsive_search_ad` |
| `meta_get_lead_forms`, `meta_get_leads` | `google_update_status`, `google_update_budget` |
| `meta_send_conversion_events` (Conversions API) | `google_mutate` (raw `googleAds:mutate`) |
| `meta_create_custom_audience`, `meta_add_audience_users` | |
| `meta_create_creative`, `meta_batch` | |

New campaigns, ad sets and ads default to `PAUSED` so an agent can't spend paper money by accident;
ask it to activate them. Tool errors return the platform error text (`queryError.UNRECOGNIZED_FIELD:
...`, `(#100) ...`) with the full envelope in `platformError`.

## What is and isn't simulated

Honest limits, so you know when the simulator and the real APIs differ:

- **Meta**: `url_tags` on a standalone creative is ignored (set it on the ad). Custom audiences through
  Graph cover customer lists, website, engagement (Page, Instagram, lead form, video) and lookalike
  audiences; app, offline and catalog sources need REST / MCP `meta.audience.createCustom`. Catalogs
  aren't exposed over Graph (use the UI, REST API or MCP `run_command`). Region / city keys are
  Paperbid's (`US-TX`, city ids from the targeting search), not Meta's numeric keys.
  Rate-limit headers (`x-business-use-case-usage`) aren't sent. Times on ad account, campaign,
  ad set, ad and image objects use the account's UTC offset (`2026-11-30T03:00:00-0600`) and
  `date_preset` / `segments.date DURING` ranges are relative to the account's today, like the real
  APIs; `timezone_offset_hours_utc` follows DST.
- **Google**: GAQL resources other than the 17 above (for example `ad_group_asset`,
  `campaign_asset`, `change_event`, `shopping_performance_view`, `gender_view`) return
  `PROHIBITED_RESOURCE_TYPE_IN_FROM_CLAUSE`. Up to four non-date segments combine per query, with
  the proportional split described above. Device segments exist down to ad group level and hour
  segments at campaign / account level; finer combinations return no rows. Location views split
  traffic over targeted locations by population weight (12% `AREA_OF_INTEREST` for "presence or
  interest" campaigns); `user_location_view.targeting_location` is always true. Mutates cover
  budgets, campaigns, ad groups, keyword criteria and responsive search ads; locations, languages,
  audiences, assets and asset groups are set through the UI, REST API or MCP `run_command`. New
  campaigns target the United States by default. A non-shared budget made with
  `campaignBudgets:mutate` is stored as a shared budget unless the engine supports standalone
  budgets; create it in the same `googleAds:mutate` as its campaign to get a true campaign budget.
- **Both**: OAuth is local and single-user (see [api.md](api.md#oauth-for-tools-that-need-it));
  data never leaves your machine; cloud services (Windsor, Composio hosted tools, Looker Studio)
  can't reach `localhost` unless you expose it yourself (see
  [integrations.md](integrations.md#windsorai-and-other-marketing-data-platforms)).

## Sources

Verified 2026-11-29. Constants live next to the code with the same links.

- Graph API / Marketing API versions: https://developers.facebook.com/docs/graph-api/changelog
  (v27.0 released 2026-11-04; v26.0 2026-07-29; v25.0 2026-02-18; Marketing API v24.0 available until 2026-10-06)
- Insights parameters and fields: https://developers.facebook.com/docs/marketing-api/insights/parameters ,
  https://developers.facebook.com/docs/marketing-api/reference/ad-account/insights
- Attribution windows removed 2026-01-12: https://developers.facebook.com/blog/post/2025/10/16/ads-insights-api-metric-availability-updates/
- Graph field expansion, paging, errors: https://developers.facebook.com/docs/graph-api/guides/field-expansion ,
  https://developers.facebook.com/docs/graph-api/results , https://developers.facebook.com/docs/graph-api/guides/error-handling
- Ad objects: https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group ,
  https://developers.facebook.com/docs/marketing-api/reference/ad-campaign ,
  https://developers.facebook.com/docs/marketing-api/reference/adgroup ,
  https://developers.facebook.com/docs/marketing-api/audiences/reference/basic-targeting
- Google Ads API release notes (v26 released 2026-10-14, v26.2 2026-11-11): https://developers.google.com/google-ads/api/docs/release-notes
- GAQL grammar and date ranges: https://developers.google.com/google-ads/api/docs/query/grammar ,
  https://developers.google.com/google-ads/api/docs/query/date-ranges
- QueryError reasons: https://developers.google.com/google-ads/api/reference/rpc/v26/QueryErrorEnum.QueryError
- REST reference and errors: https://developers.google.com/google-ads/api/rest/reference/rest/v26 ,
  https://developers.google.com/google-ads/api/docs/best-practices/error-types
- Field reference: https://developers.google.com/google-ads/api/fields/v26/overview (geographic_view
  fields, resource name and geo segments re-checked 2026-11-30; the other new resources follow the
  same reference)
- Graph batch requests: https://developers.facebook.com/docs/graph-api/batch-requests
- Conversions API: https://developers.facebook.com/docs/marketing-api/conversions-api/using-the-api ,
  https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/server-event ,
  https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters
- Lead retrieval: https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving
- Custom audiences and customer lists: https://developers.facebook.com/docs/marketing-api/audiences/guides/custom-audiences ,
  https://developers.facebook.com/docs/marketing-api/audiences/guides/website-custom-audiences ,
  https://developers.facebook.com/docs/marketing-api/audiences/guides/lookalike-audiences
- Ad creatives: https://developers.facebook.com/docs/marketing-api/reference/ad-creative
- Facebook Login manual flow (dialog/oauth, oauth/access_token, debug_token): https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow
- OAuth 2.0 / PKCE / metadata / introspection: RFC 6749, RFC 7636, RFC 8414, RFC 7662

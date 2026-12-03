# Meta commands (engine)

Owner: meta commands team. Implements `docs/platforms/meta.md` Part 3 (commands) and Part 4.1 (queries).

| File | Contents |
|---|---|
| `index.ts` | `metaCommands`, `metaCommandQueries`, plus helpers other teams may import read-only |
| `shared.ts` | zod building blocks, error helpers (`err`, `customErr`), normalizers for partial inputs, draft staging |
| `validate.ts` | `validateCampaign` / `validateAdSet` / `validateAd` (lenient vs full) and draft warnings |
| `core.ts` | Entity builders, `stageItems` (drafts), `commitBatch` (full validation + publish semantics) |
| `structure.ts` | Campaign / ad set / ad commands, status, archive, delete, duplicate, bulk budgets, budget scheduling, Advantage+ migration, drafts publish/discard, request review |
| `review.ts` | Policy review submission, outcome reconstruction, appeals, `revealDueMetaReviews` |
| `account.ts` | Ad account settings, spending limit, billing, business portfolio, Pages, Instagram, apps, posts, media |
| `audiences.ts`, `audience-size.ts` | Custom / lookalike / saved audiences; audience size seeding |
| `events.ts` | Datasets, connections, event setup, test events, offline uploads, custom conversions |
| `catalogs.ts` | Catalogs, items, feeds, product sets (`productSetItems`) |
| `leads.ts` | Instant forms, Leads Center |
| `tools.ts` | Experiments (A/B, conversion lift, brand lift), automated rules, recommendations, column presets, saved reports |
| `api-objects.ts` | Marketing API objects tools create directly: `meta.creative.create` (+ `meta.creatives.list`, `meta.creative.get`; ads reuse one with `meta.ad.create`/`meta.ad.update` `{creativeId}`), `meta.dataset.sendEvents` (Conversions API ingestion: 1,000 events per request, 7-day / 62-day `event_time` window, required website fields, whole-request rejection, `test_event_code`; returns `{events_received, messages, fbtrace_id}`), lead retrieval `meta.lead.get` / `meta.form.leads` (Graph `field_data` shape) |
| `queries.ts` | Read queries (`meta.entities.list`, `meta.drafts.validate`, `meta.adPreview`, `meta.activity`, ...) |

## Conventions

- **Fields** in `SimError.field` are entity-relative paths (`budget.amount`, `audience.ageMin`, `creative.media.0`) for create, update and publish. `meta.campaign.createWithChildren` prefixes them with `campaign.`, `adSet.` or `ad.`.
- **Drafts.** `asDraft` defaults to true for the `user` actor and false for `api`/`mcp`/`cli`. With asDraft, published entities get `draft.changes` and unpublished ones are edited in place, using lenient validation. A live write runs full validation and applies publish semantics through `commitBatch`. When an API actor edits a never-published UI draft, the edit stays a draft: publish it with `meta.drafts.publish`.
- **Publish errors.** `meta.drafts.publish` is all-or-nothing and fails with `publish_blocked`, listing one line per problem. A live single-entity write fails with the first error instead.
- **Learning resets** use `model.significantEdits`, adding an ad to a live ad set, and turning an ad set back on after 7 or more days off. The reset sets `learning.phase = "learning"`, `startedAt`, `lastSignificantEditAt`, `resetCount` and `eventsSinceStart = 0`.
- **Review.** `review.decision` is pre-computed with `policy.reviewAd`, using an rng seeded from (seed, ad id, reviewCount). That makes `metaReviewOutcome(state, adId)` rebuild the full `ReviewOutcome` (findings, false positive, appeal odds, `reviewId = rev_meta_<adId>_<n>`). Delivery should use it with `recordReviewOutcome`. `revealDueMetaReviews(draft, ctx, until)` is an optional helper that applies due reviews and appeals idempotently.
- **Offline uploads** add to today's `dataset.eventStats` row as server events. Delivery attributes them.
- **Creatives.** Publishing an ad snapshots its creative, but reuses an identical existing creative (the one passed as `creativeId`, or an unused identical one) instead of making a copy.

// OWNER: policy-chaos team. Ad review library used by the Meta and Google systems.
//
// =====================================================================================================
// CONTRACT
// =====================================================================================================
//
//   reviewAd(input: AdReviewInput, rng: Rng, opts?: ReviewOptions) => ReviewOutcome
//
// Call it whenever an ad / asset / creative is published or edited (both platforms). Pure and deterministic:
// it consumes exactly ONE draw from `rng` (everything else comes from a forked stream), so passing ctx.rng
// from a command handler is safe and reproducible.
//
// INPUT (AdReviewInput, all optional except `platform`; see policy/types.ts for docs on every field)
//   platform            "meta" | "google"
//   entity / adFormat   "ad" | "asset" | "sitelink" | "asset_group"... / "single_image" | "responsive_search_ad"...
//                       (entity containing "asset"/"sitelink"/"callout" -> Google asset labels "Approved (limited)")
//   primaryTexts[], headlines[], longHeadlines[], descriptions[], displayPaths[] (path1, path2),
//   sitelinks[{text, description1, description2, assetId}], callouts[], structuredSnippets[], businessName,
//   cta, fields[{field, value, assetId?, kind?}]   <- any extra text, already labeled
//   landingPage { finalUrl, displayUrl?, status?: "ok"|"not_found"|"server_error"|"timeout"|"dns_error"|
//                 "redirect_offdomain"|"under_construction"|"geo_blocked"|"login_wall"|"malware"|"cloaking"|
//                 "popups_block_exit", httpStatus?, content? (page text summary), mismatch? }
//   brand               a market Brand is assignable (name, vertical, description, policy profile, competitors)
//   specialAdCategories Meta campaign special_ad_categories (FINANCIAL_PRODUCTS_SERVICES, EMPLOYMENT, HOUSING,
//                       ISSUES_ELECTIONS_POLITICS; legacy "CREDIT" accepted)
//   targeting           { ageMin, ageMax, locations: ISO country codes (default ["US"]), genders, interests }
//   creatives[]         { id, type, tags?: CreativeTag[] ("before_after","text_heavy","nudity","fake_ui",...),
//                         overlayText?, transcript? }
//   verification        { financialServices, political, healthcare, gambling, crypto, dating, trademarks[] }
//   accountHistory      from accountPolicyHistory(state, accountId)
//   subjectId           the ad/asset id (mixed into the forked stream)
//
// OPTIONS (ReviewOptions)
//   now                 sim time; sets outcome.reviewCompleteAt
//   backlogMultiplier   from chaos reviewDelayMultiplier(state, platform) (>1 during review_backlog incidents)
//   mode                "create" | "edit"
//   noFalsePositives    disable simulated reviewer mistakes (previews, tests)
//   falsePositiveRate   override (default ~1.5%, up to 3% for sensitive verticals / risky accounts)
//
// OUTPUT (ReviewOutcome)
//   decision            "approved" | "approved_limited" | "rejected"
//   statusLabel         Meta "Active" | "Rejected"; Google "Eligible" | "Eligible (limited)" | "Disapproved"
//                       (assets: "Approved" | "Approved (limited)" | "Disapproved")
//   title, message      platform-style headline and body ("Ad rejected", "Disapproved: Capitalization")
//   findings[]          { policyId, policyName (real name), section, topic (API-style), severity
//                         ("disapproved"|"limited"|"warning"), explanation (help-center style), fix, helpUrl
//                         (real policy page), triggers[{field, assetId?, excerpt}], appealable, limitedIn?,
//                         falsePositive?, enforcement ("none"|"standard"|"strike"|"egregious") }
//   assetResults[]      per field / asset verdicts (use for RSA assets, PMax asset groups, sitelinks,
//                       Meta flexible text options): { field, assetId?, decision, policyIds }
//   reviewMinutes       how long to show PENDING_LABEL ("In review" / "Under review"); minutes up to 24h,
//                       up to 72h when backlogMultiplier > 1. reviewCompleteAt when opts.now was given.
//   falsePositive       the reviewer made a mistake (~1-3%); keep it hidden from the learner
//   appealOverturnProbability  chance that requestReview overturns it (0.9 for false positives,
//                       ~2-20% for genuine findings, 0 for Google editorial which must be edited)
//   appealable, delayedByBacklog, reviewId
//
// RECOMMENDED PLATFORM FLOW
//   1. On publish/edit: outcome = reviewAd({...}, ctx.rng, { now: ctx.now, backlogMultiplier:
//      reviewDelayMultiplier(draft, platform), mode }); store it on the ad; show "In review" until
//      reviewCompleteAt (platform tick), then apply outcome.statusLabel and ctx.notify(outcome.title/message).
//   2. When the review completes: recordReviewOutcome(draft, {accountId, outcome, ref}, ctx) to update the
//      account's policy ledger (Meta account restrictions, Google warnings/strikes/suspension).
//   3. Before delivering: policyDeliveryBlocked(state, accountId) -> skip delivery when non-null.
//   4. "Request review" / "Appeal": submitAppeal(draft, {accountId, outcome, ref, backlogMultiplier}, ctx);
//      in your platform tick, takeResolvedAppeals(draft, platform) -> apply appeal.resolution.decision /
//      statusLabel to the ad (the chaos tick already sent the notification).
//   Account level: commands `policy.account.requestReview`, `policy.account.acknowledgeStrike`;
//   query `policy.account`. Pure helper requestReview(outcome, rng, opts) if you want to resolve inline.
//
// Details, examples and the list of detectors: docs/policy-and-chaos.md.

export type * from "./types.ts";
export type * from "./enforcement-types.ts";
export { reviewAd, statusLabelFor, PENDING_LABEL, BASE_FALSE_POSITIVE_RATE, REVIEW_MISTAKE_HINT } from "./review.ts";
export { requestReview, type RequestReviewOptions } from "./appeals.ts";
export {
  accountPolicyHistory,
  accountPolicyRecord,
  acknowledgeStrike,
  ensureLedger,
  listAppeals,
  policyDeliveryBlocked,
  policyTick,
  recordReviewOutcome,
  requestAccountReview,
  submitAppeal,
  takeResolvedAppeals,
} from "./enforcement.ts";
export { POLICIES, listPolicies, policyDef, FALSE_POSITIVE_OVERTURN, type PolicyDef } from "./catalog.ts";
export { collectFields } from "./text.ts";

// OWNER: policy-chaos team. Types for the ad review library. See policy/index.ts for the contract.
import type { Platform } from "../core/types.ts";
import type { ISODateTime } from "../core/time.ts";
import type { PolicyProfile, SpecialAdCategory } from "../market/types.ts";

export type { SpecialAdCategory };

/** Final decision of a review.
 * Meta labels: approved = "Active", approved_limited = "Active" with restrictions, rejected = "Rejected".
 * Google labels: approved = "Eligible"/"Approved", approved_limited = "Eligible (limited)"/"Approved (limited)",
 * rejected = "Disapproved". */
export type ReviewDecision = "approved" | "approved_limited" | "rejected";

/** How serious a single finding is. `disapproved` rejects the ad, `limited` restricts where it can serve,
 * `warning` is advisory only (never changes the decision). */
export type FindingSeverity = "disapproved" | "limited" | "warning";

/** Optional descriptors for an image/video that stand in for what a real classifier would "see". */
export type CreativeTag =
  | "before_after" // side-by-side transformation
  | "text_heavy" // lots of text overlaid on the image
  | "nudity"
  | "suggestive" // sexually suggestive but not explicit
  | "violent"
  | "shocking" // gore, scary, disgusting imagery
  | "pinching_fat" // close-up of pinched body fat
  | "body_zoom" // zoom on a body part to shame it
  | "fake_ui" // fake play/close buttons, fake notifications, fake system dialogs
  | "flashing" // strobing/flashing video or GIF
  | "low_quality" // blurry, sideways, cropped wrong, unreadable
  | "alcohol" // alcohol is shown
  | "tobacco" // cigarettes, vapes
  | "weapon" // firearms, ammunition, knives shown as product
  | "drugs" // recreational drugs or paraphernalia
  | "celebrity" // a public figure appears (celeb-bait risk)
  | "minor" // a child appears
  | "money" // stacks of cash, checks
  | "medical" // syringes, pills, medical procedures
  | "logo_third_party"; // another company's logo

export interface CreativeInput {
  id: string;
  type: "image" | "video" | "carousel_card" | "html5";
  tags?: CreativeTag[];
  /** Text burned into the image/video, if known. Reviewed like ad text. */
  overlayText?: string;
  /** Video transcript / voiceover, if known. */
  transcript?: string;
}

/** One reviewable text field, after normalization. `field` is a path the UI can map to an input,
 * e.g. "primaryText[0]", "headlines[3]", "sitelinks[1].description1", "path1". */
export interface TextField {
  field: string;
  value: string;
  /** Asset id when the text is a separately reviewed asset (Google assets, Meta flexible text options). */
  assetId?: string;
  /** Kind used by editorial rules: headline rules differ from description rules. */
  kind?: TextFieldKind;
}

export type TextFieldKind =
  | "primary_text"
  | "headline"
  | "long_headline"
  | "description"
  | "path"
  | "sitelink_text"
  | "callout"
  | "structured_snippet"
  | "business_name"
  | "cta"
  | "overlay"
  | "transcript"
  | "other";

export type LandingPageStatus =
  | "ok"
  | "not_found" // HTTP 404
  | "server_error" // HTTP 5xx
  | "timeout"
  | "dns_error"
  | "redirect_offdomain" // final URL redirects to a different domain
  | "under_construction" // "Coming soon" page / parked domain
  | "geo_blocked" // not accessible in the targeted location
  | "login_wall" // the advertised content requires sign-in
  | "malware"
  | "cloaking" // shows reviewers different content than users
  | "popups_block_exit"; // can't navigate away / back button hijacked

export interface LandingPageInput {
  finalUrl: string;
  /** Google display URL / Meta display link. Domain must match the final URL's domain on Google. */
  displayUrl?: string;
  /** Crawl result. Defaults to "ok". */
  status?: LandingPageStatus;
  httpStatus?: number;
  /** Short summary of the page's text, used for mismatch / disclosure checks (e.g. "APR"). */
  content?: string;
  /** True when the page is about something different from the ad (wrong product, generic homepage is fine). */
  mismatch?: boolean;
  hasPrivacyPolicy?: boolean;
  /** Seconds to load on mobile (informational). */
  loadTimeSec?: number;
}

export interface TargetingSummary {
  ageMin?: number;
  ageMax?: number;
  /** ISO 3166-1 alpha-2 country codes, e.g. ["US","CA"]. Empty/undefined = treated as ["US"]. */
  locations?: string[];
  genders?: Array<"male" | "female" | "all">;
  /** Free-form detailed targeting / audience names (checked for sensitive interests). */
  interests?: string[];
}

/** Certifications / verifications the advertiser holds. All default to false. */
export interface AdvertiserVerification {
  /** Google advertiser verification (identity). */
  identity?: boolean;
  /** Google Financial Services Verification for the targeted locations. */
  financialServices?: boolean;
  /** Google election ads verification / Meta "ads about social issues, elections or politics" authorization. */
  political?: boolean;
  /** Google healthcare certification (online pharmacy, prescription drugs, addiction services). */
  healthcare?: boolean;
  /** Google gambling certification / Meta written permission for online gambling. */
  gambling?: boolean;
  /** Google crypto certification / Meta cryptocurrency eligibility. */
  crypto?: boolean;
  /** Meta written permission for dating ads. */
  dating?: boolean;
  /** Trademarks the advertiser is authorized to use (owner or authorized reseller), lowercase. */
  trademarks?: string[];
}

/** Prior policy history for the ad account (see enforcement.ts `accountPolicyHistory`). */
export interface AccountHistory {
  /** Active (not overturned) violations in the last 90 days. */
  priorViolations: number;
  /** Of those, severe/egregious ones (scams, circumvention, adult content). */
  severeViolations?: number;
  /** Account age in days (new accounts get more scrutiny). */
  accountAgeDays?: number;
}

/** Brand info the reviewer considers. A full market `Brand` is assignable to this. */
export interface BrandPolicyInput {
  name?: string;
  vertical?: string;
  website?: string;
  description?: string;
  policy?: Partial<PolicyProfile>;
  /** Competitor names: using them in ad text is a trademark issue on Google. */
  competitors?: Array<{ name: string }>;
}

/** Input to reviewAd(). Use the named text fields OR `fields` (or both); everything is optional except platform. */
export interface AdReviewInput {
  platform: Platform;
  /** Reviewable entity, e.g. "ad", "asset", "asset_group", "sitelink", "creative". Informational. */
  entity?: string;
  /** Ad format, e.g. "single_image", "video", "carousel", "responsive_search_ad", "performance_max",
   * "demand_gen", "responsive_display_ad", "call_ad", "sitelink", "callout". */
  adFormat?: string;
  /** Meta: primary text options (flexible / multiple text options). */
  primaryTexts?: string[];
  headlines?: string[];
  longHeadlines?: string[];
  descriptions?: string[];
  /** Google RSA display path fields (path1, path2). */
  displayPaths?: string[];
  sitelinks?: Array<{ text: string; description1?: string; description2?: string; assetId?: string }>;
  callouts?: string[];
  structuredSnippets?: string[];
  /** Google business name asset / Meta Page name. */
  businessName?: string;
  /** Meta call to action enum, e.g. "LEARN_MORE", "SHOP_NOW", "APPLY_NOW". */
  cta?: string;
  /** Extra reviewable text, already labeled. */
  fields?: TextField[];
  landingPage?: LandingPageInput;
  brand?: BrandPolicyInput;
  /** Meta special_ad_categories on the campaign (e.g. ["FINANCIAL_PRODUCTS_SERVICES"]). "CREDIT" is accepted as legacy alias. */
  specialAdCategories?: Array<SpecialAdCategory | "CREDIT">;
  targeting?: TargetingSummary;
  creatives?: CreativeInput[];
  verification?: AdvertiserVerification;
  accountHistory?: AccountHistory;
  /** Stable id for this review subject (ad id); mixed into hashing for per-ad determinism. */
  subjectId?: string;
}

export interface FindingTrigger {
  field: string;
  assetId?: string;
  /** The text (or tag) that triggered the finding. */
  excerpt?: string;
}

export interface PolicyFinding {
  /** Stable id, e.g. "meta.personal_attributes", "google.editorial.capitalization". */
  policyId: string;
  platform: Platform;
  /** Real policy name as shown by the platform, e.g. "Privacy Violations and Personal Attributes", "Capitalization". */
  policyName: string;
  /** Parent section, e.g. "Objectionable content", "Editorial". */
  section: string;
  /** Google Ads API-style policy topic (e.g. "CAPITALIZATION") or Meta-style rejection reason key. */
  topic: string;
  severity: FindingSeverity;
  /** Help-center style explanation shown to the advertiser. */
  explanation: string;
  /** What to change to fix it. */
  fix: string;
  /** Link to the real policy page. */
  helpUrl: string;
  triggers: FindingTrigger[];
  /** Whether "Request review" / appeal is available (Google editorial issues must be edited instead). */
  appealable: boolean;
  /** For limited findings: where/what is restricted (countries, "some placements", "personalized ads"). */
  limitedIn?: string[];
  /** True when this finding is a review-system mistake (false positive). Hidden from learners until appeal. */
  falsePositive?: boolean;
  /** Learner-facing coaching hint for review mistakes ("Request a review"). Platforms show it only when
   * settings.coaching is on; it never says "false positive" outright, like a helpful colleague wouldn't. */
  coachingHint?: string;
  /** Used by enforcement: counts as a strike-eligible / egregious violation. */
  enforcement: "none" | "standard" | "strike" | "egregious";
}

export interface AssetReviewResult {
  field: string;
  assetId?: string;
  decision: ReviewDecision;
  policyIds: string[];
}

export interface ReviewOutcome {
  /** Unique-ish id derived from rng (platform teams may override). */
  reviewId: string;
  platform: Platform;
  decision: ReviewDecision;
  /** Platform UI label for the decision ("Active", "Rejected", "Eligible (limited)", "Disapproved", ...). */
  statusLabel: string;
  /** One-line headline as the platform would show it, e.g. "Ad rejected" / "Disapproved: Capitalization". */
  title: string;
  /** Notification body / review summary. */
  message: string;
  findings: PolicyFinding[];
  /** Per field/asset verdicts (use for Google assets, PMax asset groups, Meta flexible text options). */
  assetResults: AssetReviewResult[];
  /** Simulated time the review takes, in minutes. Show "In review" / "Under review" until it elapses. */
  reviewMinutes: number;
  /** ISO time the review completes, when opts.now was given. */
  reviewCompleteAt?: ISODateTime;
  /** The review system made a mistake (a clean ad was rejected, or a limited ad flagged). */
  falsePositive: boolean;
  /** Probability that "Request review" / appeal overturns this outcome (0-1). */
  appealOverturnProbability: number;
  /** Whether at least one finding is appealable. */
  appealable: boolean;
  /** Ad review ran while a review_backlog incident was active. */
  delayedByBacklog: boolean;
}

export interface ReviewOptions {
  /** Sim time when the review starts (sets reviewCompleteAt). */
  now?: ISODateTime;
  /** Review delay multiplier (>1 during review_backlog incidents). See chaos `reviewDelayMultiplier()`. */
  backlogMultiplier?: number;
  /** "edit" re-reviews are a bit faster. */
  mode?: "create" | "edit";
  /** Disable simulated false positives (previews, tests). */
  noFalsePositives?: boolean;
  /** Override the false-positive base rate (default ~1.5%). */
  falsePositiveRate?: number;
}

export interface ReviewResolution {
  /** True when the decision was changed in the advertiser's favour. */
  overturned: boolean;
  /** Decision after the appeal. */
  decision: ReviewDecision;
  statusLabel: string;
  /** Hours until the appeal decision arrives. */
  resolvesInHours: number;
  resolveAt?: ISODateTime;
  /** Message the platform shows when the appeal is decided. */
  message: string;
  /** Meta only allows one review request per rejected ad version; Google allows re-appeal after edits. */
  canRequestAgain: boolean;
  /** Findings that remain after the appeal. */
  remainingFindings: PolicyFinding[];
}

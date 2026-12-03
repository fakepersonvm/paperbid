// OWNER: google-spec. Google Ads policy topics (subset), editorial rules, review behaviour and appeal options.
// The shared review library lives in src/policy (policy-chaos team); Google handlers map its outcome onto these topics.
// Sources: SOURCES.policyList, SOURCES.adReview, SOURCES.reviewStatus. Verified 2026-11.

import { VERIFIED, type Cited } from "./sources.ts";

export interface PolicyTopicSpec {
  id: string;
  /** Policy name as shown in "Policy details" ("Destination not working", "Trademarks in ad text"). */
  label: string;
  /** Policy area in Google Ads policies. */
  area: "Prohibited content" | "Prohibited practices" | "Restricted content and features" | "Editorial and technical";
  /** Effect: disapproved vs limited. */
  effect: "DISAPPROVED" | "APPROVED_LIMITED" | "AREA_OF_INTEREST_ONLY";
  /** Can the learner request an exception or certification? */
  remedy: "EDIT" | "APPEAL" | "CERTIFICATION" | "EXEMPTION_REQUEST";
  helpUrl: string;
}

const H = "https://support.google.com/adspolicy/answer/";

export const POLICY_TOPICS: Record<string, PolicyTopicSpec> = {
  DESTINATION_NOT_WORKING: { id: "DESTINATION_NOT_WORKING", label: "Destination not working", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6368661" },
  DESTINATION_MISMATCH: { id: "DESTINATION_MISMATCH", label: "Destination mismatch", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6368661" },
  DESTINATION_NOT_CRAWLABLE: { id: "DESTINATION_NOT_CRAWLABLE", label: "Destination not crawlable", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6368661" },
  CAPITALIZATION: { id: "CAPITALIZATION", label: "Capitalization", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  PUNCTUATION: { id: "PUNCTUATION", label: "Punctuation and symbols", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  REPETITION: { id: "REPETITION", label: "Repetition", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  SPACING: { id: "SPACING", label: "Spacing", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  UNCLEAR_RELEVANCE: { id: "UNCLEAR_RELEVANCE", label: "Unclear relevance", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  PHONE_NUMBER_IN_TEXT: { id: "PHONE_NUMBER_IN_TEXT", label: "Phone number in ad text", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6021546" },
  UNVERIFIED_PHONE_NUMBER: { id: "UNVERIFIED_PHONE_NUMBER", label: "Unverified phone number", area: "Editorial and technical", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6368661" },
  TRADEMARKS_IN_AD_TEXT: { id: "TRADEMARKS_IN_AD_TEXT", label: "Trademarks in ad text", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "APPEAL", helpUrl: H + "6118" },
  HEALTHCARE_AND_MEDICINES: { id: "HEALTHCARE_AND_MEDICINES", label: "Healthcare and medicines", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "CERTIFICATION", helpUrl: H + "176031" },
  UNAPPROVED_SUBSTANCES: { id: "UNAPPROVED_SUBSTANCES", label: "Unapproved substances", area: "Restricted content and features", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "176031" },
  FINANCIAL_SERVICES: { id: "FINANCIAL_SERVICES", label: "Financial services", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "CERTIFICATION", helpUrl: H + "2464998" },
  GAMBLING_AND_GAMES: { id: "GAMBLING_AND_GAMES", label: "Gambling and games", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "CERTIFICATION", helpUrl: H + "6018017" },
  ALCOHOL: { id: "ALCOHOL", label: "Alcohol", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "APPEAL", helpUrl: H + "6012382" },
  SEXUAL_CONTENT: { id: "SEXUAL_CONTENT", label: "Sexual content", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "APPEAL", helpUrl: H + "6023699" },
  POLITICAL_CONTENT: { id: "POLITICAL_CONTENT", label: "Political content", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "CERTIFICATION", helpUrl: H + "6014595" },
  PERSONALIZED_ADS_SENSITIVE: { id: "PERSONALIZED_ADS_SENSITIVE", label: "Personalized advertising", area: "Restricted content and features", effect: "APPROVED_LIMITED", remedy: "APPEAL", helpUrl: H + "143465" },
  COUNTERFEIT_GOODS: { id: "COUNTERFEIT_GOODS", label: "Counterfeit goods", area: "Prohibited content", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "176017" },
  DANGEROUS_PRODUCTS: { id: "DANGEROUS_PRODUCTS", label: "Dangerous products or services", area: "Prohibited content", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "6014299" },
  DISHONEST_BEHAVIOR: { id: "DISHONEST_BEHAVIOR", label: "Enabling dishonest behavior", area: "Prohibited content", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "6016086" },
  MISREPRESENTATION: { id: "MISREPRESENTATION", label: "Misrepresentation", area: "Prohibited practices", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "6020955" },
  UNRELIABLE_CLAIMS: { id: "UNRELIABLE_CLAIMS", label: "Unreliable claims", area: "Prohibited practices", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6020955" },
  CLICKBAIT: { id: "CLICKBAIT", label: "Clickbait ads", area: "Prohibited practices", effect: "DISAPPROVED", remedy: "EDIT", helpUrl: H + "6020955" },
  CIRCUMVENTING_SYSTEMS: { id: "CIRCUMVENTING_SYSTEMS", label: "Circumventing systems", area: "Prohibited practices", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "6020954" },
  MALICIOUS_SOFTWARE: { id: "MALICIOUS_SOFTWARE", label: "Malicious software", area: "Prohibited practices", effect: "DISAPPROVED", remedy: "APPEAL", helpUrl: H + "6020954" },
};

/** Deterministic editorial checks commands can run before submitting (immediate POLICY_FINDING_ERROR in the UI). */
export const EDITORIAL_RULES = {
  /** Words entirely in caps beyond common acronyms (length ≥ 4, not in allowlist) -> CAPITALIZATION. */
  allCapsMinLength: 4,
  acronymAllowlist: ["FAQ", "USA", "HVAC", "NASA", "SALE", "FREE"],
  /** Repeated punctuation ("!!", "??", "...!") -> PUNCTUATION. */
  repeatedPunctuation: /([!?.])\1+|[!?]{2,}/,
  /** Exclamation marks not allowed in headlines; max one per description. */
  noExclamationInHeadlines: true,
  maxExclamationsPerDescription: 1,
  /** Phone numbers in ad text -> PHONE_NUMBER_IN_TEXT (use call assets instead). */
  phoneNumber: /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/,
  /** Gimmicky symbols. */
  disallowedSymbols: ["★", "☆", "♥", "✔", "→", "©", "®", "™", "@"],
  /** Double spaces -> SPACING. */
  doubleSpace: /\s{2,}/,
  cite: { source: "policyList", verified: VERIFIED, note: "Regexes are sim approximations of Google's editorial standards" } satisfies Cited,
} as const;

/** Policy manager appeal options. */
export const APPEAL_OPTIONS = [
  { id: "DISPUTE_DECISION", label: "Dispute decision", description: "You think the ad was incorrectly disapproved" },
  { id: "MADE_CHANGES", label: "Made changes to comply with policy", description: "You've edited the ad or website to comply" },
] as const;

export const POLICY_MANAGER = {
  tabs: [{ id: "issues", label: "Issues" }, { id: "appeal-history", label: "Appeal history" }, { id: "advertiser-verification", label: "Advertiser verification" }, { id: "certifications", label: "Certifications" }],
  /** Sim probability that an appeal of a genuine (correct) disapproval is overturned. Commands team pre-decides outcome. */
  overturnProbabilityWhenCorrect: 0.05,
  /** Sim probability that an appeal of a false positive (sim injected) is overturned. */
  overturnProbabilityWhenFalsePositive: 0.85,
  cite: { source: "reviewStatus", verified: VERIFIED } satisfies Cited,
} as const;

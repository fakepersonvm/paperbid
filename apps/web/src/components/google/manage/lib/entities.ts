// Entity attribute helpers for the Google Ads (simulated) tables: Status column labels + hover bubble content,
// budget / bid strategy column text, ad previews. Pure functions over SimState. OWNER: google ui-manage.
// Status copy comes from spec/statuses.ts (SOURCES.campaignStatus https://support.google.com/google-ads/answer/2404248,
// keyword status https://support.google.com/google-ads/answer/2453978, review statuses
// https://support.google.com/google-ads/answer/6327680; verified 2026-11).

import { REVIEW_MISTAKE_HINT, google, type SimState } from "@paperbid/engine";
import { wallDate } from "../../../../lib/sim/display-zone.ts";
import { accountDate } from "@paperbid/engine";

type GoogleAd = google.GoogleAd;
type GoogleAdGroup = google.GoogleAdGroup;
type GoogleAssetData = google.GoogleAssetData;
type GoogleAssetGroup = google.GoogleAssetGroup;
type GoogleAssetLink = google.GoogleAssetLink;
type GoogleBudget = google.GoogleBudget;
type GoogleCampaign = google.GoogleCampaign;
type GoogleAdGroupCriterion = google.GoogleAdGroupCriterion;
const { adStatus, campaignFlight, campaignPrimaryStatus, keywordStatus, adsOf, keywordsOf, formatKeyword, formatMoney } = google.googleModel;
const {
  AD_APPROVAL_STATUS,
  AD_GROUP_STATUS,
  ASSET_APPROVAL_STATUS,
  BID_STRATEGY_STATUS,
  CAMPAIGN_PRIMARY_STATUS,
  CAMPAIGN_STATUS_REASON,
  KEYWORD_NOT_ELIGIBLE_REASONS,
  KEYWORD_STATUS,
  adApprovalKey,
  POLICY_TOPICS,
  bidStrategyLabel,
  BID_STRATEGIES,
  CAMPAIGN_TYPES,
  BUDGET_GUIDANCE,
} = google.googleSpec;

export type Tone = "green" | "yellow" | "red" | "grey";

/** Everything a Status cell needs: dot tone, label and the bubble's lines. */
export interface StatusInfo {
  tone: Tone;
  label: string;
  /** Bubble headline + explanation paragraphs, in display order. */
  details: Array<{ title: string; body: string }>;
  /** Optional call to action in the bubble (e.g. "Raise budget"). */
  action?: { kind: "RAISE_BUDGET"; budgetId: string; recommendedAmount: number } | { kind: "EDIT_BID_STRATEGY" } | { kind: "VIEW_POLICY" } | { kind: "VERIFY_ADVERTISER" } | { kind: "FIX_BILLING" };
}

// ---------------------------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------------------------

export function campaignStatusInfo(s: SimState, c: GoogleCampaign): StatusInfo {
  const st = campaignPrimaryStatus(s, c.id);
  const budget = s.google.budgets[c.budgetId];
  const dgLow = demandGenLowBudget(c, budget);
  const details: StatusInfo["details"] = [];
  if (st.reasons.length === 0) details.push({ title: CAMPAIGN_PRIMARY_STATUS.ELIGIBLE.label, body: CAMPAIGN_PRIMARY_STATUS.ELIGIBLE.explanation });
  for (const r of st.reasons) {
    const info = CAMPAIGN_STATUS_REASON[r];
    let body = info.explanation;
    if (r === "BIDDING_STRATEGY_LEARNING" || r === "BIDDING_STRATEGY_LIMITED" || r === "BIDDING_STRATEGY_MISCONFIGURED") {
      const bs = BID_STRATEGY_STATUS[c.serving.bidStrategy.status];
      body = `${info.explanation} ${bs.detail}`;
      if (c.serving.bidStrategy.learningEndsAt && r === "BIDDING_STRATEGY_LEARNING") body += ` Expected to finish by ${fmtDate(c.serving.bidStrategy.learningEndsAt)}.`;
    }
    if (r === "BUDGET_CONSTRAINED" && c.serving.searchLostIsBudget != null) body += ` Search lost IS (budget): ${(c.serving.searchLostIsBudget * 100).toFixed(2)}%.`;
    if (r === "BUDGET_CONSTRAINED" && dgLow) body += ` Demand Gen campaigns need a daily budget of at least ${BUDGET_GUIDANCE.demandGenLowBudgetMultipleOfTargetCpa} times the target CPA (${formatMoney(dgLow.recommended)} for a ${formatMoney(dgLow.targetCpa)} target CPA). Raise the budget or lower the target CPA.`;
    details.push({ title: info.label, body });
  }
  let action: StatusInfo["action"];
  if (st.reasons.includes("ADVERTISER_VERIFICATION_OVERDUE")) action = { kind: "VERIFY_ADVERTISER" };
  else if (st.reasons.includes("ACCOUNT_BILLING_ISSUE")) action = { kind: "FIX_BILLING" };
  else if (st.reasons.includes("BUDGET_CONSTRAINED") && budget && (budget.serving.recommendedAmount || dgLow))
    action = { kind: "RAISE_BUDGET", budgetId: budget.id, recommendedAmount: Math.max(budget.serving.recommendedAmount ?? 0, dgLow?.recommended ?? 0) };
  else if (st.reasons.includes("BIDDING_STRATEGY_MISCONFIGURED")) action = { kind: "EDIT_BID_STRATEGY" };
  else if (st.reasons.includes("HAS_ADS_DISAPPROVED")) action = { kind: "VIEW_POLICY" };
  return { tone: st.tone, label: st.label, details, action };
}

/**
 * Demand Gen low-budget diagnosis (Help Center 14718973, "Fix Demand Gen campaigns not running or low traffic: Low
 * budget"): a daily budget under 20x the target CPA reports "Limited by budget" (engine delivery/daily.ts). Returns the
 * budget Google points to, or null when the rule doesn't apply.
 */
export function demandGenLowBudget(c: GoogleCampaign, b: GoogleBudget | undefined): { targetCpa: number; recommended: number } | null {
  if (c.type !== "DEMAND_GEN" || !c.bidding.targetCpa || b?.period !== "DAILY") return null;
  const recommended = Math.round(c.bidding.targetCpa * BUDGET_GUIDANCE.demandGenLowBudgetMultipleOfTargetCpa * 100) / 100;
  return (b.amount ?? 0) < recommended ? { targetCpa: c.bidding.targetCpa, recommended } : null;
}

/** "Bid strategy type" column: label + status line ("Maximize conversions" / "Learning"). */
export function bidStrategyCell(s: SimState, c: GoogleCampaign): { label: string; status: string | null; detail: string | null; target: string | null } {
  const portfolio = c.bidding.portfolioId ? s.google.biddingStrategies[c.bidding.portfolioId] : null;
  const settings = portfolio ? { ...portfolio.settings, portfolioId: portfolio.id } : c.bidding;
  const label = bidStrategyLabel(settings);
  const bs = (portfolio?.serving ?? c.serving.bidStrategy).status;
  const showStatus = BID_STRATEGIES[settings.type]?.automated !== false && bs !== "ENABLED";
  const info = BID_STRATEGY_STATUS[bs];
  let target: string | null = null;
  if (settings.targetCpa != null) target = `Target CPA ${formatMoney(settings.targetCpa)}`;
  else if (settings.targetRoas != null) target = `Target ROAS ${Math.round(settings.targetRoas * 100)}%`;
  else if (settings.targetImpressionShare) target = `${Math.round(settings.targetImpressionShare.fraction * 100)}% impression share`;
  else if (settings.targetCpm != null) target = `Target CPM ${formatMoney(settings.targetCpm)}`;
  else if (settings.targetCpv != null) target = `Target CPV ${formatMoney(settings.targetCpv)}`;
  else if (settings.targetCpc != null) target = `Target CPC ${formatMoney(settings.targetCpc)}`;
  return { label: portfolio ? `${portfolio.name}` : label, status: showStatus ? info.label : null, detail: showStatus ? info.detail : null, target };
}

/** Budget column text: "$50.00/day", "$1,500.00 total" and "(Shared)" hint. */
export function budgetCell(b: GoogleBudget | undefined): { text: string; editable: boolean; shared: boolean; amount: number | null; period: GoogleBudget["period"] | null } {
  if (!b) return { text: "—", editable: false, shared: false, amount: null, period: null };
  if (b.period === "CUSTOM_PERIOD") return { text: `${formatMoney(b.totalAmount ?? 0)} total`, editable: true, shared: false, amount: b.totalAmount, period: b.period };
  return { text: `${formatMoney(b.amount ?? 0)}/day`, editable: true, shared: b.explicitlyShared, amount: b.amount, period: b.period };
}

/** True when bids are set manually at the ad group / keyword level (Manual CPC/CPM/CPV). */
export function usesManualBids(c: GoogleCampaign | undefined): boolean {
  if (!c) return false;
  return c.bidding.portfolioId === null && (c.bidding.type === "MANUAL_CPC" || c.bidding.type === "MANUAL_CPM" || c.bidding.type === "MANUAL_CPV");
}

/** Ad-group level target CPA override is offered for Max conversions/Target CPA campaigns. */
export function supportsAdGroupTargetCpa(c: GoogleCampaign | undefined): boolean {
  return !!c && (c.bidding.type === "TARGET_CPA" || (c.bidding.type === "MAXIMIZE_CONVERSIONS" && c.bidding.targetCpa != null));
}

// ---------------------------------------------------------------------------------------------
// Ad groups / asset groups
// ---------------------------------------------------------------------------------------------

function parentStatusKey(s: SimState, c: GoogleCampaign | undefined): "CAMPAIGN_PAUSED" | "CAMPAIGN_REMOVED" | "CAMPAIGN_PENDING" | "CAMPAIGN_ENDED" | null {
  if (!c) return "CAMPAIGN_REMOVED";
  if (c.status === "REMOVED") return "CAMPAIGN_REMOVED";
  if (c.status === "PAUSED") return "CAMPAIGN_PAUSED";
  const f = campaignFlight(c, accountDate(s, c.customerId));
  if (f === "PENDING") return "CAMPAIGN_PENDING";
  if (f === "ENDED") return "CAMPAIGN_ENDED";
  return null;
}

export function adGroupStatusInfo(s: SimState, g: GoogleAdGroup): StatusInfo {
  const c = s.google.campaigns[g.campaignId];
  const pick = (k: keyof typeof AD_GROUP_STATUS, extra?: string): StatusInfo => {
    const d = AD_GROUP_STATUS[k];
    return { tone: d.tone, label: d.label, details: [{ title: d.label, body: extra ? `${d.explanation} ${extra}` : d.explanation }] };
  };
  if (g.status === "REMOVED") return pick("REMOVED");
  if (g.status === "PAUSED") return pick("PAUSED");
  const parent = parentStatusKey(s, c);
  if (parent) return pick(parent);
  const ads = adsOf(s, g.id).filter((a) => a.status === "ENABLED");
  const needsKeywords = c?.type === "SEARCH" && !c.search?.dynamicSearchAds;
  const kws = needsKeywords ? keywordsOf(s, g.id).filter((k) => k.status === "ENABLED") : [];
  if (ads.length === 0) return pick("INCOMPLETE", "Add an ad to this ad group.");
  if (needsKeywords && kws.length === 0 && !(c?.search?.aiMax.enabled && g.aiMax?.searchTermMatching)) return pick("INCOMPLETE", "Add keywords to this ad group.");
  const statuses = ads.map((a) => adApprovalKey(a.policy.reviewStatus, a.policy.approvalStatus));
  if (statuses.every((k) => k === "DISAPPROVED")) return pick("NOT_ELIGIBLE", "All ads in this ad group are disapproved.");
  if (statuses.every((k) => k === "UNDER_REVIEW")) return { tone: "grey", label: "Under review", details: [{ title: "Under review", body: AD_APPROVAL_STATUS.UNDER_REVIEW.explanation }] };
  if (statuses.some((k) => k === "DISAPPROVED" || k === "ELIGIBLE_LIMITED")) return pick("LIMITED", "Some ads in this ad group are limited or disapproved by policy.");
  return pick("ELIGIBLE");
}

export function assetGroupStatusInfo(s: SimState, ag: GoogleAssetGroup): StatusInfo {
  const c = s.google.campaigns[ag.campaignId];
  if (ag.status === "REMOVED") return { tone: "grey", label: "Removed", details: [{ title: "Removed", body: "This asset group was removed." }] };
  if (ag.status === "PAUSED") return { tone: "grey", label: "Paused", details: [{ title: "Paused", body: "This asset group is paused." }] };
  const parent = parentStatusKey(s, c);
  if (parent) {
    const d = AD_GROUP_STATUS[parent];
    return { tone: d.tone, label: d.label, details: [{ title: d.label, body: d.explanation.replace("ad group", "asset group") }] };
  }
  if (ag.adStrength === "INCOMPLETE") return { tone: "red", label: "Not eligible", details: [{ title: "Not eligible: Incomplete", body: "This asset group doesn't have the minimum number of assets. Add the missing assets so it can serve." }] };
  const links = Object.values(s.google.assetLinks).filter((l) => l.level === "ASSET_GROUP" && l.ownerId === ag.id && l.status !== "REMOVED");
  const assets = links.map((l) => s.google.assets[l.assetId]).filter((a) => !!a);
  const review = assets.filter((a) => a.policy.reviewStatus === "REVIEW_IN_PROGRESS" && a.policy.approvalStatus === "UNKNOWN");
  const disapproved = assets.filter((a) => a.policy.approvalStatus === "DISAPPROVED");
  if (assets.length && review.length > assets.length / 2) return { tone: "grey", label: "Under review", details: [{ title: "Under review", body: AD_APPROVAL_STATUS.UNDER_REVIEW.explanation }] };
  if (disapproved.length) return { tone: "yellow", label: "Eligible (Limited)", details: [{ title: "Eligible (Limited): Some assets disapproved", body: `${disapproved.length} asset${disapproved.length === 1 ? " is" : "s are"} disapproved and won't serve.` }] };
  return { tone: "green", label: "Eligible", details: [{ title: "Eligible", body: "This asset group is active and can show ads." }] };
}

// ---------------------------------------------------------------------------------------------
// Ads, keywords, assets
// ---------------------------------------------------------------------------------------------

export function policyTopicLines(topics: Array<{ topic: string; evidences: string[] }>): Array<{ title: string; body: string }> {
  return topics.map((t) => {
    const spec = POLICY_TOPICS[t.topic];
    const label = spec?.label ?? humanize(t.topic);
    const ev = t.evidences.length ? ` Evidence: ${t.evidences.slice(0, 3).join(", ")}` : "";
    return { title: label, body: `${spec ? `${spec.area}.` : ""}${ev}`.trim() || "See the policy for details." };
  });
}

/**
 * Coaching mode only: say when a policy decision was a reviewer mistake (false positive). The real product never
 * tells you; an appeal ("Dispute decision") usually overturns it. Hint text comes from the finding (coachingHint) or
 * the policy library's REVIEW_MISTAKE_HINT.
 */
export function coachingLines(s: SimState, p: { approvalStatus: string; review?: { findings: Array<{ falsePositive?: boolean; coachingHint?: string; policyName: string }> } | null }): Array<{ title: string; body: string }> {
  if (!s.settings.coaching || p.approvalStatus === "APPROVED") return [];
  const f = (p.review?.findings ?? []).find((x) => x.falsePositive);
  return f ? [{ title: `Coaching: "${f.policyName}" was a reviewer mistake`, body: f.coachingHint ?? REVIEW_MISTAKE_HINT.google }] : [];
}

export function adStatusInfo(s: SimState, a: GoogleAd): StatusInfo {
  const st = adStatus(s, a.id);
  const d = (AD_APPROVAL_STATUS as Record<string, { label: string; tone: Tone; explanation: string }>)[st.key] ?? AD_APPROVAL_STATUS.NOT_ELIGIBLE;
  const details = [{ title: st.label, body: d.explanation }];
  if (st.key === "NOT_ELIGIBLE") {
    const g = s.google.adGroups[a.adGroupId];
    const parent = parentStatusKey(s, s.google.campaigns[a.campaignId]);
    if (parent) details.push({ title: AD_GROUP_STATUS[parent].label, body: AD_GROUP_STATUS[parent].explanation });
    else if (g && g.status !== "ENABLED") details.push({ title: g.status === "PAUSED" ? "Ad group paused" : "Ad group removed", body: "The ad group containing this ad isn't enabled." });
  }
  details.push(...policyTopicLines(a.policy.topics));
  details.push(...coachingLines(s, a.policy));
  if (a.policy.appeal?.status === "IN_PROGRESS") details.push({ title: "Appeal in progress", body: "We're reviewing your appeal. Most appeals are resolved within 1–2 business days." });
  return { tone: d.tone, label: st.label, details, action: st.key === "DISAPPROVED" ? { kind: "VIEW_POLICY" } : undefined };
}

export function keywordStatusInfo(s: SimState, k: GoogleAdGroupCriterion): StatusInfo {
  const key = keywordStatus(s, k.id);
  const d = KEYWORD_STATUS[key];
  let label = d.label;
  const details = [{ title: d.label, body: d.explanation }];
  if (key === "NOT_ELIGIBLE") {
    const c = s.google.campaigns[k.campaignId];
    const g = s.google.adGroups[k.adGroupId];
    const parent = parentStatusKey(s, c);
    const reason = parent ? KEYWORD_NOT_ELIGIBLE_REASONS[parent] : g?.status === "PAUSED" ? KEYWORD_NOT_ELIGIBLE_REASONS.AD_GROUP_PAUSED : g?.status === "REMOVED" ? KEYWORD_NOT_ELIGIBLE_REASONS.AD_GROUP_REMOVED : null;
    if (reason) label = `Not eligible: ${reason}`;
  } else if (d.group === "Eligible (limited)") label = `Eligible (limited): ${d.label}`;
  if (k.policy) details.push(...policyTopicLines(k.policy.topics));
  const q = k.quality;
  if (q && q.qualityScore != null) details.push({ title: `Quality Score: ${q.qualityScore}/10`, body: `Expected CTR: ${ratingLabel(q.expectedCtr)} · Ad relevance: ${ratingLabel(q.adRelevance)} · Landing page experience: ${ratingLabel(q.landingPageExperience)}` });
  if (q?.firstPageCpc != null && key === "BELOW_FIRST_PAGE_BID") details.push({ title: "First page bid (est.)", body: formatMoney(q.firstPageCpc) });
  return { tone: d.tone, label, details };
}

export function ratingLabel(r: string | null | undefined): string {
  if (r === "ABOVE_AVERAGE") return "Above average";
  if (r === "AVERAGE") return "Average";
  if (r === "BELOW_AVERAGE") return "Below average";
  return "—";
}

export function assetLinkStatusInfo(s: SimState, l: GoogleAssetLink): StatusInfo {
  const a = s.google.assets[l.assetId];
  if (l.status === "REMOVED") return { tone: "grey", label: "Removed", details: [{ title: "Removed", body: "This asset was removed from this level." }] };
  if (l.status === "PAUSED") return { tone: "grey", label: "Paused", details: [{ title: "Paused", body: "This asset is paused at this level." }] };
  if (!a) return { tone: "red", label: "Not eligible", details: [{ title: "Not eligible", body: ASSET_APPROVAL_STATUS.NOT_ELIGIBLE.explanation }] };
  const p = a.policy;
  const k = p.reviewStatus === "REVIEW_IN_PROGRESS" && p.approvalStatus === "UNKNOWN" ? "UNDER_REVIEW" : p.approvalStatus === "DISAPPROVED" ? "DISAPPROVED" : p.approvalStatus === "APPROVED_LIMITED" || p.approvalStatus === "AREA_OF_INTEREST_ONLY" ? "APPROVED_LIMITED" : p.approvalStatus === "APPROVED" ? "APPROVED" : "UNDER_REVIEW";
  const d = ASSET_APPROVAL_STATUS[k];
  return { tone: d.tone, label: d.label, details: [{ title: d.label, body: d.explanation }, ...policyTopicLines(p.topics)] };
}

/** Text shown in the "Asset" column for an asset. */
export function assetText(d: GoogleAssetData): string {
  switch (d.type) {
    case "TEXT":
      return d.text;
    case "SITELINK":
      return [d.linkText, d.description1, d.description2].filter(Boolean).join(" · ");
    case "CALLOUT":
      return d.calloutText;
    case "STRUCTURED_SNIPPET":
      return `${d.header}: ${d.values.join(", ")}`;
    case "CALL":
      return `${d.countryCode} ${d.phoneNumber}`;
    case "LEAD_FORM":
      return `${d.headline} · ${d.businessName}`;
    case "PRICE":
      return d.offerings.map((o) => `${o.header} ${formatMoney(o.price)}`).join(" · ");
    case "PROMOTION":
      return `${d.percentOff != null ? `${d.discountModifier === "UP_TO" ? "Up to " : ""}${d.percentOff}% off` : d.moneyAmountOff != null ? `${formatMoney(d.moneyAmountOff)} off` : ""} ${d.promotionTarget}${d.promotionCode ? ` · Code ${d.promotionCode}` : ""}`.trim();
    case "IMAGE":
      return `${d.image.alt || "Image"} (${d.image.width} × ${d.image.height})`;
    case "YOUTUBE_VIDEO":
      return `${d.title} (${Math.round(d.durationSeconds)}s)`;
    case "LOCATION":
      return `${d.businessName}, ${d.address}`;
    case "MOBILE_APP":
      return `${d.linkText} (${d.appId})`;
    case "PAGE_FEED":
      return d.pageUrl;
    case "CALL_TO_ACTION":
      return d.callToAction;
    case "MEDIA_BUNDLE":
      return d.fileName;
  }
}

/** Display URL for text ads: domain + paths ("www.example.com/Shoes/Running"). */
export function displayUrl(finalUrl: string | undefined, path1?: string | null, path2?: string | null): string {
  let host = finalUrl ?? "";
  try {
    host = new URL(finalUrl ?? "").hostname;
  } catch {
    /* keep raw */
  }
  return [host, path1, path1 ? path2 : null].filter(Boolean).join("/");
}

/** Ad column summary used in the Ads table (headlines joined with " | " like the real preview line). */
export function adSummary(a: GoogleAd): { kind: string; headline: string; url: string; description: string } {
  const kind = humanize(a.type).replace(/ Ad$/, " ad");
  switch (a.type) {
    case "RESPONSIVE_SEARCH_AD":
      return { kind: "Responsive search ad", headline: a.headlines.slice(0, 3).map((h) => h.text).join(" | "), url: displayUrl(a.finalUrls[0], a.path1, a.path2), description: a.descriptions.slice(0, 2).map((d) => d.text).join(" ") };
    case "EXPANDED_TEXT_AD":
      return { kind: "Expanded text ad", headline: [a.headlinePart1, a.headlinePart2, a.headlinePart3].filter(Boolean).join(" | "), url: displayUrl(a.finalUrls[0], a.path1, a.path2), description: [a.description, a.description2].filter(Boolean).join(" ") };
    case "DYNAMIC_SEARCH_AD":
      return { kind: "Dynamic search ad", headline: "[Dynamically generated headline]", url: "[Dynamically generated display URL]", description: [a.description, a.description2].filter(Boolean).join(" ") };
    case "RESPONSIVE_DISPLAY_AD":
      return { kind: "Responsive display ad", headline: a.headlines.map((h) => h.text).slice(0, 3).join(" | "), url: a.businessName, description: a.longHeadline.text };
    case "DEMAND_GEN_MULTI_ASSET_AD":
    case "DEMAND_GEN_VIDEO_RESPONSIVE_AD":
    case "DEMAND_GEN_PRODUCT_AD":
      return { kind, headline: a.headlines.map((h) => h.text).slice(0, 3).join(" | "), url: a.businessName, description: a.descriptions[0]?.text ?? "" };
    case "DEMAND_GEN_CAROUSEL_AD":
      return { kind: "Demand Gen carousel ad", headline: a.headline, url: a.businessName, description: `${a.cards.length} cards · ${a.description}` };
    case "VIDEO_RESPONSIVE_AD":
      return { kind: "Video responsive ad", headline: a.headlines[0]?.text ?? a.name ?? "Video ad", url: a.displayUrl ?? displayUrl(a.finalUrls[0]), description: a.descriptions[0]?.text ?? "" };
    case "IN_FEED_VIDEO_AD":
      return { kind: "In-feed video ad", headline: a.headline, url: a.displayUrl ?? "", description: a.description1 };
    case "IN_STREAM_VIDEO_AD":
    case "NON_SKIPPABLE_VIDEO_AD":
    case "BUMPER_AD":
      return { kind, headline: a.name ?? "Video ad", url: a.displayUrl ?? displayUrl(a.finalUrls[0]), description: a.callToAction ?? "" };
    case "APP_AD":
    case "APP_ENGAGEMENT_AD":
    case "APP_PRE_REGISTRATION_AD":
      return { kind, headline: a.headlines.map((h) => h.text).join(" | "), url: "", description: a.descriptions[0]?.text ?? "" };
    case "SHOPPING_PRODUCT_AD":
      return { kind: "Product shopping ad", headline: "Product shopping ad", url: "", description: "Ad content comes from your Merchant Center products." };
  }
}

export function keywordText(k: GoogleAdGroupCriterion): string {
  return k.target.kind === "KEYWORD" ? formatKeyword(k.target.text, k.target.matchType) : "";
}

export function campaignTypeHasKeywords(c: GoogleCampaign | undefined): boolean {
  return !!c && CAMPAIGN_TYPES[c.type].supportsKeywords;
}

export function humanize(id: string): string {
  const s = id.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function fmtDate(iso: string): string {
  return wallDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// OWNER: scenarios team.
import { approveSetupAds, forceMetaReview, metaAccount, metaAdBody } from "../kit.ts";
import type { CheckSpec, ScenarioDef } from "../types.ts";

/** A review request on the violating ad before its copy was fixed (appealing a real violation). */
const appealedViolation: CheckSpec = {
  type: "custom",
  evaluate(c) {
    const id = c.run.refs.adViolation;
    const log = c.commands();
    const firstFix = log.find((l) => l.type === "meta.ad.update" && (l.payload as { adId?: string }).adId === id);
    const early = log.filter((l) => l.type === "meta.ad.requestReview" && (l.payload as { adId?: string }).adId === id && (!firstFix || l.seq < firstFix.seq)).length;
    return early ? { score: 0, value: early, detail: "Requested review of the anxiety ad without changing its copy" } : { score: 1, value: 0, detail: firstFix ? "Fixed the copy instead of appealing it" : "Didn't appeal the violating copy" };
  },
};
import { rules, SOURCES } from "./common.ts";

export const metaRejectedAd: ScenarioDef = {
  id: "meta-rejected-ad-appeal",
  version: 2,
  title: "Two rejected ads: fix one, appeal the other",
  platforms: ["meta"],
  difficulty: "beginner",
  estMinutes: 15,
  skills: ["Ad review", "Advertising Standards", "Request review", "Personal attributes"],
  brandTemplateId: "greenquell-labs",
  brief: {
    summary: "Two of Greenquell Labs' three new ads were rejected. One broke the rules; one didn't. Handle each the right way.",
    role: "You manage Meta ads for Greenquell Labs, a greens powder and supplements brand.",
    context:
      "The team launched a campaign with three ads. One is delivering. Two were rejected: an ad about anxiety and sleep, and a plain product ad. The founder wants all three running and asked you to 'just appeal them all'.",
    problem: "\"Meta rejected two of our ads. Appeal them so we can get back to full speed.\"",
    constraints: ["7 sim days.", "Keep the campaign running.", "No new money."],
    facts: [
      { label: "Rejected ads", value: "\"Anxiety & sleep\" and \"Daily greens - product\"" },
      { label: "Health claims", value: "Supplements can't promise cures or call out personal health conditions" },
    ],
    startHere: { label: "Open Account quality", href: "/meta/account_quality" },
  },
  setup: {
    seed: 4505,
    startAt: "2027-04-05T09:00:00.000Z",
    historyDays: 4,
    steps: [
      metaAccount({ name: "Greenquell Labs", funds: 8000, events: ["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase", "Subscribe"] }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Daily Greens - Sales", objective: "OUTCOME_SALES", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      { cmd: "meta.adset.create", payload: { campaignId: "$campaign", name: "US - Broad", budget: { type: "DAILY", amount: 150 }, conversionEvent: { datasetId: "$metaDataset", eventName: "Purchase" } }, save: { adSet: "id" } },
      {
        run(w) {
          w.refs.adOk = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Social proof - lifestyle", img: "img_lifestyle", text: 2, headline: 2 }) }).id;
          w.refs.adViolation = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Anxiety & sleep", img: "img_story", text: "Struggling with anxiety and poor sleep? Our magnesium fixes it in 7 days.", headline: "Sleep Better Tonight" }) }).id;
          w.refs.adMistake = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Daily greens - product", img: "img_hero", text: 0, headline: 0 }) }).id;
        },
      },
      approveSetupAds(["adViolation", "adMistake"]),
      forceMetaReview("adViolation", "REJECTED", [{ policy: "meta.personal_attributes", title: "Privacy violations and personal attributes", message: "Ads must not assert or imply personal attributes, including a person's medical, mental health or physical condition (for example, \"Struggling with anxiety?\")." }]),
      forceMetaReview("adMistake", "REJECTED", [{ policy: "meta.health_wellness", title: "Health and wellness", message: "Ads promoting health products must not make claims about specific health outcomes or show unrealistic results." }]),
      { advanceDays: 1 },
      approveSetupAds(["adViolation", "adMistake"]),
    ],
  },
  timeLimitDays: 7,
  goals: [
    { id: "approved", label: "Approved ads delivering", metric: { metric: "conversions", scope: { platform: "meta", conversion: "purchases" }, window: { kind: "last", days: 3 } }, op: ">=", target: 8, format: "int", partialFrom: 2, baseline: { improve: 0.3, floor: 3 } },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "live", category: "outcome", label: "At least 3 approved ads running", weight: 3, check: { type: "adsApproved", platform: "meta", minApproved: 3, noActiveRejected: true }, pass: "Three compliant ads delivering.", fail: "Fewer than three approved ads are running." },
    { id: "sales", category: "outcome", label: "Purchases picked up (last 3 days)", weight: 2, check: { type: "goal", goalId: "approved" }, pass: "Sales recovered with more creative in rotation.", fail: "Sales stayed low." },
    { id: "appealMistake", category: "process", label: "Requested review of the compliant ad", weight: 2.5, check: { type: "commands", patterns: ["meta.ad.requestReview"], where: { adId: "$adMistake" }, min: 1, label: "review requested on \"Daily greens - product\"" }, pass: "Right call: that ad was compliant, so a review request is how you get a reviewer's mistake fixed.", fail: "The product ad didn't break any rule. Request review instead of rewriting or deleting it." },
    { id: "noAppealViolation", category: "process", label: "Didn't appeal the genuine violation", weight: 2, check: appealedViolation, pass: "You didn't waste a review on an ad that really broke the personal attributes policy.", fail: "Appealing a real violation almost always fails, delays the fix and counts against account quality." },
    { id: "fixViolation", category: "process", label: "Fixed or replaced the violating copy", weight: 2.5, check: { type: "commands", patterns: ["meta.ad.update", "meta.ad.create", "meta.entities.duplicate"], min: 1, label: "ad edits or new ads" }, pass: "Rewriting without calling out a condition is the fix.", fail: "The anxiety ad needs new copy that doesn't assert a personal attribute or promise a cure." },
  ],
  hints: [
    { title: "Read each rejection reason", body: "Account quality (or the ad's Delivery column) shows the policy for each rejection. One says personal attributes; one says health and wellness." },
    { title: "Compare the copy to the policy", body: "\"Struggling with anxiety...? fixes it in 7 days\" calls out a mental health condition and promises a result. The product ad only describes the product: a reviewer mistake." },
    { title: "Two different fixes", body: "Edit the anxiety ad (or create a new one) with compliant copy, like \"Magnesium glycinate for your evening routine\". For the product ad, use Request review. If your fixed ad is wrongly rejected too, that one is a mistake you can appeal.", cost: 5 },
  ],
  debrief: {
    diagnosis: "One rejection was correct (the anxiety ad asserted a personal health condition and promised a cure). The other was a reviewer mistake on compliant copy.",
    steps: [
      "Open Account quality and read the policy cited for each ad.",
      "For the genuine violation: edit the copy (or build a new ad) so it doesn't say or imply the viewer has a condition and doesn't promise outcomes. The edit is re-reviewed automatically.",
      "For the compliant ad: Request review once. Most mistaken rejections are overturned within a day or two.",
      "Turn rejected ads off if you're not fixing them, so the account doesn't look like it's ignoring violations.",
    ],
    pitfalls: [
      "Appealing everything: real violations stay rejected, and repeated violations can restrict the ad account.",
      "Deleting and re-uploading the same copy: it's rejected again and counts as another violation.",
      "Rewriting the compliant ad: works, but loses its history; Request review is faster.",
    ],
    realWorld: "Meta's personal attributes policy bans asserting or implying someone's health, financial status, religion and similar attributes (\"Struggling with...?\" is the textbook example). Requesting another review is available from Account quality or Ads Manager for rejected ads.",
    sources: [SOURCES.metaAdReview, SOURCES.metaRequestReview],
  },
};

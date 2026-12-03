// OWNER: google-delivery (scenario numbers calibrated against the Google delivery model; see
// scenarios/catalog/google-scenarios.test.ts). AP automation clicks cost about $13-16 (about 2x the B2B benchmark), so
// demos cost several hundred dollars and come a handful per week: the CPA goal reads 13 days ending the day before the deadline (the whole run but the last day), not the last 7.
import { approveSetupAds, googleAccount } from "../kit.ts";
import type { ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

export const REMITROVE_RSA = {
  type: "RESPONSIVE_SEARCH_AD",
  finalUrls: ["https://remitroveap.com/ap-automation"],
  headlines: ["AP Automation That Syncs", "Book a 20-Min Demo", "Cut AP Time by 70%", "Same-Day Vendor Payments", "Free AP Process Audit", "Automate Invoice Approvals", "Accounts Payable Software", "Built for Finance Teams", "Syncs With Your ERP"],
  descriptions: ["Capture, code and approve invoices automatically. See Remitrove in a 20-minute demo.", "Finance teams cut AP processing time 70% on average after switching to Remitrove."],
  path1: "ap",
  path2: "automation",
};

export const googleWastedSpend: ScenarioDef = {
  id: "google-wasted-search-terms",
  version: 3,
  title: "Wasted spend in the search terms report",
  platforms: ["google"],
  difficulty: "intermediate",
  estMinutes: 25,
  skills: ["Search terms report", "Negative keywords", "Match types", "Intent"],
  brandTemplateId: "remitrove",
  brief: {
    summary: "A B2B software Search campaign is paying for job seekers, students and template hunters. Clean it up.",
    role: "You're the new demand-gen manager at Remitrove, an accounts payable automation platform.",
    context:
      "The Search campaign runs on broad match keywords like \"accounts payable\" with Maximize conversions. It spends its whole budget every day, but sales says most demo requests are junk and the cost per demo keeps rising.",
    problem: "\"Google is spending our money on people looking for AP clerk jobs and free Excel templates. Make it stop, without killing the demos we do get.\"",
    constraints: ["14 sim days.", "Keep the campaign running.", "No new money."],
    facts: [
      { label: "Value of a demo request", value: "≈ $900" },
      { label: "Target cost per demo", value: "≤ $700" },
      { label: "Known junk themes", value: "jobs, salary, clerk, resume, certification, course, template, excel, free, definition" },
    ],
    startHere: { label: "Open Search terms", href: "/google/aw/searchterms" },
  },
  setup: {
    seed: 5202,
    startAt: "2027-03-08T09:00:00.000Z",
    historyDays: 21,
    steps: [
      googleAccount({ name: "Remitrove", funds: 45000, conversions: [{ key: "demo", name: "Demo request", category: "SUBMIT_LEAD_FORM", value: 900 }] }),
      {
        cmd: "google.campaign.create",
        payload: {
          customerId: "$google",
          type: "SEARCH",
          objective: "LEADS",
          name: "Search - AP software",
          budget: { amount: 900 },
          bidding: { type: "MAXIMIZE_CONVERSIONS" },
          // An established campaign from before AI Max: the junk comes from broad match keywords alone.
          search: { aiMax: { enabled: false } },
          locations: [{ geoTargetConstantId: 2840 }],
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          adGroups: [
            { name: "Accounts payable", keywordText: "accounts payable\naccounts payable process\nap automation\naccounts payable software", ads: [REMITROVE_RSA] },
            { name: "Invoices", keywordText: "invoice processing\ninvoice software\ninvoice approval", ads: [{ ...REMITROVE_RSA, finalUrls: ["https://remitroveap.com/invoice-processing"], path1: "invoices", path2: undefined }] },
          ],
        },
        save: { campaign: "id" },
      },
      approveSetupAds(),
    ],
  },
  timeLimitDays: 14,
  goals: [
    { id: "waste", label: "Spend on irrelevant terms, last 7 days", metric: { metric: "wasted_spend_share", scope: { platform: "google" }, window: { kind: "last", days: 7 } }, op: "<=", target: 0.1, format: "percent", partialFrom: 0.35, baseline: { improve: 0.3, floor: 0.15 } },
    // Demo requests lag the click by days (B2B lead gen) and arrive a few per week, so the CPA goal uses 13 days ending the
    // day before the deadline: enough conversions that one unlucky week doesn't decide the grade (seed sweep 96+).
    { id: "cpa", label: "Cost / conv., 13 days ending the day before the deadline", metric: { metric: "cpa", scope: { platform: "google" }, window: { kind: "last", days: 13, skipLastDays: 1 } }, op: "<=", target: 700, format: "money", partialFrom: 1400, minConversions: 3 },
  ],
  rules: rules([{ pattern: "meta.*", reason: "This project is Google Ads only." }]),
  rubric: [
    { id: "waste", category: "outcome", label: "Wasted spend under 10% in the final week", weight: 3, check: { type: "goal", goalId: "waste" }, pass: "The budget now goes to people looking for AP software.", fail: "A big share of spend still goes to job seekers, students and freebie hunters." },
    { id: "cpa", category: "outcome", label: "Cost per demo ≤ $700 (13 days ending the day before the deadline)", weight: 3, check: { type: "goal", goalId: "cpa" }, pass: "Demos at a cost the business can afford.", fail: "Cost per demo is still too high." },
    { id: "negatives", category: "process", label: "Added negatives for the junk themes", weight: 2.5, check: { type: "negatives", words: ["what is", "job", "salary", "clerk", "resume", "certification", "course", "template", "excel", "free", "definition", "interview", "class", "training"], min: 5 }, pass: "Negatives at the campaign or list level block whole themes.", fail: "Add negatives for each junk theme (jobs, salary, clerk, resume, course, template, excel, free, definition)." },
    { id: "kept", category: "process", label: "Kept the campaign running", weight: 1, check: { type: "pausedEverything", platform: "google", maxHours: 12 }, pass: "Good demos kept coming while you cleaned up.", fail: "Pausing the only campaign stops the good demos too." },
    { id: "rules", category: "process", label: "Stayed within the brief", weight: 0.5, check: { type: "forbiddenAttempts", max: 0 }, pass: "Stayed in scope.", fail: "Some actions were outside the brief." },
  ],
  hints: [
    { title: "Read the search terms report", body: "Insights and reports > Search terms, last 30 days, sorted by cost. Look for intent: is this person shopping for software, or looking for a job, a definition or a free template?" },
    { title: "Negatives by theme", body: "Add campaign-level negatives for whole themes: broad negatives like jobs, salary, clerk, resume, certification, course, template, excel, free, definition. Remember negatives don't match close variants: add plurals too." },
    { title: "Tighten match types if needed", body: "\"accounts payable\" alone is mostly informational. Keep it phrase or exact and lean on keywords with software intent like \"ap automation software\".", cost: 4 },
  ],
  debrief: {
    diagnosis: "Broad match on an informational head term (\"accounts payable\") matched job, education and template searches. Smart Bidding can't fully fix intent it never sees converting, so the budget went to people who would never buy software.",
    steps: [
      "Search terms report, last 30 days, by cost.",
      "Add negative keywords by theme at the campaign level (or a shared negative keyword list): jobs, job, salary, clerk, resume, certification, course, training, template, excel, free, definition, what is.",
      "Consider phrase or exact for the head term, and add software-intent keywords.",
      "Review the report weekly; don't pause the campaign while cleaning it.",
    ],
    pitfalls: [
      "Adding exact-match negatives for single terms only: the next variant slips through.",
      "Excluding \"accounts payable\" itself: blocks your best queries too.",
      "Pausing the campaign: stops the good demos.",
    ],
    realWorld: "Google's search terms report shows the actual searches behind your clicks. Negative keywords don't match close variants (plurals, misspellings), so practitioners add variants and use shared negative lists.",
    sources: [SOURCES.googleSearchTerms, SOURCES.googleNegatives],
  },
};

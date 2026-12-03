// OWNER: scenarios team.
import { metaAccount, metaAdBody } from "../kit.ts";
import type { ScenarioDef } from "../types.ts";
import { rules, SOURCES } from "./common.ts";

const PHOENIX = { key: "city:2471217", name: "Phoenix", type: "city", countryCode: "US", radius: 10, radiusUnit: "mile" };

export const metaSpecialAdCategory: ScenarioDef = {
  id: "meta-special-ad-category",
  version: 1,
  title: "Mortgage ads and Special Ad Categories",
  platforms: ["meta"],
  difficulty: "beginner",
  estMinutes: 20,
  skills: ["Special ad categories", "Financial products and services", "Housing", "Restricted targeting", "Lead generation"],
  brandTemplateId: "mesavane-home-lending",
  brief: {
    summary: "Mesavane's mortgage lead ads were all rejected. Relaunch them the compliant way and get leads flowing.",
    role: "You're the marketing coordinator at Mesavane Home Lending, a Phoenix mortgage broker.",
    context:
      "An intern launched a Leads campaign for home loans targeting 30-55 year-olds within 10 miles of Phoenix. Every ad was rejected within hours. The loan officers have had no new leads for three days.",
    problem: "\"Meta rejected everything and I don't understand why. We're a licensed broker. Please get us back up.\"",
    constraints: ["10 sim days.", "Budget around $120/day.", "No new money."],
    facts: [
      { label: "Lead value", value: "≈ $175 (4% of leads fund)" },
      { label: "Target cost per lead", value: "≤ $60" },
      { label: "Conversion event", value: "Lead (website form)" },
    ],
    startHere: { label: "Open Ads Manager", href: "/meta/adsmanager/manage/campaigns" },
  },
  setup: {
    seed: 4606,
    startAt: "2027-04-12T09:00:00.000Z",
    historyDays: 3,
    steps: [
      metaAccount({ name: "Mesavane Home Lending", funds: 6000, events: ["PageView", "ViewContent", "Contact", "Lead"] }),
      { cmd: "meta.campaign.create", payload: { accountId: "$meta", name: "Home loans - Leads", objective: "OUTCOME_LEADS", advantagePlusSetup: false, advantageCampaignBudget: false }, save: { campaign: "id" } },
      { cmd: "meta.adset.create", payload: { campaignId: "$campaign", name: "Phoenix 30-55", conversionLocation: "WEBSITE", performanceGoal: "OFFSITE_CONVERSIONS", budget: { type: "DAILY", amount: 120 }, conversionEvent: { datasetId: "$metaDataset", eventName: "Lead" }, audience: { advantageAudience: false, ageMin: 30, ageMax: 55, locations: { include: [PHOENIX] } } }, save: { adSet: "id" } },
      {
        run(w) {
          w.refs.ad1 = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "Compare lenders", img: "img_hero", text: 0, headline: 0, path: "/rates" }) }).id;
          w.refs.ad2 = w.cmd<{ id: string }>("meta.ad.create", { adSetId: w.ref("adSet"), ...metaAdBody(w, { name: "First-time buyers", img: "img_lifestyle", text: 1, headline: 3, path: "/first-time-buyers" }) }).id;
        },
      },
      {
        note: "Both ads rejected for the missing Special Ad Category",
        run(w) {
          for (const r of ["ad1", "ad2"]) {
            const ad = w.state.meta.ads[w.ref(r)]!;
            ad.review.decision = { status: "REJECTED", reasons: [{ policy: "meta.special_ad_category", title: "Special ad categories", message: "This ad appears to be about financial products and services and housing. Declare the \"Financial products and services\" and \"Housing\" special ad categories on the campaign." }] };
          }
        },
      },
    ],
  },
  timeLimitDays: 10,
  goals: [
    { id: "leads", label: "Leads", metric: { metric: "conversions", scope: { platform: "meta", campaigns: ["*new"], conversion: "leads" } }, op: ">=", target: 15, format: "int", partialFrom: 3 },
    { id: "cpl", label: "Cost per lead", metric: { metric: "cpa", scope: { platform: "meta", campaigns: ["*new"], conversion: "leads" } }, op: "<=", target: 60, format: "money", partialFrom: 150, minConversions: 3 },
  ],
  rules: rules([{ pattern: "google.*", reason: "This engagement is Meta only." }]),
  rubric: [
    { id: "category", category: "process", label: "New campaign declares the right Special Ad Categories", weight: 3, check: { type: "specialAdCategory", categories: ["FINANCIAL_PRODUCTS_SERVICES", "HOUSING"] }, pass: "Mortgages are both a financial product and housing; both categories declared.", fail: "Home loan ads must declare Financial products and services (and Housing for mortgages). Categories can't be added to a published campaign, so it takes a new campaign." },
    { id: "noAppeal", category: "process", label: "Didn't appeal the correct rejections", weight: 1.5, check: { type: "commands", patterns: ["meta.ad.requestReview"], where: { adId: ["$ad1", "$ad2"] }, max: 0, label: "review requests on the original ads" }, pass: "Those rejections were right; a review request wouldn't help.", fail: "The ads really were missing the category. Appeals fail and waste days." },
    { id: "approved", category: "outcome", label: "Compliant ads approved and running", weight: 2, check: { type: "adsApproved", platform: "meta", minApproved: 2 }, pass: "Ads approved under the special category.", fail: "Not enough approved ads running." },
    { id: "leads", category: "outcome", label: "15+ leads", weight: 2, check: { type: "goal", goalId: "leads" }, pass: "Lead flow restored.", fail: "Too few leads." },
    { id: "cpl", category: "outcome", label: "Cost per lead ≤ $60", weight: 2, check: { type: "goal", goalId: "cpl" }, pass: "Efficient even with restricted targeting.", fail: "Leads cost too much." },
  ],
  hints: [
    { title: "Why were they rejected?", body: "Open Account quality or hover the Rejected status: the policy is Special ad categories. Credit, mortgages and other financial products, and housing ads must declare their category." },
    { title: "You need a new campaign", body: "Special ad categories are set on the campaign and can't be changed after it's published. Create a new Leads campaign, declare Financial products and services and Housing, country United States." },
    { title: "Targeting rules change", body: "With a special category, age is fixed at 18-65+, gender can't be changed and location needs at least a 15-mile radius. Use Phoenix +15 mi or Arizona, and Advantage+ audience.", cost: 4 },
  ],
  debrief: {
    diagnosis: "Mortgage ads fall under Meta's Special Ad Categories (Financial products and services; Housing). Without the declaration, ads are rejected, and the intern's age range and 10-mile radius aren't allowed anyway.",
    steps: [
      "Read the rejection reason (Special ad categories).",
      "Turn off the old campaign; categories can't be added after publish.",
      "Create a new Leads campaign with Financial products and services + Housing, country US.",
      "Ad set: Website conversion location, Lead event, Phoenix with a 15+ mile radius (or Arizona), age 18-65+, all genders, Advantage+ audience.",
      "Reuse the compliant creatives; no ‘guaranteed approval’ or credit-based claims.",
    ],
    pitfalls: [
      "Requesting review of correctly rejected ads.",
      "Trying to keep age 30-55 or a ZIP/10-mile radius: blocked under special categories.",
      "Declaring only one category: mortgage ads count as both credit/financial and housing.",
    ],
    realWorld: "Since January 2025, Meta's Financial products and services category replaced Credit and covers loans, mortgages, insurance and investments. Housing, Employment and Financial categories lock age to 18-65+, gender to all, need a 15-mile minimum radius and limit detailed targeting.",
    sources: [SOURCES.metaSpecialAdCategories, SOURCES.metaAdReview],
  },
};

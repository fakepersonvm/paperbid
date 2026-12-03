// OWNER: market team. Fictional B2B SaaS (long lag, demo-request leads).
import { copy, defineBrand } from "../build.ts";
import { stdImages } from "./common.ts";

const SAAS = "Software > Business & Productivity Software";

export const remitrove = defineBrand({
  id: "remitrove",
  // Renamed from "ledgerly" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "ledgerly",
  name: "Remitrove",
  vertical: "b2b_saas",
  description: "Accounts payable automation for growing businesses: invoice capture, approvals, 2-way sync with your accounting system and same-day vendor payments.",
  website: "https://remitroveap.com",
  tagline: "Close the books, not your calendar.",
  colors: { primary: "#3D2CBF", secondary: "#F5F4FF", accent: "#18C29C" },
  pageName: "Remitrove",
  instagramHandle: "@remitrovehq",
  aov: 7200,
  economics: { grossMargin: 0.8, ltv: 18_700, repeatRate: 0.9, leadToCustomerRate: 0.09, leadValue: 260 },
  landingPage: { quality: 8, loadTimeSec: 1.9, bounceRate: 0.48 },
  seasonality: {
    events: [
      { name: "Year-end budget freeze", from: "2026-12-18", to: "2027-01-03", demandMult: 0.55, costMult: 0.9 },
      { name: "Q1 finance tooling planning", from: "2027-01-05", to: "2027-02-15", demandMult: 1.15, costMult: 1.05 },
    ],
  },
  products: [
    { sku: "LDG-STARTER", title: "Remitrove Starter", description: "Up to 100 bills/month, approvals, ACH payments. Billed annually.", price: 299, category: SAAS, productType: "Plans", image: "product-starter.svg", attributes: { billing: "per month, billed annually" }, popularity: 1.2, gtin: false },
    { sku: "LDG-GROWTH", title: "Remitrove Growth", description: "Up to 500 bills/month, multi-entity, PO matching, international payments.", price: 599, category: SAAS, productType: "Plans", image: "product-growth.svg", attributes: { billing: "per month, billed annually" }, popularity: 1.0, gtin: false },
    { sku: "LDG-SCALE", title: "Remitrove Scale", description: "Unlimited bills, ERP sync, SSO, dedicated onboarding.", price: 1199, category: SAAS, productType: "Plans", image: "product-scale.svg", attributes: { billing: "custom" }, popularity: 0.5, gtin: false },
  ],
  images: stdImages("remitrove", {
    hero: "Dashboard showing invoices auto-matched to purchase orders",
    lifestyle: "Finance lead reviewing approvals on a laptop",
    story: "Vertical: \"Cut AP processing time by 70%\"",
    banner: "Remitrove approval flow from invoice to payment",
    promo: "Free AP process audit",
  }),
  copy: {
    primaryTexts: [
      copy("Your AP team is keying in invoices by hand. Remitrove captures, codes and routes them for approval automatically, then pays vendors same day.", "problem"),
      copy("Finance teams cut AP processing time 70% on average after switching. See it live in 20 minutes.", "social_proof"),
      copy("Closing the books before the holidays? Book a demo this week and get a free AP process audit.", "offer"),
      copy("Guaranteed 10x ROI or your money back!", "claim", true, "Unsubstantiated guarantee; misleading claims policy."),
    ],
    headlines: [
      copy("AP Automation That Syncs", "benefit"),
      copy("Book a 20-Min Demo", "cta"),
      copy("Cut AP Time by 70%", "benefit"),
      copy("Same-Day Vendor Payments", "benefit"),
      copy("Free AP Process Audit", "offer"),
    ],
    descriptions: [
      copy("Invoice capture, approvals and payments in one place. Syncs with your accounting system.", "benefit"),
      copy("Built for teams processing 100-5,000 bills a month. SOC 2 Type II. See pricing.", "trust"),
      copy("Replace manual data entry with AI invoice capture. Book a demo today.", "cta"),
    ],
    longHeadlines: ["Automate accounts payable from invoice to payment, synced with your books", "Cut AP processing time 70% with Remitrove. Book a 20-minute demo."],
    ctas: ["BOOK_NOW", "LEARN_MORE", "SIGN_UP", "REQUEST_TIME", "GET_QUOTE"],
    sitelinks: [
      { text: "Pricing", description1: "Plans from $299/month", description2: "Billed annually", path: "/pricing" },
      { text: "Book a Demo", description1: "20 minutes, live product", description2: "Pick a time that works", path: "/demo" },
      { text: "Integrations", description1: "2-way sync", description2: "Accounting and ERP systems", path: "/integrations" },
      { text: "Customer Stories", description1: "How finance teams close faster", description2: "Read case studies", path: "/customers" },
    ],
    callouts: ["SOC 2 Type II", "2-Way Accounting Sync", "Same-Day Payments", "No Setup Fees"],
    structuredSnippets: [{ header: "Features", values: ["Invoice Capture", "Approval Workflows", "PO Matching", "Vendor Payments", "Multi-Entity"] }],
  },
  competitors: [
    { id: "paystream", name: "Paywhorl HQ", domain: "paywhorlhq.com", aggressiveness: 0.85, monthlyBudget: { meta: 90_000, google: 260_000 }, positioning: "brand", bidsOnYourBrand: true, overlap: 0.8 },
    { id: "tallyforge", name: "Tallyforge", domain: "tallyforge.io", aggressiveness: 0.6, monthlyBudget: { meta: 40_000, google: 110_000 }, positioning: "price", bidsOnYourBrand: false, overlap: 0.65 },
    { id: "billcraft", name: "Billowrift", domain: "billowrift.com", aggressiveness: 0.7, monthlyBudget: { meta: 70_000, google: 150_000 }, positioning: "convenience", bidsOnYourBrand: false, overlap: 0.6 },
  ],
  meta: {
    interests: [["6003279598823", 1.3], ["6003124468829", 1.65], ["6003231300453", 1.7], ["6003019351537", 1.5], ["6003392512725", 2.1], ["6100000087109", 1.35], ["6012903140983", 1.55], ["6003064649070", 1.4]],
    behaviors: [["6002714898572", 1.55], ["6015235495383", 1.15]],
    ageSkew: "middle",
    femaleShare: 0.44,
    fatigueThreshold: 2.5,
    countries: ["US", "CA", "GB"],
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    target: 190,
    brandVolume: 720,
    // AP automation is a pricey niche (Keyword Planner top-of-page ranges for "ap automation software" run roughly
    // $15-60), but the account's average CPC stays within about 2x of LocaliQ's all-B2B $6.90 average: clicks cost
    // about $13-16 once bids are scaled (google/delivery/calibration.test.ts).
    bidCalibration: 0.46,
    typicalImpressionShare: 0.3,
    phraseSuffixes: ["software", "for small business", "pricing", "tools"],
    wasteThemes: [
      { modifier: "clerk", reason: "Job seeker (AP clerk)", relevance: 0.02 },
      { modifier: "resume", reason: "Job seeker", relevance: 0.01 },
      { modifier: "certification", reason: "Training / career", relevance: 0.04 },
      { modifier: "template", reason: "Free template seeker", relevance: 0.08 },
      { modifier: "excel", reason: "Spreadsheet DIY", relevance: 0.1 },
    ],
    suggestedNegatives: ["jobs", "salary", "clerk", "resume", "certification", "course", "template", "excel", "free", "definition", "interview questions"],
    groups: [
      { theme: "AP automation", intent: "commercial", lp: 0.96, cvr: 1.2, kws: [["accounts payable automation", 2900, 18, 62], ["ap automation software", 1900, 22, 75], ["ap automation", 4400, 16, 58], ["accounts payable software", 2400, 16, 60], ["automated accounts payable", 720, 18, 64], ["accounts payable automation software", 1300, 21, 72]] },
      { theme: "Invoice processing", intent: "commercial", lp: 0.88, kws: [["invoice processing software", 1600, 14, 52], ["invoice automation", 1300, 15, 54], ["invoice capture software", 480, 14, 50], ["ai invoice processing", 590, 16, 56], ["invoice approval workflow", 390, 12, 44]] },
      { theme: "Bill pay", intent: "commercial", lp: 0.85, kws: [["bill pay software", 880, 12, 45], ["vendor payment software", 590, 14, 50], ["business bill pay", 1000, 10, 38], ["pay vendors online", 480, 9, 34], ["international vendor payments", 260, 15, 52]] },
      { theme: "Spend management", intent: "commercial", lp: 0.65, cvr: 0.75, kws: [["spend management software", 1300, 20, 70], ["expense management software", 4400, 14, 55], ["corporate card for small business", 1600, 10, 38], ["procurement software", 2900, 15, 55]] },
      { theme: "Integrations", intent: "commercial", lp: 0.82, cvr: 1.1, kws: [["accounting software integration", 590, 12, 44], ["erp ap automation", 320, 18, 62], ["bill pay integration", 260, 11, 40], ["multi entity accounting software", 480, 16, 58]] },
      { theme: "AP education", intent: "informational", lp: 0.25, cvr: 0.12, expand: false, kws: [["what is accounts payable", 18100, 1.5, 6], ["accounts payable process", 4400, 3, 12], ["3 way matching", 1000, 4, 16], ["accounts payable vs accounts receivable", 6600, 1.2, 5], ["how to automate accounts payable", 390, 9, 34]] },
    ],
    modifiers: [
      { pattern: "best {kw}", volume: 0.14, bid: 1.1, intent: "commercial" },
      { pattern: "{kw} for small business", volume: 0.1, bid: 1.0, cvr: 1.1 },
      { pattern: "{kw} pricing", volume: 0.05, bid: 1.12, intent: "transactional", cvr: 1.35 },
      { pattern: "{kw} comparison", volume: 0.03, bid: 1.15, cvr: 1.1 },
      { pattern: "{kw} for nonprofits", volume: 0.02, bid: 0.9, lp: 0.8 },
      { pattern: "{kw} demo", volume: 0.015, bid: 1.2, intent: "transactional", cvr: 1.5 },
      { pattern: "{kw} reviews", volume: 0.04, bid: 1.05, intent: "commercial" },
      { pattern: "free {kw}", volume: 0.06, bid: 0.7, lp: 0.6, cvr: 0.35 },
      { pattern: "cloud {kw}", volume: 0.03, bid: 1.0 },
    ],
  },
});

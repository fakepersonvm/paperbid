// OWNER: market team. Fictional mortgage broker (special ad categories: financial products + housing).
import { copy, defineBrand } from "../build.ts";
import { stdImages } from "./common.ts";

const FIN = "Services > Financial Services > Mortgages";
const SPRING = [0.85, 0.95, 1.1, 1.15, 1.15, 1.1, 1.05, 1.0, 0.98, 0.95, 0.88, 0.84];

export const mesavaneHomeLending = defineBrand({
  id: "mesavane-home-lending",
  // Renamed from "keystone-lending" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "keystone-lending",
  name: "Mesavane Home Lending",
  vertical: "mortgage",
  description: "Independent mortgage broker in Phoenix comparing 40+ wholesale lenders for purchase loans, FHA, VA and refinances. NMLS #2049187 (fictional).",
  website: "https://mesavanelendingaz.com",
  tagline: "40+ lenders. One simple application.",
  colors: { primary: "#14365D", secondary: "#F6F1EA", accent: "#C8963E" },
  pageName: "Mesavane Home Lending",
  instagramHandle: "@mesavanelending",
  timezone: "America/Phoenix",
  phone: "(602) 555-0119",
  address: { city: "Phoenix", region: "AZ", postalCode: "85016", country: "US" },
  aov: 4800,
  economics: { grossMargin: 0.85, ltv: 5600, repeatRate: 0.05, leadToCustomerRate: 0.04, leadValue: 175 },
  landingPage: { quality: 6, loadTimeSec: 3.0, bounceRate: 0.53 },
  seasonality: { monthly: SPRING, events: [{ name: "Spring homebuying season", from: "2027-03-01", to: "2027-06-15", demandMult: 1.15, costMult: 1.08 }] },
  products: [
    { sku: "KHL-30FIX", title: "30-Year Fixed Purchase Loan", description: "Conventional purchase loan, as little as 3% down for qualified first-time buyers.", price: 0, category: FIN, productType: "Purchase", image: "product-30-fixed.svg", attributes: { pricing: "Quote based" }, popularity: 1.5, gtin: false },
    { sku: "KHL-FHA", title: "FHA Loan", description: "Government-backed loan with flexible credit guidelines and 3.5% minimum down payment.", price: 0, category: FIN, productType: "Purchase", image: "product-fha.svg", popularity: 1.1, gtin: false },
    { sku: "KHL-VA", title: "VA Loan", description: "For eligible veterans and service members, no down payment required.", price: 0, category: FIN, productType: "Purchase", image: "product-va.svg", popularity: 0.8, gtin: false },
    { sku: "KHL-REFI", title: "Rate-and-Term Refinance", description: "Lower your rate or change your term. Compare offers from 40+ lenders.", price: 0, category: FIN, productType: "Refinance", image: "product-refi.svg", popularity: 1.0, gtin: false },
    { sku: "KHL-CASHOUT", title: "Cash-Out Refinance", description: "Turn home equity into cash for renovations or debt consolidation.", price: 0, category: FIN, productType: "Refinance", image: "product-cash-out.svg", popularity: 0.7, gtin: false },
    { sku: "KHL-FTHB", title: "First-Time Homebuyer Program", description: "Guidance plus Arizona down payment assistance options.", price: 0, category: FIN, productType: "Purchase", image: "product-first-time.svg", popularity: 1.2, gtin: false },
  ],
  images: stdImages("mesavane-home-lending", {
    hero: "Keys handed over in front of a desert-modern home",
    lifestyle: "Couple reviewing loan options with a broker",
    story: "Vertical: \"Compare 40+ lenders in one application\"",
    banner: "Phoenix neighborhood at golden hour",
    promo: "Free rate comparison in 2 minutes",
  }),
  copy: {
    primaryTexts: [
      copy("Shopping for a home in Phoenix? We compare 40+ wholesale lenders so you don't have to. One application, real quotes in 24 hours. NMLS #2049187.", "benefit"),
      copy("First-time buyer? Ask us about Arizona down payment assistance programs.", "education"),
      copy("Rated 4.9 by 600+ Valley homeowners.", "social_proof"),
      copy("Bad credit? No problem! Guaranteed approval at the lowest rates in Arizona.", "claim", true, "Guaranteed approval and lowest-rate claims are prohibited/unsubstantiated; also implies a personal financial attribute."),
    ],
    headlines: [
      copy("Compare 40+ Mortgage Lenders", "benefit"),
      copy("Phoenix Mortgage Broker", "local"),
      copy("Get a Free Rate Quote", "cta"),
      copy("FHA, VA & Conventional Loans", "range"),
    ],
    descriptions: [
      copy("Independent broker shopping 40+ lenders for your purchase or refinance. Licensed in AZ.", "benefit"),
      copy("Get real quotes in 24 hours. No obligation. NMLS #2049187. Equal Housing Opportunity.", "trust"),
    ],
    longHeadlines: ["Compare 40+ mortgage lenders with one application. Quotes in 24 hours.", "Phoenix mortgage broker for purchase, FHA, VA and refinance loans"],
    ctas: ["GET_QUOTE", "APPLY_NOW", "LEARN_MORE", "CALL_NOW", "CONTACT_US"],
    sitelinks: [
      { text: "First-Time Buyers", description1: "Down payment assistance", description2: "Step-by-step guidance", path: "/first-time" },
      { text: "Refinance", description1: "Compare 40+ lenders", description2: "Rate-and-term or cash-out", path: "/refinance" },
      { text: "VA Loans", description1: "No down payment", description2: "For eligible veterans", path: "/va" },
      { text: "Today's Rates", description1: "Sample rates and APRs", description2: "Updated daily", path: "/rates" },
    ],
    callouts: ["40+ Wholesale Lenders", "Licensed in Arizona", "Quotes in 24 Hours", "Equal Housing Opportunity"],
    structuredSnippets: [{ header: "Types", values: ["Conventional", "FHA", "VA", "Jumbo", "Refinance", "Cash-Out"] }],
  },
  competitors: [
    { id: "saguaro-home-loans", name: "Saguarel Home Loans", domain: "saguarelhomeloans.com", aggressiveness: 0.7, monthlyBudget: { meta: 25_000, google: 80_000 }, positioning: "local", bidsOnYourBrand: false, overlap: 0.75 },
    { id: "copperline", name: "Coppervane Mortgage", domain: "coppervanemortgage.com", aggressiveness: 0.88, monthlyBudget: { meta: 400_000, google: 1_200_000 }, positioning: "price", bidsOnYourBrand: true, overlap: 0.6 },
    { id: "desert-bloom", name: "Ocotillary Lending", domain: "ocotillarylending.com", aggressiveness: 0.5, monthlyBudget: { meta: 10_000, google: 30_000 }, positioning: "convenience", bidsOnYourBrand: false, overlap: 0.65 },
  ],
  meta: {
    interests: [["6003020834693", 1.5], ["6003012497783", 1.75], ["6002839660079", 1.2], ["6003054185372", 1.4], ["6100000039595", 1.2], ["6012631862383", 1.3]],
    ageSkew: "middle",
    femaleShare: 0.5,
    metroKey: "phoenix",
    radiusMiles: 25,
    countries: ["US"],
  },
  google: {
    locationCode: 1013462,
    locationName: "Phoenix AZ (metro)",
    target: 180,
    brandVolume: 260,
    typicalImpressionShare: 0.35,
    phraseSuffixes: ["phoenix", "arizona", "near me", "rates"],
    wasteThemes: [
      { modifier: "calculator", reason: "Calculator / early research", relevance: 0.15 },
      { modifier: "license", reason: "Career (getting licensed)", relevance: 0.03 },
      { modifier: "rent", reason: "Renter, not buying", relevance: 0.05 },
      { modifier: "apartments", reason: "Rental search", relevance: 0.02 },
      { modifier: "bad credit", reason: "Low approval likelihood", relevance: 0.3 },
    ],
    suggestedNegatives: ["jobs", "salary", "license", "school", "calculator", "rent", "apartments", "definition", "free", "course"],
    groups: [
      { theme: "Mortgage broker", intent: "local", lp: 0.95, cvr: 1.2, kws: [["mortgage broker near me", 2400, 14, 48], ["mortgage broker", 1600, 13, 46], ["mortgage lenders phoenix", 880, 18, 62], ["mortgage lenders near me", 2900, 15, 52], ["best mortgage lender", 720, 16, 56], ["independent mortgage broker", 260, 13, 44]] },
      { theme: "Rates", intent: "commercial", lp: 0.75, cvr: 0.7, kws: [["mortgage rates", 33100, 6, 28], ["mortgage rates today", 14800, 6, 26], ["refinance rates", 6600, 9, 35], ["30 year fixed mortgage rates", 9900, 7, 30], ["arizona mortgage rates", 1300, 9, 34]] },
      { theme: "Government loans", intent: "commercial", lp: 0.88, kws: [["fha loan", 2900, 12, 44], ["va loan", 1900, 14, 50], ["va loan lenders", 480, 16, 56], ["fha lenders near me", 590, 14, 48], ["usda loan arizona", 260, 11, 40]] },
      { theme: "First-time buyers", intent: "commercial", lp: 0.9, cvr: 1.05, seasonality: SPRING, kws: [["first time home buyer programs arizona", 1300, 11, 40], ["first time home buyer", 2900, 9, 36], ["down payment assistance arizona", 880, 10, 38], ["first time home buyer loan", 720, 12, 44]] },
      { theme: "Refinance", intent: "transactional", lp: 0.88, kws: [["cash out refinance", 1300, 16, 55], ["refinance mortgage", 2400, 15, 52], ["mortgage refinance near me", 480, 16, 54], ["heloc vs cash out refinance", 590, 8, 30]] },
      { theme: "Pre-approval", intent: "transactional", lp: 0.92, cvr: 1.3, kws: [["mortgage pre approval", 1900, 15, 50], ["home loan", 2400, 15, 52], ["get pre approved for a mortgage", 720, 16, 54], ["jumbo loan", 480, 13, 46]] },
      { theme: "Research", intent: "informational", lp: 0.3, cvr: 0.15, expand: false, kws: [["mortgage calculator", 49500, 1.5, 6], ["how much house can i afford", 9900, 2, 8], ["fha loan requirements", 1600, 5, 20], ["closing costs arizona", 590, 4, 16]] },
    ],
    modifiers: [
      { pattern: "{kw} phoenix", volume: 0.1, bid: 1.08, intent: "local" },
      { pattern: "{kw} arizona", volume: 0.07, bid: 1.05 },
      { pattern: "{kw} scottsdale", volume: 0.03, bid: 1.1, intent: "local" },
      { pattern: "{kw} mesa az", volume: 0.03, bid: 1.0, intent: "local" },
      { pattern: "{kw} chandler", volume: 0.025, bid: 1.0, intent: "local" },
      { pattern: "best {kw}", volume: 0.08, bid: 1.1, intent: "commercial" },
      { pattern: "{kw} near me", volume: 0.2, bid: 1.1, intent: "local", themes: ["Government loans", "Refinance", "Pre-approval"] },
      { pattern: "{kw} for self employed", volume: 0.02, bid: 1.05, themes: ["Mortgage broker", "Pre-approval", "Refinance"] },
    ],
  },
});

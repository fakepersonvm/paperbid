// OWNER: market team. Fictional home cleaning service (bookings + calls) in Charlotte, NC.
import { copy, defineBrand } from "../build.ts";
import { LOCAL_MODIFIERS, stdImages } from "./common.ts";

const SVC = "Services > Home Services > House Cleaning";
const MAIN = ["House cleaning", "Deep cleaning", "Move in/out", "Maid service"];

export const dustwrenCleaning = defineBrand({
  id: "dustwren-cleaning",
  // Renamed from "tidy-nest" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "tidy-nest",
  name: "Dustwren Cleaning",
  vertical: "cleaning_service",
  description: "Insured, background-checked home cleaners in Charlotte, NC. Book online in 60 seconds: standard, deep, move-out and recurring cleans.",
  website: "https://dustwrenclt.com",
  tagline: "Come home to clean.",
  colors: { primary: "#1B998B", secondary: "#F7FFF7", accent: "#FF9B71" },
  pageName: "Dustwren Cleaning",
  instagramHandle: "@dustwrenclt",
  timezone: "America/New_York",
  phone: "(704) 555-0163",
  address: { city: "Charlotte", region: "NC", postalCode: "28203", country: "US" },
  aov: 165,
  economics: { grossMargin: 0.42, ltv: 1200, repeatRate: 0.55, leadToCustomerRate: 0.5, leadValue: 70 },
  landingPage: { quality: 7, loadTimeSec: 2.5, bounceRate: 0.43 },
  seasonality: {
    events: [
      { name: "Holiday hosting prep", from: "2026-11-30", to: "2026-12-23", demandMult: 1.25, costMult: 1.05 },
      { name: "Spring cleaning", from: "2027-03-15", to: "2027-04-30", demandMult: 1.2, costMult: 1.05 },
    ],
  },
  products: [
    { sku: "TN-STD-2BR", title: "Standard Clean (2 bed / 2 bath)", description: "Kitchen, baths, dusting, floors. About 2.5 hours with two cleaners.", price: 139, category: SVC, productType: "Standard", image: "product-standard.svg", popularity: 1.5, gtin: false },
    { sku: "TN-DEEP", title: "Deep Clean", description: "Baseboards, inside appliances, cabinets and detailed scrubbing.", price: 259, category: SVC, productType: "Deep", image: "product-deep.svg", popularity: 1.1, gtin: false },
    { sku: "TN-MOVE", title: "Move-In / Move-Out Clean", description: "Empty-home deep clean, inside cabinets and appliances.", price: 329, category: SVC, productType: "Move", image: "product-move-out.svg", popularity: 0.8, gtin: false },
    { sku: "TN-BIWEEKLY", title: "Recurring Biweekly Clean", description: "Same team every visit. Price per visit after the first clean.", price: 129, category: SVC, productType: "Recurring", image: "product-recurring.svg", popularity: 1.3, gtin: false },
    { sku: "TN-HOLIDAY", title: "Holiday Prep Clean", description: "Guest-ready deep clean of living areas, kitchen and guest bath.", price: 219, category: SVC, productType: "Seasonal", image: "product-holiday.svg", popularity: 0.9, gtin: false },
    { sku: "TN-STR", title: "Short-Term Rental Turnover", description: "Turnover clean with linen change and restock checklist.", price: 119, category: SVC, productType: "Rental", image: "product-turnover.svg", popularity: 0.5, gtin: false },
  ],
  images: stdImages("dustwren-cleaning", {
    hero: "Sunlit living room with a fresh-folded throw",
    lifestyle: "Two cleaners in teal aprons wiping a kitchen island",
    story: "Vertical: sparkling sink before guests arrive",
    banner: "Dustwren team in front of a Charlotte home",
    promo: "$40 off your first clean",
  }),
  copy: {
    primaryTexts: [
      copy("Hosting this holiday? Book a guest-ready deep clean in 60 seconds. Insured, background-checked cleaners across Charlotte.", "offer"),
      copy("Same team every visit, 200% happiness guarantee. Recurring cleans from $129.", "benefit"),
      copy("4.9 stars from 800+ Charlotte homes.", "social_proof"),
      copy("We're hiring cleaners! Earn $25/hr with flexible hours.", "hiring", true, "Hiring ads must run under the Employment special ad category."),
    ],
    headlines: [
      copy("$40 Off Your First Clean", "offer"),
      copy("Book Online in 60 Seconds", "speed"),
      copy("Insured, Background-Checked", "trust"),
      copy("Charlotte House Cleaning", "local"),
    ],
    descriptions: [
      copy("Standard, deep and move-out cleans in Charlotte. Upfront prices, book online today.", "benefit"),
      copy("Same team every visit. 200% happiness guarantee. $40 off your first clean.", "offer"),
    ],
    longHeadlines: ["Insured, background-checked house cleaners in Charlotte. Book in 60 seconds.", "Holiday prep cleaning in Charlotte: $40 off your first clean"],
    ctas: ["BOOK_NOW", "GET_QUOTE", "CALL_NOW", "LEARN_MORE"],
    sitelinks: [
      { text: "Deep Cleaning", description1: "Baseboards to appliances", description2: "From $259", path: "/deep" },
      { text: "Move-Out Cleaning", description1: "Get your deposit back", description2: "From $329", path: "/move-out" },
      { text: "Recurring Service", description1: "Same team every visit", description2: "From $129", path: "/recurring" },
      { text: "Pricing", description1: "Upfront flat prices", description2: "No hidden fees", path: "/pricing" },
    ],
    callouts: ["Insured & Bonded", "Background-Checked", "Eco-Friendly Products", "200% Guarantee"],
    structuredSnippets: [{ header: "Services", values: ["Standard Clean", "Deep Clean", "Move-Out", "Recurring", "Holiday Prep"] }],
  },
  competitors: [
    { id: "sparkwell-maids", name: "Sparkwhit Maids", domain: "sparkwhitmaids.com", aggressiveness: 0.8, monthlyBudget: { meta: 9_000, google: 30_000 }, positioning: "price", bidsOnYourBrand: false, overlap: 0.8 },
    { id: "queen-city-clean", name: "Queensbrim Clean Co", domain: "queensbrimclean.com", aggressiveness: 0.6, monthlyBudget: { meta: 5_000, google: 12_000 }, positioning: "local", bidsOnYourBrand: false, overlap: 0.75 },
    { id: "brightbroom", name: "Broomvista", domain: "broomvistahome.com", aggressiveness: 0.76, monthlyBudget: { meta: 220_000, google: 600_000 }, positioning: "convenience", bidsOnYourBrand: true, overlap: 0.5 },
  ],
  meta: {
    interests: [["6003397489183", 1.5], ["6100000039595", 1.2], ["6002714398172", 1.15], ["6003097878817", 1.2], ["6003384912201", 1.1], ["6003054185372", 1.4], ["6023080302983", 1.25]],
    ageSkew: "middle",
    femaleShare: 0.68,
    metroKey: "charlotte",
    radiusMiles: 15,
    countries: ["US"],
  },
  google: {
    locationCode: 1021048,
    locationName: "Charlotte NC (15 mi)",
    target: 170,
    brandVolume: 170,
    // Cleaning services (LocaliQ 2025 average CPC $5.60); about 1.3x for the core "house cleaning" terms.
    bidCalibration: 0.62,
    typicalImpressionShare: 0.5,
    phraseSuffixes: ["near me", "charlotte", "prices", "same day"],
    wasteThemes: [
      { modifier: "hiring", reason: "Job seeker (cleaner jobs)", relevance: 0.02 },
      { modifier: "supplies", reason: "Product shopper", relevance: 0.06 },
      { modifier: "checklist", reason: "DIY checklist", relevance: 0.18 },
      { modifier: "commercial", reason: "Commercial cleaning (not offered)", relevance: 0.15 },
      { modifier: "carpet", reason: "Carpet cleaning (not offered)", relevance: 0.12 },
    ],
    suggestedNegatives: ["jobs", "hiring", "salary", "supplies", "checklist", "commercial", "office", "carpet", "pressure washing", "window"],
    groups: [
      { theme: "House cleaning", intent: "local", lp: 0.95, cvr: 1.1, kws: [["house cleaning service", 2400, 6, 24], ["house cleaning near me", 6600, 7, 26], ["cleaning services near me", 8100, 6.5, 25], ["house cleaners charlotte", 880, 7, 27], ["home cleaning", 1300, 5.5, 22], ["house cleaning services charlotte nc", 590, 7.5, 28]] },
      { theme: "Maid service", intent: "local", lp: 0.92, kws: [["maid service", 1600, 6, 23], ["maid service charlotte nc", 390, 6.5, 25], ["maid service near me", 2900, 6.5, 24], ["housekeeper near me", 1900, 5, 20]] },
      { theme: "Deep cleaning", intent: "transactional", lp: 0.95, cvr: 1.15, kws: [["deep cleaning service", 1300, 7, 26], ["deep cleaning near me", 1900, 7.5, 27], ["holiday cleaning service", 210, 6.5, 24], ["spring cleaning service", 260, 6, 22]] },
      { theme: "Move in/out", intent: "transactional", lp: 0.95, cvr: 1.25, kws: [["move out cleaning", 1600, 8, 28], ["move in cleaning", 480, 7.5, 27], ["move out cleaning near me", 1300, 8.5, 29], ["apartment move out cleaning", 390, 7, 25]] },
      { theme: "Recurring & rentals", intent: "transactional", lp: 0.88, kws: [["recurring cleaning service", 210, 6, 22], ["biweekly house cleaning", 320, 6, 22], ["airbnb cleaning service", 390, 6, 20], ["vacation rental cleaning", 260, 6, 21]] },
      { theme: "Pricing", intent: "commercial", lp: 0.75, cvr: 0.7, kws: [["house cleaning prices", 880, 4.5, 18], ["how much does house cleaning cost", 1000, 3, 12], ["deep cleaning cost", 590, 4, 16]] },
      { theme: "Not offered", intent: "commercial", lp: 0.15, cvr: 0.1, expand: false, kws: [["carpet cleaning", 4400, 4, 18], ["office cleaning", 1300, 6, 24], ["window cleaning", 1600, 4, 17], ["pressure washing", 2400, 3, 15]] },
    ],
    modifiers: [
      ...LOCAL_MODIFIERS,
      { pattern: "{kw} charlotte", volume: 0.12, bid: 1.06, intent: "local", themes: MAIN },
      { pattern: "{kw} south end", volume: 0.015, bid: 1.0, intent: "local", themes: MAIN },
      { pattern: "{kw} ballantyne", volume: 0.02, bid: 1.0, intent: "local", themes: MAIN },
      { pattern: "{kw} matthews nc", volume: 0.02, bid: 1.0, intent: "local", themes: MAIN },
      { pattern: "{kw} huntersville", volume: 0.02, bid: 1.0, intent: "local", lp: 0.7, cvr: 0.7, themes: MAIN },
      { pattern: "same day {kw}", volume: 0.02, bid: 1.15, cvr: 1.2, themes: MAIN },
      { pattern: "eco friendly {kw}", volume: 0.015, bid: 1.05, themes: ["House cleaning", "Maid service"] },
    ],
  },
});

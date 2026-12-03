// OWNER: market team. Fictional local plumber (lead gen, call ads) in the Houston metro.
import { copy, defineBrand } from "../build.ts";
import { LOCAL_MODIFIERS, stdImages } from "./common.ts";

const SVC = "Services > Home Services > Plumbing";
const FREEZE = [1.5, 1.2, 0.95, 0.9, 0.9, 0.9, 0.95, 0.95, 0.9, 0.9, 1.0, 1.3];
const MAIN = ["Plumber", "Emergency", "Drains", "Water heaters", "Leaks & slab", "Sewer"];

export const brazoswickPlumbing = defineBrand({
  id: "brazoswick-plumbing",
  // Renamed from "bayou-city-plumbing" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "bayou-city-plumbing",
  name: "Brazoswick Plumbing",
  vertical: "home_services",
  description: "Family-owned licensed plumber serving The Woodlands, Conroe, Tomball and north Houston. 24/7 emergency service, upfront pricing.",
  website: "https://brazoswickplumbing.com",
  tagline: "Upfront prices. Real plumbers. 24/7.",
  colors: { primary: "#0F4C81", secondary: "#F4F7FA", accent: "#F2A007" },
  pageName: "Brazoswick Plumbing",
  instagramHandle: "@brazoswickplumbing",
  timezone: "America/Chicago",
  phone: "(281) 555-0142",
  address: { city: "The Woodlands", region: "TX", postalCode: "77380", country: "US" },
  aov: 380,
  economics: { grossMargin: 0.5, ltv: 840, repeatRate: 0.3, leadToCustomerRate: 0.45, leadValue: 85 },
  landingPage: { quality: 5, loadTimeSec: 4.2, bounceRate: 0.56 },
  seasonality: {
    events: [
      { name: "Brown Friday (post-Thanksgiving clogs)", from: "2026-11-27", to: "2026-11-30", demandMult: 1.45, costMult: 1.1 },
      { name: "Arctic cold front: freeze warnings", from: "2027-01-18", to: "2027-01-24", demandMult: 1.7, costMult: 1.25 },
    ],
  },
  products: [
    { sku: "BCP-DRAIN", title: "Drain Cleaning", description: "Kitchen, bath or main line drain clearing with camera check.", price: 189, category: SVC, productType: "Drains", image: "product-drain.svg", popularity: 1.6, gtin: false },
    { sku: "BCP-WH-REPL", title: "Water Heater Replacement (40-50 gal)", description: "Same-day tank water heater replacement including haul-away and permit.", price: 1850, category: SVC, productType: "Water Heaters", image: "product-water-heater.svg", popularity: 1.0, gtin: false },
    { sku: "BCP-TANKLESS", title: "Tankless Water Heater Install", description: "Gas tankless installation with venting and gas line upgrade.", price: 3900, category: SVC, productType: "Water Heaters", image: "product-tankless.svg", popularity: 0.5, gtin: false },
    { sku: "BCP-LEAK", title: "Leak Detection", description: "Electronic and thermal leak detection, including slab leaks.", price: 249, category: SVC, productType: "Leaks", image: "product-leak.svg", popularity: 1.1, gtin: false },
    { sku: "BCP-SLAB", title: "Slab Leak Repair", description: "Tunnel or reroute repair for leaks under the foundation.", price: 2400, category: SVC, productType: "Leaks", image: "product-slab.svg", popularity: 0.6, gtin: false },
    { sku: "BCP-EMERG", title: "24/7 Emergency Service Call", description: "Burst pipes, overflowing toilets, no hot water. On site in about 60 minutes.", price: 295, category: SVC, productType: "Emergency", image: "product-emergency.svg", popularity: 1.3, gtin: false },
    { sku: "BCP-SEWER-CAM", title: "Sewer Camera Inspection", description: "Video inspection of the main sewer line with recording.", price: 299, category: SVC, productType: "Sewer", image: "product-sewer.svg", popularity: 0.7, gtin: false },
    { sku: "BCP-TOILET", title: "Toilet Repair", description: "Running, leaking or clogged toilet repair. Parts included.", price: 165, category: SVC, productType: "Fixtures", image: "product-toilet.svg", popularity: 0.9, gtin: false },
  ],
  images: stdImages("brazoswick-plumbing", {
    hero: "Plumber in a navy uniform at a front door with a tool bag",
    lifestyle: "Technician replacing a water heater in a garage",
    story: "Vertical: \"No hot water? We're on the way.\"",
    banner: "Brazoswick Plumbing service van in a The Woodlands neighborhood",
    promo: "$50 off any repair over $300",
  }),
  copy: {
    primaryTexts: [
      copy("No hot water? Burst pipe? Real licensed plumbers on the way 24/7 in The Woodlands, Conroe and Tomball. Upfront pricing, no surprise fees.", "benefit"),
      copy("Holiday guests clogged the drain? $50 off any repair over $300 this week.", "offer"),
      copy("4.9 stars from 1,200+ Montgomery County neighbors. Family owned since 2009.", "social_proof"),
      copy("Freeze warning this week: wrap your pipes and save our number. We answer 24/7.", "urgency"),
      copy("The #1 plumber in Houston, guaranteed lowest price!", "superlative", true, "Unsubstantiated superlative and price claims."),
    ],
    headlines: [
      copy("24/7 Plumber The Woodlands", "local"),
      copy("Upfront Pricing, No Surprises", "benefit"),
      copy("$50 Off Repairs Over $300", "offer"),
      copy("Licensed & Insured Plumbers", "trust"),
      copy("On Site in About 60 Minutes", "speed"),
    ],
    descriptions: [
      copy("Drain cleaning, water heaters and leak detection. Call now for same-day service.", "benefit"),
      copy("Family-owned, licensed Texas plumbers. 4.9 stars from 1,200+ reviews.", "trust"),
      copy("Emergency plumbing 24/7 in The Woodlands, Conroe and Tomball. No overtime fees.", "speed"),
    ],
    longHeadlines: ["24/7 licensed plumbers in The Woodlands and Conroe with upfront pricing", "Same-day drain cleaning and water heater replacement in Montgomery County"],
    ctas: ["CALL_NOW", "GET_QUOTE", "BOOK_NOW", "LEARN_MORE"],
    sitelinks: [
      { text: "Emergency Plumbing", description1: "24/7, no overtime fees", description2: "On site in ~60 minutes", path: "/emergency" },
      { text: "Water Heaters", description1: "Same-day replacement", description2: "Tank and tankless", path: "/water-heaters" },
      { text: "Drain Cleaning", description1: "From $189", description2: "Camera inspection included", path: "/drains" },
      { text: "Slab Leaks", description1: "Electronic leak detection", description2: "Reroute or tunnel repair", path: "/slab-leaks" },
    ],
    callouts: ["Licensed & Insured", "Upfront Pricing", "24/7 Emergency", "Family Owned", "No Overtime Fees"],
    structuredSnippets: [{ header: "Services", values: ["Drain Cleaning", "Water Heaters", "Leak Detection", "Slab Leaks", "Sewer Lines", "Toilets"] }],
  },
  competitors: [
    { id: "lone-star-rooter", name: "Pelicrest Rooter & Drain", domain: "pelicrestrooter.com", aggressiveness: 0.82, monthlyBudget: { meta: 8_000, google: 45_000 }, positioning: "price", bidsOnYourBrand: true, overlap: 0.8 },
    { id: "gulf-coast-pros", name: "Gulfwick Plumbing Pros", domain: "gulfwickplumbing.com", aggressiveness: 0.6, monthlyBudget: { meta: 4_000, google: 22_000 }, positioning: "local", bidsOnYourBrand: false, overlap: 0.7 },
    { id: "bluebell-home", name: "Bramblyn Home Services", domain: "bramblynhome.com", aggressiveness: 0.74, monthlyBudget: { meta: 30_000, google: 120_000 }, positioning: "convenience", bidsOnYourBrand: false, overlap: 0.55 },
  ],
  meta: {
    interests: [["6003213624217", 1.15], ["6100000039595", 1.4], ["6003176101552", 0.8], ["6002714398172", 1.05], ["6003054185372", 1.3], ["6003234413249", 1.1]],
    ageSkew: "older",
    femaleShare: 0.55,
    metroKey: "the_woodlands",
    radiusMiles: 20,
    countries: ["US"],
  },
  google: {
    locationCode: 1026481,
    locationName: "Houston TX (The Woodlands / Conroe service area)",
    target: 200,
    brandVolume: 390,
    // Home services (LocaliQ 2025 average CPC $7.85); plumbing runs somewhat above the vertical average (about 1.3x).
    bidCalibration: 0.55,
    typicalImpressionShare: 0.45,
    phraseSuffixes: ["near me", "cost", "24 hour", "same day"],
    wasteThemes: [
      { modifier: "school", reason: "Plumbing school / career", relevance: 0.02 },
      { modifier: "apprenticeship", reason: "Job seeker", relevance: 0.02 },
      { modifier: "parts", reason: "DIY parts shopper", relevance: 0.1 },
      { modifier: "supply store", reason: "Retail DIY shopper", relevance: 0.08 },
      { modifier: "license", reason: "Career (getting licensed)", relevance: 0.03 },
    ],
    suggestedNegatives: ["jobs", "salary", "school", "apprenticeship", "license", "diy", "how to", "parts", "supply", "youtube", "free"],
    groups: [
      { theme: "Plumber", intent: "local", lp: 0.92, cvr: 1.1, kws: [["plumber near me", 18100, 9.5, 38], ["plumber", 6600, 8, 30], ["plumber houston", 2400, 10, 40], ["plumbing company", 1300, 9, 35], ["plumber the woodlands", 880, 9, 34], ["plumber conroe tx", 720, 9, 33], ["local plumber", 1000, 9, 35], ["licensed plumber", 590, 9.5, 36]] },
      { theme: "Emergency", intent: "local", lp: 0.95, cvr: 1.35, seasonality: FREEZE, kws: [["emergency plumber", 2900, 14, 52], ["24 hour plumber", 1900, 15, 55], ["burst pipe repair", 260, 11, 40], ["emergency plumbing service", 720, 13, 50], ["water leak emergency", 210, 10, 38]] },
      { theme: "Drains", intent: "transactional", lp: 0.9, kws: [["drain cleaning", 1600, 6, 28], ["drain cleaning near me", 2900, 7, 30], ["clogged drain", 720, 4, 18], ["main line clog", 210, 7, 28], ["kitchen sink clogged", 590, 3, 14], ["hydro jetting", 320, 8, 32]] },
      { theme: "Water heaters", intent: "transactional", lp: 0.9, cvr: 1.1, kws: [["water heater repair", 1900, 9, 36], ["water heater replacement", 1000, 11, 42], ["water heater installation", 720, 10, 40], ["tankless water heater installation", 590, 12, 44], ["no hot water", 880, 6, 26], ["water heater leaking", 480, 8, 30]] },
      { theme: "Leaks & slab", intent: "transactional", lp: 0.92, cvr: 1.15, kws: [["slab leak repair", 880, 14, 55], ["leak detection", 590, 10, 40], ["slab leak detection", 390, 13, 50], ["water leak detection", 320, 10, 38], ["foundation leak repair", 210, 12, 46]] },
      { theme: "Sewer", intent: "transactional", lp: 0.86, kws: [["sewer line repair", 590, 12, 45], ["sewer camera inspection", 210, 9, 34], ["sewer line replacement", 320, 14, 52], ["sewer backup", 260, 10, 38]] },
      { theme: "Fixtures", intent: "transactional", lp: 0.8, cvr: 0.85, kws: [["toilet repair", 480, 5, 22], ["garbage disposal repair", 390, 5, 20], ["faucet repair", 320, 4, 18], ["gas line repair", 260, 12, 45], ["repipe house cost", 260, 9, 34]] },
      { theme: "Frozen pipes", intent: "informational", lp: 0.55, cvr: 0.5, seasonality: FREEZE, expand: false, kws: [["frozen pipes", 320, 3, 14], ["how to thaw frozen pipes", 480, 1.5, 6]] },
    ],
    modifiers: [
      ...LOCAL_MODIFIERS,
      { pattern: "{kw} the woodlands", volume: 0.07, bid: 1.05, intent: "local", themes: MAIN },
      { pattern: "{kw} conroe", volume: 0.06, bid: 1.05, intent: "local", themes: MAIN },
      { pattern: "{kw} tomball", volume: 0.03, bid: 1.0, intent: "local", themes: MAIN },
      { pattern: "{kw} magnolia tx", volume: 0.025, bid: 1.0, intent: "local", themes: MAIN },
      { pattern: "{kw} houston", volume: 0.12, bid: 1.08, intent: "local", lp: 0.9, themes: MAIN },
      { pattern: "{kw} kingwood", volume: 0.03, bid: 1.0, intent: "local", lp: 0.6, cvr: 0.6, themes: MAIN },
      { pattern: "same day {kw}", volume: 0.02, bid: 1.15, cvr: 1.2, themes: ["Drains", "Water heaters", "Fixtures"] },
    ],
  },
});

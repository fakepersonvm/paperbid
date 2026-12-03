// OWNER: market team. Fictional local restaurant (online orders, catering, calls, directions).
import { copy, defineBrand } from "../build.ts";
import { LOCAL_MODIFIERS, stdImages } from "./common.ts";

const FOOD = "Food, Beverages & Tobacco > Food Items > Prepared Foods";

export const cocinaZarzalito = defineBrand({
  id: "cocina-zarzalito",
  // Renamed from "lucias-cocina" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "lucias-cocina",
  name: "Cocina Zarzalito",
  vertical: "restaurant",
  description: "Tex-Mex kitchen in South Austin: brisket tacos, queso, weekend brunch, family taco kits and catering. Order online for pickup or delivery.",
  website: "https://zarzalitoatx.com",
  tagline: "South Austin's favorite taco table.",
  colors: { primary: "#C2412D", secondary: "#FFF4E3", accent: "#2E8B57" },
  pageName: "Cocina Zarzalito ATX",
  instagramHandle: "@zarzalitoatx",
  timezone: "America/Chicago",
  phone: "(512) 555-0187",
  address: { city: "Austin", region: "TX", postalCode: "78704", country: "US" },
  aov: 38,
  economics: { grossMargin: 0.66, ltv: 190, repeatRate: 0.4 },
  landingPage: { quality: 6, loadTimeSec: 3.4, bounceRate: 0.42 },
  seasonality: {
    events: [
      { name: "Holiday party catering season", from: "2026-12-01", to: "2026-12-23", demandMult: 1.25, costMult: 1.05 },
      { name: "Big game Sunday", from: "2027-02-07", to: "2027-02-07", demandMult: 1.45, costMult: 1.1 },
      { name: "Cinco de Mayo", from: "2027-05-01", to: "2027-05-05", demandMult: 1.9, costMult: 1.2 },
    ],
  },
  products: [
    { sku: "LC-BRISKET-PLATE", title: "Brisket Taco Plate", description: "Three smoked brisket tacos, rice, charro beans.", price: 16, category: FOOD, productType: "Menu > Plates", image: "product-brisket-tacos.svg", popularity: 1.6, gtin: false },
    { sku: "LC-TACO-KIT", title: "Family Taco Kit (serves 4)", description: "Choice of two proteins, 12 tortillas, queso, salsa, rice and beans.", price: 54, category: FOOD, productType: "Menu > Family Meals", image: "product-taco-kit.svg", popularity: 1.2, gtin: false },
    { sku: "LC-QUESO", title: "Queso & Chips", description: "House queso with fresh tortilla chips.", price: 9, category: FOOD, productType: "Menu > Starters", image: "product-queso.svg", popularity: 1.4, gtin: false },
    { sku: "LC-CATERING", title: "Taco Bar Catering (per person)", description: "Build-your-own taco bar for 15+ guests, setup included.", price: 18, category: FOOD, productType: "Catering", image: "product-catering.svg", popularity: 0.7, gtin: false },
    { sku: "LC-MARG-PITCHER", title: "House Margarita Pitcher", description: "Fresh lime, agave, tequila blanco. 21+, dine-in only.", price: 32, category: "Food, Beverages & Tobacco > Beverages > Alcoholic Beverages", productType: "Bar", image: "product-margarita.svg", popularity: 0.9, gtin: false },
    { sku: "LC-BRUNCH", title: "Weekend Chilaquiles Brunch", description: "Red or green chilaquiles with eggs and avocado. Sat-Sun 9-2.", price: 14, category: FOOD, productType: "Menu > Brunch", image: "product-chilaquiles.svg", popularity: 1.0, gtin: false },
    { sku: "LC-GIFTCARD-50", title: "Gift Card - $50", description: "Digital gift card, delivered by email.", price: 50, category: "Arts & Entertainment > Party & Celebration > Gift Giving > Gift Cards & Certificates", productType: "Gift Cards", image: "product-gift-card.svg", popularity: 0.6, gtin: false },
  ],
  images: stdImages("cocina-zarzalito", {
    hero: "Three brisket tacos on a blue enamel plate",
    lifestyle: "Friends sharing queso on a string-lit patio",
    story: "Vertical: cheese pull from a quesadilla",
    banner: "Taco bar catering spread for an office party",
    promo: "Free queso with online orders over $40",
  }),
  copy: {
    primaryTexts: [
      copy("Smoked brisket tacos, real-deal queso and a patio made for long lunches. Order online for pickup in 20 minutes.", "benefit"),
      copy("Holiday party coming up? Our taco bar feeds 15 to 150, setup included. Book catering by Dec 15.", "offer"),
      copy("Voted a South Austin favorite three years running. Come see why.", "social_proof"),
      copy("Bottomless margaritas all day - drink till you drop!", "alcohol", true, "Encourages excessive drinking; alcohol ads must target 21+."),
    ],
    headlines: [
      copy("Tacos in 20 Minutes", "speed"),
      copy("Free Queso Over $40", "offer"),
      copy("Holiday Catering for 15+", "offer"),
      copy("South Austin Tex-Mex", "local"),
    ],
    descriptions: [
      copy("Brisket tacos, queso and weekend brunch. Order online for pickup or delivery.", "benefit"),
      copy("Taco bar catering for offices and parties. Setup included. Get a quote today.", "offer"),
    ],
    longHeadlines: ["Smoked brisket tacos and queso in South Austin. Order online for pickup.", "Taco bar catering for holiday parties, 15 to 150 guests"],
    ctas: ["ORDER_NOW", "CALL_NOW", "GET_DIRECTIONS", "BOOK_NOW", "SEE_MENU"],
    sitelinks: [
      { text: "Order Online", description1: "Pickup in 20 minutes", description2: "Delivery available", path: "/order" },
      { text: "Catering", description1: "Taco bars for 15-150", description2: "Setup included", path: "/catering" },
      { text: "Menu", description1: "Tacos, plates, brunch", description2: "Vegetarian options", path: "/menu" },
      { text: "Gift Cards", description1: "Delivered by email", description2: "Any amount", path: "/gift-cards" },
    ],
    callouts: ["Order Online", "Patio Seating", "Weekend Brunch", "Family Meals"],
    structuredSnippets: [{ header: "Menu", values: ["Brisket Tacos", "Queso", "Chilaquiles", "Family Taco Kits", "Catering"] }],
  },
  competitors: [
    { id: "casa-mezcalita", name: "Casa Zinnalva", domain: "casazinnalva-atx.com", aggressiveness: 0.6, monthlyBudget: { meta: 6_000, google: 3_500 }, positioning: "premium", bidsOnYourBrand: false, overlap: 0.6 },
    { id: "taco-republica", name: "Taqueria Borlento ATX", domain: "borlentotacos-atx.com", aggressiveness: 0.75, monthlyBudget: { meta: 9_000, google: 6_000 }, positioning: "price", bidsOnYourBrand: true, overlap: 0.75 },
    { id: "el-farolito", name: "El Faroquin Grill", domain: "elfaroquingrill.com", aggressiveness: 0.45, monthlyBudget: { meta: 2_500, google: 2_000 }, positioning: "local", bidsOnYourBrand: false, overlap: 0.5 },
  ],
  meta: {
    interests: [["6003318929546", 1.15], ["6003135347608", 1.6], ["6100000031676", 1.2], ["6003012431789", 1.35], ["6003668857118", 1.4], ["6003240742699", 1.1]],
    ageSkew: "young_adult",
    femaleShare: 0.55,
    metroKey: "austin",
    radiusMiles: 10,
    countries: ["US"],
  },
  google: {
    locationCode: 1026201,
    locationName: "Austin TX (10 mi around 78704)",
    target: 170,
    brandVolume: 880,
    typicalImpressionShare: 0.6,
    phraseSuffixes: ["near me", "austin", "open now", "delivery"],
    wasteThemes: [
      { modifier: "recipe", reason: "Recipe search", relevance: 0.03 },
      { modifier: "calories", reason: "Nutrition info", relevance: 0.05 },
      { modifier: "hiring", reason: "Job seeker", relevance: 0.02 },
      { modifier: "frozen", reason: "Grocery product", relevance: 0.05 },
      { modifier: "seasoning", reason: "Grocery / cooking", relevance: 0.03 },
    ],
    suggestedNegatives: ["recipe", "calories", "jobs", "hiring", "frozen", "seasoning", "how to make", "nutrition"],
    groups: [
      { theme: "Mexican restaurants", intent: "local", lp: 0.9, cvr: 1.1, kws: [["mexican restaurant near me", 9900, 1.4, 4.2], ["tex mex near me", 2900, 1.3, 3.9], ["mexican restaurant austin", 1600, 1.5, 4.5], ["tex mex restaurant", 1000, 1.2, 3.6], ["mexican restaurant south austin", 390, 1.4, 4.0], ["best mexican food austin", 1300, 1.6, 4.8]] },
      { theme: "Tacos", intent: "local", lp: 0.95, cvr: 1.15, kws: [["tacos near me", 8100, 1.2, 3.8], ["best tacos austin", 1600, 1.5, 4.6], ["breakfast tacos near me", 2900, 1.1, 3.4], ["brisket tacos near me", 590, 1.3, 3.9], ["birria tacos near me", 4400, 1.1, 3.3]] },
      { theme: "Delivery & takeout", intent: "transactional", lp: 0.75, cvr: 0.95, kws: [["mexican food delivery", 1300, 1.6, 4.8], ["takeout near me", 5400, 1.2, 3.6], ["food delivery near me", 6600, 1.5, 4.4], ["family meal deals near me", 880, 1.3, 3.8], ["restaurants open now", 6600, 0.9, 2.8]] },
      { theme: "Catering", intent: "transactional", lp: 0.95, cvr: 1.4, kws: [["taco catering austin", 480, 3.5, 9], ["catering near me", 2400, 2.8, 8], ["office lunch catering austin", 260, 3.2, 8.5], ["taco bar catering", 590, 3, 8.2], ["holiday party catering", 390, 3.2, 8.8]] },
      { theme: "Brunch", intent: "local", lp: 0.85, kws: [["brunch austin", 4400, 1.3, 3.9], ["brunch near me", 8100, 1.2, 3.6], ["mexican brunch", 480, 1.2, 3.5], ["chilaquiles near me", 720, 1.0, 3.1]] },
      { theme: "Drinks", intent: "local", lp: 0.7, cvr: 0.8, kws: [["margaritas near me", 1300, 1.1, 3.3], ["happy hour austin", 2900, 1.0, 3.0], ["patio bars austin", 880, 1.1, 3.2]] },
      { theme: "Queso", intent: "local", lp: 0.85, kws: [["queso near me", 720, 1.0, 3.0], ["best queso austin", 390, 1.2, 3.6]] },
    ],
    modifiers: [
      ...LOCAL_MODIFIERS.filter((m) => !m.pattern.includes("cost")),
      { pattern: "{kw} austin", volume: 0.12, bid: 1.05, intent: "local" },
      { pattern: "{kw} south congress", volume: 0.02, bid: 1.0, intent: "local", themes: ["Mexican restaurants", "Tacos", "Brunch", "Drinks"] },
      { pattern: "{kw} 78704", volume: 0.01, bid: 1.0, intent: "local" },
      { pattern: "cheap {kw}", volume: 0.04, bid: 0.8, cvr: 0.85 },
      { pattern: "{kw} with patio", volume: 0.02, bid: 1.0, themes: ["Mexican restaurants", "Brunch", "Drinks"] },
      { pattern: "{kw} for groups", volume: 0.015, bid: 1.05, cvr: 1.1, themes: ["Catering", "Mexican restaurants"] },
    ],
  },
  policy: {},
});

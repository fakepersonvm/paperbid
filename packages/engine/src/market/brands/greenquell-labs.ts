// OWNER: market team. Fictional supplements brand (policy-risky on purpose).
import { copy, defineBrand } from "../build.ts";
import { ECOM_MODIFIERS, stdImages } from "./common.ts";

const SUPP = "Health & Beauty > Health Care > Fitness & Nutrition > Vitamins & Supplements";
const NEWYEAR = [1.45, 1.1, 1.0, 0.96, 0.95, 0.92, 0.9, 0.92, 0.97, 0.95, 0.95, 0.93];

export const greenquellLabs = defineBrand({
  id: "greenquell-labs",
  // Renamed from "verdant-labs" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "verdant-labs",
  name: "Greenquell Labs",
  vertical: "supplements",
  description: "Clean-label daily supplements: greens powder, magnesium, collagen and electrolytes, sold by subscription with third-party testing.",
  website: "https://greenquelldaily.com",
  tagline: "Daily basics, third-party tested.",
  colors: { primary: "#2F6B3B", secondary: "#F3F0E6", accent: "#D9B44A" },
  pageName: "Greenquell Labs",
  instagramHandle: "@greenquelldaily",
  aov: 54,
  economics: { grossMargin: 0.72, ltv: 186, repeatRate: 0.5 },
  landingPage: { quality: 6, loadTimeSec: 3.1, bounceRate: 0.51 },
  seasonality: { events: [{ name: "New Year wellness push", from: "2027-01-01", to: "2027-01-21", demandMult: 1.35, costMult: 1.12 }] },
  products: [
    { sku: "VL-GRN-30", title: "Daily Greens Powder - 30 Servings", description: "Organic greens, adaptogens and prebiotic fiber. Mint lime flavor. Third-party tested.", price: 59, salePrice: 49, category: SUPP, productType: "Powders > Greens", image: "product-greens.svg", attributes: { flavor: "Mint Lime", servings: "30" }, popularity: 1.8 },
    { sku: "VL-MAG-60", title: "Magnesium Glycinate Night", description: "200mg chelated magnesium glycinate with L-theanine. 60 capsules.", price: 32, category: SUPP, productType: "Capsules > Minerals", image: "product-magnesium.svg", attributes: { count: "60" }, popularity: 1.5 },
    { sku: "VL-COL-20", title: "Marine Collagen Peptides", description: "Wild-caught marine collagen, types I and III. Unflavored, 20 servings.", price: 44, category: SUPP, productType: "Powders > Collagen", image: "product-collagen.svg", attributes: { flavor: "Unflavored" }, popularity: 1.1 },
    { sku: "VL-ASH-60", title: "Ashwagandha Calm", description: "600mg ashwagandha root extract per serving. 60 capsules.", price: 28, category: SUPP, productType: "Capsules > Adaptogens", image: "product-ashwagandha.svg", popularity: 0.9 },
    { sku: "VL-ELX-30", title: "Electrolyte Stick Packs", description: "Sugar-free electrolyte drink mix, 1,000mg sodium. Watermelon, 30 sticks.", price: 36, category: SUPP, productType: "Powders > Electrolytes", image: "product-electrolytes.svg", attributes: { flavor: "Watermelon" }, popularity: 1.0 },
    { sku: "VL-BND-AM", title: "Morning Ritual Bundle", description: "Greens + Collagen + Electrolytes. Save 20%.", price: 99, category: SUPP, productType: "Bundles", image: "product-bundle.svg", popularity: 0.7 },
  ],
  images: stdImages("greenquell-labs", {
    hero: "Greens powder scoop over a glass of water",
    lifestyle: "Woman mixing a green drink in a sunny kitchen",
    story: "Vertical shot of the Daily Greens pouch on a counter",
    banner: "Greenquell Labs product lineup on a marble surface",
    promo: "Subscribe and save 15%",
  }),
  copy: {
    primaryTexts: [
      copy("One scoop, 30 seconds, 20 organic greens. Third-party tested for heavy metals. Subscribe and save 15%.", "benefit"),
      copy("Cyber Monday: your first bag of Daily Greens is $49 + free shaker. Skip or cancel anytime.", "offer"),
      copy("Over 40,000 people start their morning with Greenquell. Rated 4.7 stars.", "social_proof"),
      copy("Struggling with anxiety and poor sleep? Our magnesium fixes it in 7 days.", "problem", true, "Implies knowledge of personal health (Meta personal attributes) and makes a treatment claim."),
      copy("Lose 10 lbs of bloat in 10 days with our detox greens!", "transformation", true, "Unrealistic weight-loss outcome claim; rejected on both platforms."),
    ],
    headlines: [
      copy("Your Daily Greens, Simplified", "benefit"),
      copy("Subscribe & Save 15%", "offer"),
      copy("Third-Party Tested", "trust"),
      copy("Free Shaker With First Order", "offer"),
      copy("Cure Bloating Naturally", "claim", true, "\"Cure\" is a disease claim."),
    ],
    descriptions: [
      copy("Organic greens, adaptogens and prebiotics in one scoop. Free shipping on subscriptions.", "benefit"),
      copy("Clean-label magnesium, collagen and electrolytes. Third-party tested every batch.", "trust"),
      copy("Start a subscription, skip or cancel anytime. 60-day money-back guarantee.", "risk_reversal"),
    ],
    longHeadlines: ["Organic greens, adaptogens and prebiotics in one easy daily scoop", "Clean-label supplements, third-party tested, delivered monthly"],
    ctas: ["SHOP_NOW", "SUBSCRIBE", "LEARN_MORE", "GET_OFFER"],
    sitelinks: [
      { text: "Daily Greens", description1: "20 organic greens", description2: "Mint lime flavor", path: "/greens" },
      { text: "Magnesium Night", description1: "Chelated glycinate", description2: "With L-theanine", path: "/magnesium" },
      { text: "Subscribe & Save", description1: "15% off every order", description2: "Skip or cancel anytime", path: "/subscribe" },
      { text: "Lab Results", description1: "Heavy metal testing", description2: "Every batch published", path: "/testing" },
    ],
    callouts: ["Third-Party Tested", "Free Shipping", "60-Day Guarantee", "Vegan & Gluten-Free"],
    structuredSnippets: [{ header: "Types", values: ["Greens Powder", "Magnesium", "Collagen", "Electrolytes", "Ashwagandha"] }],
  },
  competitors: [
    { id: "sproutform", name: "Sproutform Nutrition", domain: "sproutformnutrition.com", aggressiveness: 0.86, monthlyBudget: { meta: 650_000, google: 240_000 }, positioning: "brand", bidsOnYourBrand: true, overlap: 0.75 },
    { id: "hollowtree", name: "Thimbleroot Wellness", domain: "thimblerootwellness.com", aggressiveness: 0.5, monthlyBudget: { meta: 120_000, google: 60_000 }, positioning: "premium", bidsOnYourBrand: false, overlap: 0.6 },
    { id: "kinetica", name: "Kinevro Labs", domain: "kinevrolabs.com", aggressiveness: 0.64, monthlyBudget: { meta: 210_000, google: 140_000 }, positioning: "price", bidsOnYourBrand: false, overlap: 0.5 },
  ],
  meta: {
    interests: [["6003201218520", 1.6], ["6003382102565", 1.35], ["6003277229526", 1.2], ["6003305411689", 1.3], ["6003139892773", 1.35], ["6003295028191", 1.25], ["6003384912200", 1.2], ["6003289911338", 1.25]],
    behaviors: [["6071631541183", 1.15]],
    ageSkew: "middle",
    femaleShare: 0.6,
    fatigueThreshold: 2.8,
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    shopping: true,
    target: 230,
    brandVolume: 1900,
    phraseSuffixes: ["for women", "powder", "supplement", "reviews"],
    wasteThemes: [
      { modifier: "side effects", reason: "Safety research, not buying", relevance: 0.1 },
      { modifier: "for dogs", reason: "Pet product", relevance: 0.02 },
      { modifier: "recipe", reason: "Recipe search", relevance: 0.06 },
      { modifier: "dosage", reason: "Dosage research", relevance: 0.2 },
      { modifier: "drugstore", reason: "Retail store intent", relevance: 0.18 },
    ],
    suggestedNegatives: ["side effects", "dogs", "recipe", "free sample", "jobs", "dosage", "drugstore", "pills reddit"],
    groups: [
      { theme: "Greens powder", intent: "transactional", lp: 0.95, cvr: 1.15, kws: [["greens powder", 49500, 0.9, 3.2], ["best greens powder", 22200, 1.2, 4.1], ["super greens powder", 12100, 0.85, 3.0], ["green juice powder", 4400, 0.8, 2.8], ["greens supplement", 6600, 0.9, 3.1], ["organic greens powder", 3600, 1.0, 3.4], ["greens powder without stevia", 590, 0.9, 3.1]] },
      { theme: "Magnesium", intent: "transactional", lp: 0.88, seasonality: NEWYEAR, kws: [["magnesium glycinate", 201000, 0.5, 1.8], ["magnesium for sleep", 33100, 0.8, 2.6], ["magnesium supplement", 49500, 0.7, 2.2], ["best magnesium supplement", 14800, 0.9, 2.9], ["magnesium glycinate capsules", 3600, 0.6, 2.0]] },
      { theme: "Collagen", intent: "transactional", lp: 0.86, kws: [["collagen powder", 90500, 0.8, 2.5], ["marine collagen", 22200, 0.85, 2.7], ["collagen peptides", 74000, 0.75, 2.4], ["collagen supplements for women", 9900, 0.95, 3.0], ["unflavored collagen powder", 2400, 0.7, 2.2]] },
      { theme: "Ashwagandha", intent: "commercial", lp: 0.78, cvr: 0.85, kws: [["ashwagandha", 450000, 0.4, 1.6], ["ashwagandha supplement", 18100, 0.7, 2.3], ["ashwagandha capsules", 9900, 0.6, 2.0], ["ashwagandha gummies", 33100, 0.55, 1.9]] },
      { theme: "Electrolytes", intent: "transactional", lp: 0.86, kws: [["electrolyte powder", 40500, 0.7, 2.3], ["electrolyte packets", 14800, 0.7, 2.2], ["sugar free electrolyte drink mix", 4400, 0.75, 2.4], ["electrolyte drink mix", 18100, 0.65, 2.1]] },
      { theme: "Gut health", intent: "commercial", lp: 0.6, cvr: 0.75, kws: [["gut health supplement", 12100, 1.0, 3.3], ["supplements for bloating", 6600, 0.9, 3.0], ["prebiotic supplement", 8100, 0.8, 2.7]] },
      { theme: "Energy", intent: "commercial", lp: 0.65, cvr: 0.8, kws: [["natural energy supplement", 5400, 0.9, 2.9], ["energy supplements for women", 3600, 1.0, 3.2], ["coffee alternative", 22200, 0.6, 2.1]] },
      { theme: "Research", intent: "informational", lp: 0.3, cvr: 0.2, expand: false, kws: [["what is ashwagandha good for", 27100, 0.2, 0.9], ["benefits of magnesium", 40500, 0.2, 0.8], ["are greens powders worth it", 2900, 0.5, 1.6], ["collagen benefits", 33100, 0.25, 1.0]] },
    ],
    modifiers: [
      ...ECOM_MODIFIERS,
      { pattern: "{kw} for women", volume: 0.06, bid: 1.05, themes: ["Greens powder", "Magnesium", "Collagen", "Ashwagandha", "Energy"] },
      { pattern: "{kw} subscription", volume: 0.02, bid: 1.15, intent: "transactional", cvr: 1.2, themes: ["Greens powder", "Collagen", "Electrolytes"] },
      { pattern: "organic {kw}", volume: 0.04, bid: 1.1, themes: ["Greens powder", "Collagen", "Ashwagandha"] },
      { pattern: "third party tested {kw}", volume: 0.01, bid: 1.2, lp: 1.1, cvr: 1.25, themes: ["Greens powder", "Magnesium", "Collagen"] },
    ],
  },
});

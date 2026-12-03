// OWNER: market team. Fictional DTC apparel brand.
import { copy, defineBrand } from "../build.ts";
import { ECOM_MODIFIERS, stdImages } from "./common.ts";

const OUTER = "Apparel & Accessories > Clothing > Outerwear > Coats & Jackets";
const TOPS = "Apparel & Accessories > Clothing > Shirts & Tops";
const ACTIVE = "Apparel & Accessories > Clothing > Activewear";
const Q4 = [0.9, 0.7, 0.6, 0.55, 0.45, 0.35, 0.35, 0.5, 0.85, 1.3, 2.0, 2.2];
const RAIN = [0.8, 0.85, 1.15, 1.3, 1.15, 0.9, 0.75, 0.8, 1.0, 1.15, 1.05, 0.95];
const GIFT = [0.3, 0.3, 0.3, 0.3, 0.5, 0.6, 0.3, 0.3, 0.4, 0.8, 2.6, 4.4];

export const northloop = defineBrand({
  id: "northloop",
  name: "Northloop",
  vertical: "dtc_apparel",
  description: "Portland-made outerwear and organic basics built from recycled and organic fabrics. Online only, free returns.",
  website: "https://northloopwear.com",
  tagline: "Weatherproof, Earth-proof.",
  colors: { primary: "#1F3A34", secondary: "#E8E1D3", accent: "#E07A3F" },
  pageName: "Northloop",
  instagramHandle: "@northloopwear",
  timezone: "America/Los_Angeles",
  aov: 86,
  economics: { grossMargin: 0.62, ltv: 168, repeatRate: 0.34 },
  landingPage: { quality: 7, loadTimeSec: 2.6, bounceRate: 0.44 },
  seasonality: { q4Sensitivity: 1 },
  products: [
    { sku: "NL-CRS-W-SAGE", title: "Cascade Rain Shell - Women's", description: "3-layer waterproof shell from recycled nylon. Pit zips, packs into its own pocket.", price: 148, category: OUTER, productType: "Outerwear > Rain Jackets", image: "product-rain-shell-w.svg", attributes: { color: "Sage", gender: "female", size: "XS-XXL" }, popularity: 1.4 },
    { sku: "NL-CRS-M-NAVY", title: "Cascade Rain Shell - Men's", description: "3-layer waterproof shell from recycled nylon. Pit zips, packs into its own pocket.", price: 148, category: OUTER, productType: "Outerwear > Rain Jackets", image: "product-rain-shell-m.svg", attributes: { color: "Navy", gender: "male", size: "S-XXL" }, popularity: 1.2 },
    { sku: "NL-RRP-BLK", title: "Ridgeline Recycled Puffer", description: "Warm, lightweight puffer with 100% recycled fill. Rated to 20F.", price: 189, salePrice: 151, category: OUTER, productType: "Outerwear > Puffer Jackets", image: "product-puffer.svg", attributes: { color: "Black", gender: "unisex" }, popularity: 1.8 },
    { sku: "NL-AFP-OAT", title: "Alder Fleece Pullover", description: "Recycled sherpa fleece quarter-zip with a chest pocket.", price: 98, category: OUTER, productType: "Outerwear > Fleece", image: "product-fleece.svg", attributes: { color: "Oat", gender: "unisex" }, popularity: 1.1 },
    { sku: "NL-OET-WHT", title: "Organic Everyday Tee - White", description: "Heavyweight 100% organic cotton tee. GOTS certified.", price: 34, category: TOPS, productType: "Basics > T-Shirts", image: "product-tee-white.svg", attributes: { color: "White" }, popularity: 1.6, margin: 0.68 },
    { sku: "NL-OET-CLY", title: "Organic Everyday Tee - Clay", description: "Heavyweight 100% organic cotton tee. GOTS certified.", price: 34, category: TOPS, productType: "Basics > T-Shirts", image: "product-tee-clay.svg", attributes: { color: "Clay" }, popularity: 0.9, margin: 0.68 },
    { sku: "NL-OHH-FOR", title: "Organic Heavyweight Hoodie", description: "Brushed organic cotton fleece hoodie with a double-lined hood.", price: 88, category: TOPS, productType: "Basics > Hoodies", image: "product-hoodie.svg", attributes: { color: "Forest" }, popularity: 1.3 },
    { sku: "NL-TJ-CHR", title: "Trailhead Jogger", description: "Stretch organic cotton jogger with zip pockets.", price: 72, category: ACTIVE, productType: "Basics > Joggers", image: "product-jogger.svg", attributes: { color: "Charcoal" }, popularity: 1.0 },
    { sku: "NL-MBL-SLT", title: "Merino Base Layer Crew", description: "Odor-resistant 200gsm merino wool crew for cold days on the trail.", price: 94, category: ACTIVE, productType: "Basics > Base Layers", image: "product-merino.svg", attributes: { color: "Slate" }, popularity: 0.7 },
    { sku: "NL-PDV-RST", title: "Packable Down Vest", description: "Recycled down vest that packs into a pocket.", price: 129, availability: "out_of_stock", category: OUTER, productType: "Outerwear > Vests", image: "product-vest.svg", attributes: { color: "Rust" }, popularity: 0.8 },
  ],
  images: stdImages("northloop", {
    hero: "Hiker in a sage rain shell on a misty ridge",
    lifestyle: "Two friends in puffers drinking coffee outside a cabin",
    story: "Vertical shot of a rain shell beaded with water",
    banner: "Northloop outerwear laid flat on a wooden table",
    promo: "Cyber Week: 20% off outerwear",
  }),
  copy: {
    primaryTexts: [
      copy("Rain shells that survive a Portland winter, made from 38 recycled bottles each. Free returns, always.", "benefit"),
      copy("Cyber Week is on: 20% off every jacket through Sunday. Our Ridgeline Puffer sold out twice last year.", "offer"),
      copy("\"Wore it on a 9-day trek in Patagonia. Bone dry.\" - Maya R., verified buyer", "social_proof"),
      copy("Last call for holiday delivery: order by Dec 17 for free 2-day shipping.", "urgency"),
      copy("Better than Fernwhistle at half the price!", "comparison", true, "Naming a competitor's trademark and unverifiable comparison claims risk disapproval."),
    ],
    headlines: [
      copy("Waterproof. Recycled. Yours.", "benefit"),
      copy("20% Off Outerwear", "offer"),
      copy("The Jacket for Every Forecast", "benefit"),
      copy("Free Returns on Every Order", "risk_reversal"),
      copy("Rated 4.8 by 6,000+ Hikers", "social_proof"),
    ],
    descriptions: [
      copy("Recycled-fabric rain shells and puffers. Free shipping over $75 and free returns.", "benefit"),
      copy("Cyber Week: 20% off jackets and fleece. Made to last, built from recycled materials.", "offer"),
      copy("Organic cotton basics and weatherproof outerwear from Portland, Oregon.", "brand"),
    ],
    longHeadlines: ["Waterproof outerwear made from recycled bottles, with free returns", "Cyber Week: 20% off every Northloop jacket through Sunday"],
    ctas: ["SHOP_NOW", "LEARN_MORE", "GET_OFFER"],
    sitelinks: [
      { text: "Rain Jackets", description1: "Recycled 3-layer shells", description2: "Women's and men's fits", path: "/rain" },
      { text: "Puffers", description1: "Recycled fill, rated to 20F", description2: "Free returns", path: "/puffers" },
      { text: "Organic Basics", description1: "GOTS certified cotton tees", description2: "From $34", path: "/basics" },
      { text: "Cyber Week Sale", description1: "20% off outerwear", description2: "Ends Sunday", path: "/sale" },
    ],
    callouts: ["Free Returns", "Free Shipping Over $75", "Recycled Materials", "Lifetime Repairs"],
    structuredSnippets: [{ header: "Styles", values: ["Rain Shells", "Puffers", "Fleece", "Hoodies", "Joggers"] }],
  },
  competitors: [
    { id: "driftwood-pine", name: "Fernwhistle Supply", domain: "fernwhistlesupply.com", aggressiveness: 0.62, monthlyBudget: { meta: 180_000, google: 95_000 }, positioning: "premium", bidsOnYourBrand: false, overlap: 0.7 },
    { id: "kestrel-outfitters", name: "Corvatch Outfitters", domain: "corvatchoutfitters.com", aggressiveness: 0.82, monthlyBudget: { meta: 420_000, google: 310_000 }, positioning: "price", bidsOnYourBrand: true, overlap: 0.55 },
    { id: "lichenrow", name: "Lichenrow", domain: "lichenrowsupply.com", aggressiveness: 0.45, monthlyBudget: { meta: 60_000, google: 18_000 }, positioning: "brand", bidsOnYourBrand: false, overlap: 0.8 },
  ],
  meta: {
    interests: [["6003101323798", 1.2], ["6100000015838", 1.65], ["6100000007919", 1.5], ["6003402305840", 1.45], ["6003349442622", 1.3], ["6003346592982", 1.12], ["6003298790349", 1.15]],
    behaviors: [["6071631541183", 1.22], ["6002714895372", 1.1]],
    ageSkew: "young_adult",
    femaleShare: 0.6,
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    shopping: true,
    target: 240,
    brandVolume: 2900,
    phraseSuffixes: ["for women", "for men", "sale", "with hood"],
    wasteThemes: [
      { modifier: "kids", reason: "Product not sold (kids sizes)", relevance: 0.12 },
      { modifier: "costume", reason: "Costume shopper", relevance: 0.03 },
      { modifier: "pattern", reason: "Sewing / DIY", relevance: 0.04 },
      { modifier: "near me", reason: "Store visit intent (online-only brand)", relevance: 0.3 },
      { modifier: "how to wash", reason: "Care instructions", relevance: 0.05 },
    ],
    suggestedNegatives: ["free", "kids", "toddler", "costume", "pattern", "used", "ebay", "jobs", "how to"],
    groups: [
      { theme: "Rain jackets", intent: "transactional", lp: 0.95, cvr: 1.1, seasonality: RAIN, kws: [["rain jacket", 74000, 0.62, 2.1], ["womens rain jacket", 40500, 0.7, 2.4], ["mens rain jacket", 33100, 0.68, 2.3], ["waterproof jacket", 27100, 0.66, 2.2], ["packable rain jacket", 6600, 0.7, 2.1], ["lightweight rain jacket", 8100, 0.65, 2.05], ["rain shell", 3600, 0.6, 1.9], ["hiking rain jacket", 4400, 0.72, 2.3]] },
      { theme: "Puffer jackets", intent: "transactional", lp: 0.92, cvr: 1.05, seasonality: Q4, kws: [["puffer jacket", 165000, 0.55, 1.9], ["womens puffer jacket", 60500, 0.6, 2.1], ["mens puffer jacket", 49500, 0.62, 2.2], ["recycled down jacket", 1300, 0.9, 2.8], ["long puffer coat", 33100, 0.58, 1.9], ["lightweight puffer jacket", 9900, 0.64, 2.0], ["winter jacket", 135000, 0.6, 2.2]] },
      { theme: "Fleece", intent: "transactional", lp: 0.88, seasonality: Q4, kws: [["fleece jacket", 49500, 0.5, 1.6], ["womens fleece jacket", 22200, 0.55, 1.75], ["sherpa fleece pullover", 8100, 0.52, 1.6], ["quarter zip fleece", 12100, 0.5, 1.5], ["recycled fleece jacket", 880, 0.8, 2.4]] },
      { theme: "Organic basics", intent: "transactional", lp: 0.86, kws: [["organic cotton t shirt", 9900, 0.7, 2.4], ["organic cotton hoodie", 4400, 0.75, 2.5], ["sustainable t shirts", 3600, 0.8, 2.6], ["heavyweight t shirt", 22200, 0.45, 1.5], ["plain white t shirt", 18100, 0.4, 1.3], ["merino wool t shirt", 6600, 0.75, 2.4], ["organic cotton sweatshirt", 2900, 0.7, 2.3]] },
      { theme: "Sustainable clothing", intent: "commercial", lp: 0.8, cvr: 0.85, kws: [["sustainable clothing brands", 27100, 0.9, 3.1], ["ethical clothing", 8100, 0.85, 2.9], ["eco friendly clothing", 6600, 0.85, 2.8], ["recycled clothing", 2400, 0.8, 2.6], ["sustainable fashion", 22200, 0.6, 2.1], ["sustainable outdoor clothing", 1600, 0.95, 3.2]] },
      { theme: "Joggers", intent: "transactional", lp: 0.75, cvr: 0.85, kws: [["joggers", 90500, 0.45, 1.5], ["womens joggers", 40500, 0.5, 1.6], ["mens joggers", 33100, 0.5, 1.6], ["organic cotton sweatpants", 2900, 0.7, 2.2], ["hiking joggers", 1900, 0.6, 1.9]] },
      { theme: "Base layers", intent: "transactional", lp: 0.82, seasonality: Q4, kws: [["merino base layer", 12100, 0.7, 2.3], ["base layer shirt", 8100, 0.6, 2.0], ["thermal base layer", 9900, 0.55, 1.9]] },
      // Generic one-word category searches ("jackets", "coats"): huge volume, browsing intent, mixed
      // brands and price points, so they convert well below product-specific searches. Head terms
      // routinely convert at a fraction of long-tail rates (WordStream / LocaliQ search benchmarks).
      { theme: "Generic outerwear", intent: "commercial", lp: 0.55, cvr: 0.35, expand: false, kws: [["jackets", 246000, 0.42, 1.5], ["coats", 201000, 0.45, 1.6], ["outerwear", 33100, 0.5, 1.7], ["winter coat", 165000, 0.5, 1.8], ["fleece", 40500, 0.35, 1.2]] },
      { theme: "Gifts", intent: "commercial", lp: 0.7, cvr: 0.9, seasonality: GIFT, expand: false, kws: [["gifts for hikers", 8100, 0.85, 2.7], ["outdoor gifts for him", 4400, 0.9, 2.8], ["gifts for outdoorsy women", 2400, 0.85, 2.6], ["sustainable gifts", 5400, 0.8, 2.5]] },
    ],
    modifiers: [
      ...ECOM_MODIFIERS,
      { pattern: "{kw} with hood", volume: 0.05, bid: 1.0, themes: ["Rain jackets", "Puffer jackets", "Fleece"] },
      { pattern: "{kw} plus size", volume: 0.03, bid: 0.95, themes: ["Rain jackets", "Puffer jackets", "Organic basics", "Joggers"] },
      { pattern: "sustainable {kw}", volume: 0.03, bid: 1.15, lp: 1.1, cvr: 1.2, themes: ["Rain jackets", "Puffer jackets", "Fleece", "Joggers"] },
      { pattern: "{kw} black", volume: 0.04, bid: 0.95, themes: ["Rain jackets", "Puffer jackets", "Fleece", "Joggers", "Organic basics"] },
      { pattern: "{kw} for christmas", volume: 0.2, bid: 1.1, themes: ["Gifts"] },
      { pattern: "best {kw}", volume: 0.15, bid: 1.05, intent: "commercial", themes: ["Gifts"] },
    ],
  },
});

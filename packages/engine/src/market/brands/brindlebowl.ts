// OWNER: market team. Fictional fresh dog food subscription.
import { copy, defineBrand } from "../build.ts";
import { ECOM_MODIFIERS, stdImages } from "./common.ts";

const DOGFOOD = "Animals & Pet Supplies > Pet Supplies > Dog Supplies > Dog Food";
const TREATS = "Animals & Pet Supplies > Pet Supplies > Dog Supplies > Dog Treats";

export const brindlebowl = defineBrand({
  id: "brindlebowl",
  // Renamed from "hearth-hound" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "hearth-hound",
  name: "Brindlebowl",
  vertical: "pet_subscription",
  description: "Fresh, human-grade dog food cooked in small batches, portioned to your dog's needs and delivered frozen every 2-4 weeks.",
  website: "https://brindlebowlkitchen.com",
  tagline: "Real food for your best friend.",
  colors: { primary: "#7A4E2D", secondary: "#FBF3E4", accent: "#4C8C6A" },
  pageName: "Brindlebowl",
  instagramHandle: "@brindlebowlkitchen",
  aov: 69,
  economics: { grossMargin: 0.45, ltv: 560, repeatRate: 0.64 },
  landingPage: { quality: 8, loadTimeSec: 2.4, bounceRate: 0.4 },
  seasonality: { events: [{ name: "New puppy season (holiday adoptions)", from: "2026-12-20", to: "2027-01-15", demandMult: 1.2, costMult: 1.0 }] },
  products: [
    { sku: "HH-CHK-7", title: "Fresh Chicken & Rice Recipe (7-day pack)", description: "Human-grade chicken, rice, carrots and spinach. Gently cooked, frozen fresh.", price: 69, category: DOGFOOD, productType: "Fresh Food > Chicken", image: "product-chicken.svg", attributes: { protein: "Chicken" }, popularity: 1.6 },
    { sku: "HH-TRK-7", title: "Fresh Turkey & Sweet Potato Recipe (7-day pack)", description: "Lean turkey with sweet potato and kale. Great for sensitive stomachs.", price: 69, category: DOGFOOD, productType: "Fresh Food > Turkey", image: "product-turkey.svg", attributes: { protein: "Turkey" }, popularity: 1.2 },
    { sku: "HH-BEEF-7", title: "Fresh Beef & Lentil Recipe (7-day pack)", description: "Grass-fed beef, lentils and pumpkin.", price: 74, category: DOGFOOD, productType: "Fresh Food > Beef", image: "product-beef.svg", attributes: { protein: "Beef" }, popularity: 1.0 },
    { sku: "HH-STARTER", title: "Starter Box - 50% Off", description: "Two weeks of fresh food to try. Subscription renews at full price; skip or cancel anytime.", price: 78, salePrice: 39, category: DOGFOOD, productType: "Starter Boxes", image: "product-starter-box.svg", popularity: 2.0 },
    { sku: "HH-JOINT", title: "Joint Support Chews", description: "Glucosamine and green-lipped mussel chews. 60 count.", price: 32, category: TREATS, productType: "Supplements", image: "product-joint-chews.svg", popularity: 0.6 },
    { sku: "HH-TREATS", title: "Single-Ingredient Training Treats", description: "Freeze-dried chicken breast bites.", price: 14, category: TREATS, productType: "Treats", image: "product-treats.svg", popularity: 0.9, margin: 0.55 },
  ],
  images: stdImages("brindlebowl", {
    hero: "Golden retriever looking up at a bowl of fresh food",
    lifestyle: "Owner portioning fresh food in a bright kitchen",
    story: "Vertical: unboxing the frozen delivery box",
    banner: "Three recipe packs on a wooden counter",
    promo: "50% off your first box",
  }),
  copy: {
    primaryTexts: [
      copy("Real chicken, real veggies, nothing you can't pronounce. Fresh dog food portioned for your dog and delivered to your door.", "benefit"),
      copy("Cyber Monday: 50% off your first box plus free shipping. Skip or cancel anytime.", "offer"),
      copy("\"Our picky beagle licks the bowl clean now.\" - Dana P., subscriber since 2024", "social_proof"),
      copy("Cures allergies and adds years to your dog's life!", "claim", true, "Health/cure claims need substantiation; likely rejected."),
    ],
    headlines: [
      copy("50% Off Your First Box", "offer"),
      copy("Fresh Food Portioned for You", "benefit"),
      copy("Human-Grade Ingredients", "trust"),
      copy("Skip or Cancel Anytime", "risk_reversal"),
    ],
    descriptions: [
      copy("Gently cooked, human-grade dog food delivered frozen every 2-4 weeks. Free shipping.", "benefit"),
      copy("Take the 2-minute quiz and get a plan built for your dog's age, weight and activity.", "cta"),
    ],
    longHeadlines: ["Fresh, human-grade dog food portioned for your dog. 50% off your first box.", "Real food for your best friend, delivered to your door"],
    ctas: ["GET_OFFER", "SHOP_NOW", "SUBSCRIBE", "LEARN_MORE"],
    sitelinks: [
      { text: "Take the Quiz", description1: "2 minutes", description2: "Plan built for your dog", path: "/quiz" },
      { text: "Recipes", description1: "Chicken, turkey, beef", description2: "Vet-formulated", path: "/recipes" },
      { text: "Starter Box", description1: "50% off two weeks", description2: "Free shipping", path: "/starter" },
    ],
    callouts: ["Human-Grade", "Free Shipping", "Skip or Cancel Anytime", "Vet-Formulated"],
    structuredSnippets: [{ header: "Types", values: ["Chicken", "Turkey", "Beef", "Treats", "Joint Chews"] }],
  },
  competitors: [
    { id: "chowquill", name: "Chowquill", domain: "chowquillpets.com", aggressiveness: 0.75, monthlyBudget: { meta: 1_200_000, google: 400_000 }, positioning: "brand", bidsOnYourBrand: false, overlap: 0.8 },
    { id: "pawsome-kitchen", name: "Pawtrundle Kitchen", domain: "pawtrundlekitchen.co", aggressiveness: 0.86, monthlyBudget: { meta: 500_000, google: 220_000 }, positioning: "price", bidsOnYourBrand: true, overlap: 0.75 },
    { id: "rover-bowl", name: "Bowlbriar Co", domain: "bowlbriarco.com", aggressiveness: 0.5, monthlyBudget: { meta: 90_000, google: 40_000 }, positioning: "premium", bidsOnYourBrand: false, overlap: 0.6 },
  ],
  meta: {
    interests: [["6003332344237", 1.35], ["6003289950219", 1.65], ["6003104538742", 1.35], ["6003152218837", 1.3], ["6003295028191", 1.15], ["6003506288711", 1.25]],
    behaviors: [["6071631541183", 1.2]],
    ageSkew: "middle",
    femaleShare: 0.64,
    countries: ["US"],
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    shopping: true,
    target: 220,
    brandVolume: 1600,
    phraseSuffixes: ["delivery", "subscription", "for small dogs", "reviews"],
    wasteThemes: [
      { modifier: "recipe", reason: "Homemade recipe", relevance: 0.05 },
      { modifier: "for cats", reason: "Cat owner", relevance: 0.03 },
      { modifier: "recall", reason: "Safety news", relevance: 0.05 },
      { modifier: "near me", reason: "Store visit (online-only)", relevance: 0.3 },
      { modifier: "wholesale", reason: "Bulk / reseller", relevance: 0.1 },
    ],
    suggestedNegatives: ["recipe", "homemade", "cat", "recall", "jobs", "wholesale", "diy", "near me"],
    groups: [
      { theme: "Fresh dog food", intent: "transactional", lp: 0.97, cvr: 1.2, kws: [["fresh dog food", 49500, 1.6, 5.2], ["fresh dog food delivery", 9900, 2.2, 6.4], ["human grade dog food", 14800, 1.4, 4.6], ["dog food subscription", 6600, 2, 6], ["fresh dog food brands", 4400, 1.9, 5.8], ["frozen fresh dog food", 1600, 1.5, 4.8]] },
      { theme: "Healthy dog food", intent: "commercial", lp: 0.82, kws: [["best dog food", 74000, 1.3, 4.2], ["healthy dog food", 9900, 1.2, 3.9], ["natural dog food", 6600, 1.1, 3.6], ["vet recommended dog food", 8100, 1.3, 4.1]] },
      { theme: "Dog needs", intent: "commercial", lp: 0.8, cvr: 0.95, kws: [["dog food for sensitive stomach", 22200, 1.2, 3.8], ["dog food for picky eaters", 9900, 1.1, 3.5], ["senior dog food", 18100, 1.0, 3.3], ["puppy food", 49500, 0.9, 3.2], ["dog food for allergies", 14800, 1.2, 3.8], ["weight management dog food", 4400, 1.0, 3.2]] },
      { theme: "Dog food types", intent: "commercial", lp: 0.55, cvr: 0.6, kws: [["grain free dog food", 40500, 0.9, 3], ["raw dog food", 27100, 1.0, 3.2], ["wet dog food", 33100, 0.7, 2.5], ["dog food delivery", 12100, 1.6, 4.8]] },
      { theme: "Treats & supplements", intent: "transactional", lp: 0.7, cvr: 0.8, kws: [["dog treats", 60500, 0.7, 2.4], ["joint supplement for dogs", 14800, 1.1, 3.4], ["freeze dried dog treats", 6600, 0.8, 2.6], ["training treats for dogs", 5400, 0.7, 2.3]] },
      { theme: "Homemade food", intent: "informational", lp: 0.3, cvr: 0.25, expand: false, kws: [["homemade dog food", 33100, 0.6, 2.0], ["what can dogs eat", 22200, 0.3, 1.0], ["how much should i feed my dog", 14800, 0.4, 1.4]] },
    ],
    modifiers: [
      ...ECOM_MODIFIERS.filter((m) => !m.pattern.includes("brands")),
      { pattern: "{kw} for small dogs", volume: 0.06, bid: 1.0, themes: ["Fresh dog food", "Healthy dog food", "Dog needs", "Dog food types"] },
      { pattern: "{kw} for large breeds", volume: 0.04, bid: 1.0, themes: ["Fresh dog food", "Healthy dog food", "Dog needs", "Dog food types"] },
      { pattern: "{kw} subscription", volume: 0.025, bid: 1.15, cvr: 1.25, themes: ["Healthy dog food", "Dog food types", "Treats & supplements"] },
      { pattern: "{kw} delivered", volume: 0.03, bid: 1.15, cvr: 1.2, themes: ["Healthy dog food", "Dog needs", "Dog food types"] },
      { pattern: "{kw} chicken", volume: 0.04, bid: 0.95, themes: ["Fresh dog food", "Dog needs"] },
    ],
  },
});

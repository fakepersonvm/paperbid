// OWNER: market team. Fictional fitness mobile app (installs, trials, subscriptions).
import { copy, defineBrand } from "../build.ts";
import { stdImages } from "./common.ts";

const APP = "Software > Computer Software > Mobile Apps";
const RACE = [1.3, 1.15, 1.2, 1.1, 1.0, 0.9, 0.85, 0.95, 1.05, 0.95, 0.8, 0.75];

export const tempowyn = defineBrand({
  id: "tempowyn",
  // Renamed from "pacepal" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "pacepal",
  name: "Tempowyn",
  vertical: "mobile_app",
  description: "Audio-coached running app for iOS and Android: couch-to-5K, half and full marathon plans that adapt to your pace. Free with a Premium subscription.",
  website: "https://tempowyncoach.app",
  tagline: "Your coach, in your ears.",
  colors: { primary: "#FF5A36", secondary: "#141821", accent: "#3DDC97" },
  pageName: "Tempowyn",
  instagramHandle: "@tempowyncoach",
  aov: 59.99,
  economics: { grossMargin: 0.7, ltv: 96, repeatRate: 0.42, leadToCustomerRate: 0.088, leadValue: 4.2 },
  landingPage: { quality: 7, loadTimeSec: 1.6, bounceRate: 0.35 },
  seasonality: {
    events: [
      { name: "New Year resolution downloads", from: "2027-01-01", to: "2027-01-14", demandMult: 1.6, costMult: 1.15 },
      { name: "Spring race training season", from: "2027-03-01", to: "2027-04-15", demandMult: 1.15, costMult: 1.0 },
    ],
  },
  products: [
    { sku: "PP-PREM-YR", title: "Tempowyn Premium (Annual)", description: "All plans, audio coaching and pace insights. 7-day free trial, then $59.99/year.", price: 59.99, category: APP, productType: "Subscriptions", image: "product-premium.svg", attributes: { trial: "7 days" }, popularity: 1.6, gtin: false },
    { sku: "PP-PREM-MO", title: "Tempowyn Premium (Monthly)", description: "All plans and coaching, billed monthly.", price: 9.99, category: APP, productType: "Subscriptions", image: "product-monthly.svg", popularity: 0.8, gtin: false },
    { sku: "PP-LIFETIME", title: "Tempowyn Lifetime", description: "One-time purchase, every plan forever.", price: 199, category: APP, productType: "Subscriptions", image: "product-lifetime.svg", popularity: 0.2, gtin: false },
  ],
  images: stdImages("tempowyn", {
    hero: "Phone showing a 5K plan with pace graph",
    lifestyle: "Runner at sunrise with earbuds and a phone armband",
    story: "Vertical app screen recording style: Week 1, Run 1",
    banner: "Tempowyn app screens: plan, live coaching, progress",
    promo: "Try Premium free for 7 days",
  }),
  copy: {
    primaryTexts: [
      copy("Never run before? Tempowyn's coach talks you from couch to 5K in 8 weeks, 3 runs a week, 30 minutes each.", "benefit"),
      copy("Training for a half? Plans adapt to your real pace after every run. Try Premium free for 7 days.", "offer"),
      copy("4.8 stars from 90,000+ runners on the App Store.", "social_proof"),
      copy("Burn belly fat fast and get shredded in 7 days!", "transformation", true, "Unrealistic outcome + body image; weight-loss claims need 18+ targeting and are often rejected."),
    ],
    headlines: [
      copy("Couch to 5K in 8 Weeks", "benefit"),
      copy("Try Premium Free for 7 Days", "offer"),
      copy("Your Coach, in Your Ears", "brand"),
      copy("Plans That Adapt to You", "benefit"),
    ],
    descriptions: [
      copy("Audio-coached running plans for every level. Free to download on iOS and Android.", "benefit"),
      copy("Couch to 5K, 10K, half and full marathon plans that adapt to your pace.", "benefit"),
    ],
    longHeadlines: ["Audio-coached running plans that adapt to your pace. Free to download.", "Go from couch to 5K in 8 weeks with a coach in your ears"],
    ctas: ["INSTALL_MOBILE_APP", "DOWNLOAD", "USE_APP", "LEARN_MORE"],
    sitelinks: [
      { text: "Couch to 5K", description1: "8-week beginner plan", description2: "3 runs a week", path: "/c25k" },
      { text: "Half Marathon", description1: "12-week adaptive plan", description2: "All levels", path: "/half" },
      { text: "Premium", description1: "7-day free trial", description2: "$59.99/year after", path: "/premium" },
    ],
    callouts: ["Free to Download", "Audio Coaching", "Works Offline", "Apple Watch & Wear OS"],
    structuredSnippets: [{ header: "Types", values: ["Couch to 5K", "10K", "Half Marathon", "Marathon", "Intervals"] }],
  },
  competitors: [
    { id: "gaitlark", name: "Gaitlark", domain: "gaitlarkrun.app", aggressiveness: 0.8, monthlyBudget: { meta: 900_000, google: 350_000 }, positioning: "brand", bidsOnYourBrand: true, overlap: 0.75 },
    { id: "tempo-trails", name: "Pacequill", domain: "pacequill.app", aggressiveness: 0.55, monthlyBudget: { meta: 150_000, google: 60_000 }, positioning: "premium", bidsOnYourBrand: false, overlap: 0.6 },
    { id: "runloop", name: "Runvessa", domain: "runvessa.app", aggressiveness: 0.62, monthlyBudget: { meta: 260_000, google: 90_000 }, positioning: "price", bidsOnYourBrand: false, overlap: 0.65 },
  ],
  meta: {
    interests: [["6003648059946", 1.75], ["6003277229526", 1.3], ["6003107699532", 1.9], ["6003107354532", 1.9], ["6100000063352", 1.15], ["6003300187561", 1.35], ["6003156093471", 1.15], ["6003176678152", 1.05]],
    behaviors: [["6100000071271", 1.1], ["6004385895772", 0.95], ["6004386044572", 1.1]],
    ageSkew: "young_adult",
    femaleShare: 0.52,
    countries: ["US", "CA", "GB", "AU"],
    app: { storeUrlIos: "https://apps.apple.com/us/app/tempowyn-running-coach/id6450000001", storeUrlAndroid: "https://play.google.com/store/apps/details?id=app.tempowyn.run", clickToInstallRate: 0.28, cpiBaseline: 3.4 },
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    target: 170,
    brandVolume: 1300,
    phraseSuffixes: ["app", "for beginners", "free", "iphone"],
    wasteThemes: [
      { modifier: "watch", reason: "Hardware shopper (wearables)", relevance: 0.15 },
      { modifier: "shoes", reason: "Shoe shopper", relevance: 0.06 },
      { modifier: "treadmill", reason: "Equipment shopper", relevance: 0.18 },
      { modifier: "printable", reason: "Printable plan seeker", relevance: 0.1 },
      { modifier: "near me", reason: "Local running club / race search", relevance: 0.08 },
    ],
    suggestedNegatives: ["shoes", "watch", "treadmill", "printable", "pdf", "near me", "jobs", "store"],
    groups: [
      { theme: "Running apps", intent: "transactional", lp: 0.95, cvr: 1.2, kws: [["running app", 14800, 1.1, 3.4], ["best running app", 6600, 1.3, 3.9], ["run tracker", 8100, 0.9, 2.8], ["running tracker app", 2400, 1.0, 3.1], ["running coach app", 1600, 1.4, 4.0], ["running app for beginners", 1300, 1.2, 3.6], ["free running app", 2900, 0.8, 2.6]] },
      { theme: "Couch to 5K", intent: "commercial", lp: 0.95, cvr: 1.15, seasonality: RACE, kws: [["couch to 5k app", 9900, 1.2, 3.6], ["couch to 5k", 40500, 0.8, 2.6], ["5k training plan", 12100, 0.9, 2.8], ["beginner running plan", 3600, 0.9, 2.7]] },
      { theme: "Race training", intent: "commercial", lp: 0.82, cvr: 0.9, seasonality: RACE, kws: [["marathon training plan", 40500, 0.8, 2.6], ["half marathon training plan", 33100, 0.8, 2.5], ["10k training plan", 9900, 0.7, 2.3], ["marathon training app", 1300, 1.2, 3.5], ["sub 2 hour half marathon plan", 480, 0.7, 2.2]] },
      { theme: "Workouts", intent: "commercial", lp: 0.72, cvr: 0.8, kws: [["interval running app", 590, 1.0, 3.0], ["audio guided runs", 390, 1.1, 3.2], ["running workouts", 6600, 0.6, 2.0], ["tempo run", 4400, 0.5, 1.7]] },
      { theme: "Running tips", intent: "informational", lp: 0.45, cvr: 0.35, expand: false, kws: [["how to start running", 8100, 0.6, 2.0], ["pace calculator", 49500, 0.3, 1.2], ["how to run faster", 6600, 0.5, 1.6], ["running for weight loss", 4400, 0.9, 2.7]] },
    ],
    modifiers: [
      { pattern: "{kw} for iphone", volume: 0.06, bid: 1.05, themes: ["Running apps", "Couch to 5K"] },
      { pattern: "{kw} for android", volume: 0.04, bid: 1.0, themes: ["Running apps", "Couch to 5K"] },
      { pattern: "best {kw}", volume: 0.1, bid: 1.05, intent: "commercial" },
      { pattern: "free {kw}", volume: 0.12, bid: 0.85, cvr: 0.9, lp: 0.9 },
      { pattern: "{kw} for beginners", volume: 0.08, bid: 1.0, themes: ["Race training", "Workouts", "Couch to 5K"] },
      { pattern: "{kw} with audio coaching", volume: 0.01, bid: 1.15, lp: 1.1, cvr: 1.3, themes: ["Running apps", "Race training"] },
      { pattern: "{kw} 12 weeks", volume: 0.05, bid: 0.9, themes: ["Race training"] },
      { pattern: "{kw} for apple watch", volume: 0.03, bid: 1.05, themes: ["Running apps", "Couch to 5K", "Race training"] },
      { pattern: "top {kw}", volume: 0.04, bid: 1.0, intent: "commercial" },
      { pattern: "{kw} 2027", volume: 0.03, bid: 1.0 },
      { pattern: "{kw} with gps", volume: 0.03, bid: 1.0, themes: ["Running apps", "Workouts"] },
      { pattern: "{kw} for women", volume: 0.04, bid: 1.0 },
      { pattern: "{kw} free trial", volume: 0.015, bid: 1.1, cvr: 1.2, themes: ["Running apps", "Couch to 5K"] },
      { pattern: "{kw} app", volume: 0.08, bid: 1.15, intent: "transactional", lp: 1.1, cvr: 1.25, themes: ["Race training", "Workouts", "Couch to 5K"] },
    ],
  },
});

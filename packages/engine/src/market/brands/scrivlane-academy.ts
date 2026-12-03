// OWNER: market team. Fictional online course creator (webinar funnel, income-claim policy risk).
import { copy, defineBrand } from "../build.ts";
import { stdImages } from "./common.ts";

const EDU = "Media > Educational Courses";

export const scrivlaneAcademy = defineBrand({
  id: "scrivlane-academy",
  // Renamed from "inkwell-academy" (2026-12); the old id still seeds hash-derived values (GTINs, keyword volumes) so worlds stay unchanged.
  hashKey: "inkwell-academy",
  name: "Scrivlane Academy",
  vertical: "online_course",
  description: "Online freelance copywriting course: an 8-week cohort program with live feedback, a portfolio project and a free masterclass funnel.",
  website: "https://scrivlaneacademy.co",
  tagline: "Learn to write words that sell.",
  colors: { primary: "#2B2D42", secondary: "#FDF6EC", accent: "#EF8354" },
  pageName: "Scrivlane Academy",
  instagramHandle: "@scrivlane.academy",
  aov: 497,
  economics: { grossMargin: 0.9, ltv: 640, repeatRate: 0.12, leadToCustomerRate: 0.05, leadValue: 24 },
  landingPage: { quality: 7, loadTimeSec: 2.2, bounceRate: 0.46 },
  seasonality: { events: [{ name: "New Year career reset", from: "2027-01-01", to: "2027-01-31", demandMult: 1.3, costMult: 1.05 }] },
  products: [
    { sku: "INK-ACCEL", title: "Copywriting Accelerator (8 weeks)", description: "Cohort course with weekly live critiques, templates and a portfolio project.", price: 497, category: EDU, productType: "Courses", image: "product-accelerator.svg", popularity: 1.4, gtin: false },
    { sku: "INK-ACCEL-COACH", title: "Accelerator + 1:1 Coaching", description: "Everything in Accelerator plus four 1:1 coaching calls.", price: 1297, category: EDU, productType: "Courses", image: "product-coaching.svg", popularity: 0.4, gtin: false },
    { sku: "INK-MASTERCLASS", title: "Free Masterclass: Your First Copywriting Client", description: "60-minute free training. The top of the funnel.", price: 0, category: EDU, productType: "Lead magnets", image: "product-masterclass.svg", popularity: 2.0, gtin: false },
    { sku: "INK-SWIPE", title: "Swipe File Toolkit", description: "200 annotated ads, emails and landing pages.", price: 47, category: EDU, productType: "Digital products", image: "product-swipe-file.svg", popularity: 0.8, gtin: false },
  ],
  images: stdImages("scrivlane-academy", {
    hero: "Notebook and laptop with marked-up sales copy",
    lifestyle: "Student writing at a cafe window",
    story: "Vertical: \"Free masterclass: land your first client\"",
    banner: "Scrivlane Academy cohort on a video call",
    promo: "Free 60-minute masterclass",
  }),
  copy: {
    primaryTexts: [
      copy("Want to write for a living? Our free 60-minute masterclass shows how beginners land their first copywriting client, step by step.", "benefit"),
      copy("Join 3,000+ students. Live feedback on your writing every week, plus a portfolio piece you can show clients.", "social_proof"),
      copy("Quit your job and make $10k/month writing from your laptop!", "income_claim", true, "Income claims are treated as unrealistic outcomes / get-rich-quick."),
      copy("Broke and tired of your 9-5?", "personal_attribute", true, "Asserts the viewer's financial status (personal attributes policy)."),
    ],
    headlines: [
      copy("Free Copywriting Masterclass", "offer"),
      copy("Learn Copywriting in 8 Weeks", "benefit"),
      copy("Live Feedback Every Week", "benefit"),
      copy("Land Your First Client", "outcome"),
    ],
    descriptions: [
      copy("Beginner-friendly copywriting course with weekly live critiques and a portfolio project.", "benefit"),
      copy("Watch the free masterclass, then join the next 8-week cohort. Enrollment closes Friday.", "urgency"),
    ],
    longHeadlines: ["Free masterclass: how beginners land their first copywriting client", "An 8-week copywriting course with live feedback on your writing"],
    ctas: ["SIGN_UP", "LEARN_MORE", "REGISTER_NOW", "WATCH_MORE"],
    sitelinks: [
      { text: "Free Masterclass", description1: "60 minutes, on demand", description2: "No credit card needed", path: "/masterclass" },
      { text: "Curriculum", description1: "8 weeks, 24 lessons", description2: "Live weekly critiques", path: "/curriculum" },
      { text: "Student Work", description1: "Real portfolios", description2: "Before and after edits", path: "/students" },
    ],
    callouts: ["Live Weekly Feedback", "Portfolio Project", "Lifetime Access", "14-Day Refund Policy"],
    structuredSnippets: [{ header: "Courses", values: ["Copywriting Accelerator", "Email Copy", "Landing Pages", "Swipe File"] }],
  },
  competitors: [
    { id: "wordsmith-collective", name: "Wordwhittle Collective", domain: "wordwhittle.io", aggressiveness: 0.7, monthlyBudget: { meta: 140_000, google: 40_000 }, positioning: "brand", bidsOnYourBrand: false, overlap: 0.75 },
    { id: "copy-forge", name: "Copyquarry", domain: "copyquarry.com", aggressiveness: 0.6, monthlyBudget: { meta: 80_000, google: 25_000 }, positioning: "premium", bidsOnYourBrand: true, overlap: 0.7 },
    { id: "penstroke", name: "Penstroke School", domain: "penstrokeschool.com", aggressiveness: 0.5, monthlyBudget: { meta: 35_000, google: 12_000 }, positioning: "price", bidsOnYourBrand: false, overlap: 0.6 },
  ],
  meta: {
    interests: [["6003384248807", 1.4], ["6003179505328", 1.6], ["6003020385311", 1.95], ["6003371567474", 1.25], ["6003289906637", 1.35], ["6003349175527", 1.3], ["6100000055433", 1.2]],
    behaviors: [["6015235495383", 1.1]],
    ageSkew: "young_adult",
    femaleShare: 0.58,
    countries: ["US", "CA", "GB", "AU"],
  },
  google: {
    locationCode: 2840,
    locationName: "United States",
    target: 160,
    brandVolume: 320,
    phraseSuffixes: ["online", "for beginners", "course", "certification"],
    wasteThemes: [
      { modifier: "free pdf", reason: "Free material seeker", relevance: 0.05 },
      { modifier: "remote jobs", reason: "Job seeker", relevance: 0.03 },
      { modifier: "ai", reason: "AI writing tool seeker", relevance: 0.2 },
      { modifier: "generator", reason: "Tool seeker", relevance: 0.04 },
      { modifier: "examples", reason: "Informational", relevance: 0.18 },
    ],
    suggestedNegatives: ["jobs", "salary", "free pdf", "generator", "ai tool", "examples", "definition", "internship"],
    groups: [
      { theme: "Copywriting courses", intent: "commercial", lp: 0.96, cvr: 1.2, kws: [["copywriting course", 4400, 3.2, 9], ["online copywriting course", 1300, 3.4, 9.5], ["best copywriting course", 1000, 3.8, 10.5], ["learn copywriting", 2400, 2.6, 7.5], ["copywriting certification", 1600, 3, 8], ["copywriting for beginners", 2900, 2.2, 6.4], ["email copywriting course", 480, 3.2, 9]] },
      { theme: "Become a copywriter", intent: "commercial", lp: 0.85, kws: [["how to become a copywriter", 9900, 1.5, 5], ["freelance copywriting", 4400, 2, 6], ["how to get copywriting clients", 1300, 2.4, 7], ["copywriter portfolio", 1900, 1.6, 4.8]] },
      { theme: "Freelancing", intent: "commercial", lp: 0.6, cvr: 0.7, kws: [["freelance writing", 9900, 1.5, 4], ["how to start freelancing", 5400, 1.4, 4.2], ["freelance writing for beginners", 1900, 1.6, 4.6], ["make money writing", 2900, 1.8, 5.2]] },
      { theme: "Writing courses", intent: "commercial", lp: 0.68, cvr: 0.75, kws: [["content writing course", 1900, 2.4, 6.6], ["online writing course", 2400, 2, 5.8], ["marketing writing course", 390, 2.8, 7.4]] },
      { theme: "Side hustles", intent: "informational", lp: 0.25, cvr: 0.2, expand: false, kws: [["side hustle ideas", 49500, 1.2, 3.4], ["work from home jobs", 90500, 1.4, 4.0], ["copywriter jobs", 18100, 1.0, 3.2], ["copywriting examples", 6600, 0.6, 2.0]] },
    ],
    modifiers: [
      { pattern: "best {kw}", volume: 0.1, bid: 1.08, intent: "commercial", themes: ["Become a copywriter", "Freelancing", "Writing courses"] },
      { pattern: "{kw} online", volume: 0.06, bid: 1.05 },
      { pattern: "free {kw}", volume: 0.12, bid: 0.7, lp: 0.8, cvr: 0.9 },
      { pattern: "{kw} for beginners", volume: 0.08, bid: 1.0, themes: ["Copywriting courses", "Freelancing", "Writing courses"] },
      { pattern: "{kw} with certificate", volume: 0.03, bid: 1.1, themes: ["Copywriting courses", "Writing courses"] },
      { pattern: "{kw} reddit", volume: 0.04, bid: 0.7, lp: 0.5, cvr: 0.4 },
      { pattern: "{kw} 2027", volume: 0.03, bid: 1.0 },
      { pattern: "{kw} course", volume: 0.06, bid: 1.15, intent: "commercial", lp: 1.2, cvr: 1.3, themes: ["Freelancing", "Become a copywriter"] },
      { pattern: "{kw} program", volume: 0.03, bid: 1.1, themes: ["Copywriting courses", "Writing courses", "Freelancing"] },
      { pattern: "{kw} bootcamp", volume: 0.02, bid: 1.1, themes: ["Copywriting courses", "Writing courses"] },
      { pattern: "{kw} cost", volume: 0.02, bid: 1.05, themes: ["Copywriting courses", "Writing courses"] },
      { pattern: "{kw} for stay at home moms", volume: 0.02, bid: 0.95, lp: 0.8, themes: ["Freelancing", "Become a copywriter"] },
      { pattern: "{kw} review", volume: 0.03, bid: 0.95, intent: "commercial", themes: ["Copywriting courses"] },
    ],
  },
});

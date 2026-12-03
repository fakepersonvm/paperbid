// OWNER: market team. Per-vertical defaults used to complete partial / bring-your-own brands.

import { VERTICALS } from "./benchmarks.ts";
import type { BusinessModel, ConversionFunnel, FunnelStep, PolicyProfile, VerticalId } from "./types.ts";

export const VERTICAL_ECONOMICS: Record<VerticalId, { grossMargin: number; ltvMult: number; repeatRate: number; leadToCustomerRate?: number }> = {
  dtc_apparel: { grossMargin: 0.62, ltvMult: 1.9, repeatRate: 0.32 },
  supplements: { grossMargin: 0.72, ltvMult: 3.4, repeatRate: 0.48 },
  home_services: { grossMargin: 0.5, ltvMult: 2.2, repeatRate: 0.3, leadToCustomerRate: 0.42 },
  b2b_saas: { grossMargin: 0.8, ltvMult: 2.6, repeatRate: 0.88, leadToCustomerRate: 0.09 },
  mobile_app: { grossMargin: 0.7, ltvMult: 1.6, repeatRate: 0.4, leadToCustomerRate: 0.06 },
  restaurant: { grossMargin: 0.66, ltvMult: 4.5, repeatRate: 0.38 },
  mortgage: { grossMargin: 0.85, ltvMult: 1.2, repeatRate: 0.05, leadToCustomerRate: 0.04 },
  online_course: { grossMargin: 0.9, ltvMult: 1.5, repeatRate: 0.12, leadToCustomerRate: 0.05 },
  pet_subscription: { grossMargin: 0.45, ltvMult: 6.5, repeatRate: 0.62 },
  cleaning_service: { grossMargin: 0.42, ltvMult: 5.2, repeatRate: 0.55, leadToCustomerRate: 0.48 },
  ecommerce_general: { grossMargin: 0.55, ltvMult: 1.8, repeatRate: 0.28 },
  local_general: { grossMargin: 0.55, ltvMult: 2.5, repeatRate: 0.35, leadToCustomerRate: 0.35 },
};

/** Default detailed-targeting affinities per vertical: [catalog id, affinity]. */
export const VERTICAL_INTERESTS: Record<VerticalId, [string, number][]> = {
  dtc_apparel: [["6003101323798", 1.25], ["6003346592982", 1.15], ["6100000015838", 1.6], ["6100000007919", 1.45], ["6071631541183", 1.2]],
  supplements: [["6003201218520", 1.55], ["6003382102565", 1.35], ["6003277229526", 1.2], ["6003139892773", 1.3], ["6071631541183", 1.1]],
  home_services: [["6003213624217", 1.2], ["6100000039595", 1.35], ["6003176101552", 0.7]],
  b2b_saas: [["6003279598823", 1.3], ["6002714898572", 1.55], ["6003124468829", 1.6], ["6003231300453", 1.7]],
  mobile_app: [["6003277229526", 1.3], ["6003648059946", 1.6], ["6100000063352", 1.15], ["6003300187561", 1.3]],
  restaurant: [["6003318929546", 1.15], ["6003135347608", 1.55], ["6100000031676", 1.2]],
  mortgage: [["6003020834693", 1.5], ["6003012497783", 1.7], ["6002839660079", 1.2], ["6003054185372", 1.4]],
  online_course: [["6003384248807", 1.4], ["6003179505328", 1.5], ["6003371567474", 1.2]],
  pet_subscription: [["6003332344237", 1.3], ["6003289950219", 1.6], ["6003104538742", 1.35]],
  cleaning_service: [["6003397489183", 1.5], ["6100000039595", 1.2], ["6002714398172", 1.15], ["6003097878817", 1.2]],
  ecommerce_general: [["6003346592982", 1.15], ["6071631541183", 1.2], ["6003382102566", 1.05]],
  local_general: [["6100000039595", 1.1], ["6002714398172", 1.05]],
};

export const VERTICAL_POLICY: Record<VerticalId, PolicyProfile> = {
  dtc_apparel: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Discount claims (\"70% off\") must reflect real former prices.", "Never use other brands' logos or trademarks in ads or product titles (counterfeit policy)."],
    riskyPhrases: ["replica", "inspired by", "dupe of"],
    googlePolicies: ["Counterfeit goods", "Misrepresentation", "Shopping ads: price and availability must match the landing page"],
    metaPolicies: ["Counterfeit goods", "Deceptive practices"],
    requiresVerification: false,
  },
  supplements: {
    risk: "high",
    metaSpecialAdCategories: [],
    notes: [
      "Health claims are the #1 rejection reason: no promises to cure, treat or prevent disease.",
      "No before-and-after images or claims of specific weight loss over time.",
      "Meta weight-loss and health products must target 18+ and cannot imply knowledge of the viewer's health (\"Struggling with your anxiety?\").",
      "Google restricts unapproved substances and misleading health claims; some ingredients are prohibited outright.",
    ],
    riskyPhrases: ["cure", "treat", "prevent", "lose 10 lbs", "detox", "burn fat", "anxiety", "miracle", "doctor approved", "clinically proven", "guaranteed results", "before and after"],
    googlePolicies: ["Healthcare and medicines: unapproved substances", "Misleading or unrealistic health claims", "Destination requirements"],
    metaPolicies: ["Health and wellness (18+ for weight loss)", "Personal attributes", "Unacceptable claims / unrealistic outcomes", "Unsafe supplements"],
    requiresVerification: false,
  },
  home_services: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Google may require advertiser verification; Local Services Ads require license and background checks.", "Call ads need a verified, working phone number."],
    riskyPhrases: ["#1 plumber", "cheapest in town", "licensed in all 50 states", "guaranteed lowest price"] /* "licensed plumber" claims are fine on both platforms */,
    googlePolicies: ["Advertiser verification", "Superlatives require third-party substantiation", "Local services: misrepresentation"],
    metaPolicies: ["Misleading claims"],
    requiresVerification: true,
  },
  b2b_saas: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Free-trial offers must disclose billing terms after the trial.", "Comparisons with competitors must be accurate; don't use competitor trademarks in ad text."],
    riskyPhrases: ["guaranteed ROI", "free forever"],
    googlePolicies: ["Trademarks in ad text", "Unclear subscription terms"],
    metaPolicies: ["Subscription services", "Misleading claims"],
    requiresVerification: false,
  },
  mobile_app: {
    risk: "medium",
    metaSpecialAdCategories: [],
    notes: ["Weight-loss and body-image angles must target 18+ and avoid negative self-perception.", "Subscription pricing after the free trial must be clear in the store listing."],
    riskyPhrases: ["lose weight fast", "burn belly fat", "get shredded in 7 days", "you're out of shape"],
    googlePolicies: ["App campaigns: app content policy", "Healthcare claims"],
    metaPolicies: ["Health and wellness (18+ for weight loss)", "Personal attributes", "Subscription services"],
    requiresVerification: false,
  },
  restaurant: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Alcohol promotions (happy hour, margaritas) must target 21+ in the US and follow local laws.", "Don't encourage excessive drinking."],
    riskyPhrases: ["bottomless", "all you can drink", "get wasted"],
    googlePolicies: ["Alcohol (restricted)"],
    metaPolicies: ["Alcohol (21+ in the US)"],
    requiresVerification: false,
  },
  mortgage: {
    risk: "high",
    metaSpecialAdCategories: ["FINANCIAL_PRODUCTS_SERVICES", "HOUSING"],
    notes: [
      "Meta: mortgage ads must declare the Financial products and services and Housing special ad categories (required for US audiences since Jan 14, 2025).",
      "Special ad categories: no age, gender or ZIP code targeting; minimum 15-mile location radius; no Lookalike audiences; detailed targeting is limited and exclusions are not allowed.",
      "Google: financial services verification may be required; disclose APR, fees, licensing (NMLS #) on the landing page.",
      "Avoid implying approval is guaranteed or rates are available to everyone.",
    ],
    riskyPhrases: ["guaranteed approval", "no credit check", "bad credit ok", "lowest rates", "pre-approved", "0% down for everyone"],
    googlePolicies: ["Financial services (verification)", "Personalized advertising: housing and credit restrictions", "Misrepresentation: missing fees/APR"],
    metaPolicies: ["Special ad categories: Financial products and services", "Special ad categories: Housing", "Discriminatory practices"],
    requiresVerification: true,
  },
  online_course: {
    risk: "medium",
    metaSpecialAdCategories: [],
    notes: [
      "Income claims (\"make $10k/month\") are treated as unrealistic outcomes or get-rich-quick schemes.",
      "Don't imply the viewer's financial situation (\"Broke? Tired of your job?\").",
      "Hiring-style ads (\"Now hiring copywriters\") would fall under the Employment special ad category.",
    ],
    riskyPhrases: ["make $10k", "quit your job", "passive income", "six figures", "get rich", "guaranteed income", "broke"],
    googlePolicies: ["Unreliable claims", "Get-rich-quick schemes (misrepresentation)"],
    metaPolicies: ["Deceptive practices: get-rich-quick", "Personal attributes", "Special ad categories: Employment"],
    requiresVerification: false,
  },
  pet_subscription: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Subscription and discount terms (\"50% off your first box\") must be clear.", "Avoid veterinary health claims (\"cures allergies\")."],
    riskyPhrases: ["cures", "vet approved" /* needs substantiation */, "prevents cancer"],
    googlePolicies: ["Unclear subscription terms", "Unreliable claims"],
    metaPolicies: ["Subscription services", "Misleading claims"],
    requiresVerification: false,
  },
  cleaning_service: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Recruiting cleaners (\"We're hiring!\") must use the Employment special ad category.", "Before-and-after home photos are fine (this restriction applies to bodies, not homes)."],
    riskyPhrases: ["now hiring", "earn $25/hr"],
    googlePolicies: ["Advertiser verification", "Local services: misrepresentation"],
    metaPolicies: ["Special ad categories: Employment (for hiring ads)"],
    requiresVerification: true,
  },
  ecommerce_general: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Prices and availability in ads must match the landing page."],
    riskyPhrases: [],
    googlePolicies: ["Misrepresentation", "Shopping ads policies"],
    metaPolicies: ["Deceptive practices"],
    requiresVerification: false,
  },
  local_general: {
    risk: "low",
    metaSpecialAdCategories: [],
    notes: ["Make sure your business name and phone number are verified."],
    riskyPhrases: [],
    googlePolicies: ["Advertiser verification", "Misrepresentation"],
    metaPolicies: ["Misleading claims"],
    requiresVerification: false,
  },
};

/** Build the funnel for a business model from a click -> primary conversion rate. */
export function funnelFor(model: BusinessModel, vertical: VerticalId, metaCvr: number, searchCvr: number): ConversionFunnel {
  const v = VERTICALS[vertical];
  const cvr = metaCvr;
  let steps: FunnelStep[];
  let downstream: ConversionFunnel["downstream"];
  switch (model) {
    case "ecommerce":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.82 },
        { event: "ViewContent", googleCategory: "PAGE_VIEW", rate: 0.58 },
        { event: "AddToCart", googleCategory: "ADD_TO_CART", rate: cvr * 6.2 },
        { event: "InitiateCheckout", googleCategory: "BEGIN_CHECKOUT", rate: cvr * 2.6 },
        { event: "AddPaymentInfo", googleCategory: "BEGIN_CHECKOUT", rate: cvr * 1.6 },
        { event: "Purchase", googleCategory: "PURCHASE", rate: cvr },
      ];
      break;
    case "subscription_ecommerce":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.8 },
        { event: "ViewContent", googleCategory: "PAGE_VIEW", rate: 0.55 },
        { event: "AddToCart", googleCategory: "ADD_TO_CART", rate: cvr * 4.8 },
        { event: "InitiateCheckout", googleCategory: "BEGIN_CHECKOUT", rate: cvr * 2.3 },
        { event: "Purchase", googleCategory: "PURCHASE", rate: cvr },
        { event: "Subscribe", googleCategory: "SUBSCRIBE_PAID", rate: cvr * 0.72 },
      ];
      downstream = { name: "Second order", rateOfPrimary: 0.62, lagDays: 30 };
      break;
    case "lead_gen":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.84 },
        { event: "ViewContent", googleCategory: "PAGE_VIEW", rate: 0.5 },
        { event: "Contact", googleCategory: "PHONE_CALL_LEAD", rate: cvr * v.callShare },
        { event: "Lead", googleCategory: "SUBMIT_LEAD_FORM", rate: cvr * (1 - v.callShare) },
      ];
      downstream = { name: "Funded loan", rateOfPrimary: 0.04, lagDays: 38 };
      break;
    case "local_service":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.86 },
        { event: "Contact", googleCategory: "PHONE_CALL_LEAD", rate: cvr * v.callShare },
        vertical === "cleaning_service"
          ? { event: "Schedule", googleCategory: "BOOK_APPOINTMENT", rate: cvr * (1 - v.callShare) }
          : { event: "Lead", googleCategory: "SUBMIT_LEAD_FORM", rate: cvr * (1 - v.callShare) },
      ];
      downstream = { name: "Booked job", rateOfPrimary: VERTICAL_ECONOMICS[vertical].leadToCustomerRate ?? 0.4, lagDays: 2 };
      break;
    case "local_venue":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.85 },
        { event: "ViewContent", googleCategory: "PAGE_VIEW", rate: 0.6 },
        { event: "FindLocation", googleCategory: "GET_DIRECTIONS", rate: cvr * 0.6 },
        { event: "Contact", googleCategory: "PHONE_CALL_LEAD", rate: cvr * v.callShare },
        { event: "Schedule", googleCategory: "BOOK_APPOINTMENT", rate: cvr * 0.18 },
        { event: "Purchase", googleCategory: "PURCHASE", rate: cvr * (1 - v.callShare - 0.18) },
      ];
      break;
    case "saas":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.85 },
        { event: "ViewContent", googleCategory: "PAGE_VIEW", rate: 0.45 },
        { event: "StartTrial", googleCategory: "SIGNUP", rate: cvr * 0.8 },
        { event: "Lead", googleCategory: "SUBMIT_LEAD_FORM", rate: cvr },
      ];
      downstream = { name: "Sales qualified lead", rateOfPrimary: 0.34, lagDays: 9 };
      break;
    case "app":
      steps = [
        { event: "MobileAppInstall", googleCategory: "DOWNLOAD", rate: cvr },
        { event: "CompleteRegistration", googleCategory: "SIGNUP", rate: cvr * 0.62 },
        { event: "StartTrial", googleCategory: "SIGNUP", rate: cvr * 0.21 },
        { event: "Subscribe", googleCategory: "SUBSCRIBE_PAID", rate: cvr * 0.21 * 0.42 },
      ];
      downstream = { name: "Trial converted to paid", rateOfPrimary: 0.088, lagDays: 7 };
      break;
    case "info_product":
      steps = [
        { event: "LandingPageView", googleCategory: "PAGE_VIEW", rate: 0.82 },
        { event: "Lead", googleCategory: "SIGNUP", rate: cvr },
        { event: "CompleteRegistration", googleCategory: "SIGNUP", rate: cvr * 0.38 },
        { event: "InitiateCheckout", googleCategory: "BEGIN_CHECKOUT", rate: cvr * 0.09 },
        { event: "Purchase", googleCategory: "PURCHASE", rate: cvr * 0.05 },
      ];
      downstream = { name: "Course purchase", rateOfPrimary: 0.05, lagDays: 6 };
      break;
  }
  for (const s of steps) s.rate = Math.round(Math.min(0.99, s.rate) * 10000) / 10000;
  return {
    steps,
    metaCvr: Math.round(metaCvr * 10000) / 10000,
    searchCvr: Math.round(searchCvr * 10000) / 10000,
    brandSearchCvr: Math.round(Math.min(0.5, searchCvr * 2.6) * 10000) / 10000,
    callShare: v.callShare,
    downstream,
  };
}

/** Age skew presets: share of best customers by age band (18-24 .. 65+). */
export const AGE_SKEW: Record<"young" | "young_adult" | "middle" | "older" | "broad", number[]> = {
  young: [0.3, 0.33, 0.18, 0.1, 0.06, 0.03],
  young_adult: [0.18, 0.34, 0.24, 0.13, 0.07, 0.04],
  middle: [0.07, 0.22, 0.28, 0.22, 0.13, 0.08],
  older: [0.04, 0.13, 0.22, 0.24, 0.21, 0.16],
  broad: [0.12, 0.22, 0.21, 0.18, 0.15, 0.12],
};

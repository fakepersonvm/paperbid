// OWNER: google-spec. Google Ads (simulated) information architecture: left navigation + route map + team ownership.
// The left nav mirrors the current Google Ads design (top-level Create, Campaigns, Goals, Tools, Billing, Admin).
// Sources: SOURCES.navigation, SOURCES.newDesign. Verified 2026-11. Routes live under apps/web/src/app/(sim)/google/**.
// See docs/platforms/google.md "UI route map & ownership" for the authoritative table (this file mirrors it).

export type GoogleUiTeam = "ui-manage" | "ui-create";

export interface GoogleRoute {
  /** URL path (Next.js route under app/(sim)). Query params: ?ocid=<customerId>&campaignId=&adGroupId= mirror Google's. */
  path: string;
  title: string;
  /** Breadcrumb in the left nav: [section, group?, item]. */
  nav: string[];
  owner: GoogleUiTeam;
}

/** Top-level nav sections (icon rail). "Create" opens a menu: Campaign, Ad group, Ad, Asset, Audience, Conversion action, Keyword, Experiment. */
export const NAV_SECTIONS = [
  { id: "create", label: "Create" },
  { id: "campaigns", label: "Campaigns" },
  { id: "goals", label: "Goals" },
  { id: "tools", label: "Tools" },
  { id: "billing", label: "Billing" },
  { id: "admin", label: "Admin" },
] as const;

/** "+ Create" menu items and where they go. */
export const CREATE_MENU = [
  { id: "campaign", label: "Campaign", path: "/google/aw/campaigns/new" },
  { id: "adGroup", label: "Ad group", path: "/google/aw/adgroups/new" },
  { id: "ad", label: "Ad", path: "/google/aw/ads/new" },
  { id: "asset", label: "Asset", path: "/google/aw/assets/new" },
  { id: "keyword", label: "Keyword", path: "/google/aw/keywords/new" },
  { id: "audience", label: "Audience", path: "/google/aw/audiences/new" },
  { id: "conversionAction", label: "Conversion action", path: "/google/aw/conversions/new" },
  { id: "experiment", label: "Experiment", path: "/google/aw/experiments/new" },
] as const;

export const GOOGLE_ROUTES: readonly GoogleRoute[] = [
  // ---------------- Campaigns section (ui-manage unless noted)
  { path: "/google", title: "Google Ads (simulated)", nav: [], owner: "ui-manage" },
  { path: "/google/aw/overview", title: "Overview", nav: ["Campaigns", "Overview"], owner: "ui-manage" },
  { path: "/google/aw/recommendations", title: "Recommendations", nav: ["Campaigns", "Recommendations"], owner: "ui-manage" },
  { path: "/google/aw/insights", title: "Insights", nav: ["Campaigns", "Insights and reports", "Insights"], owner: "ui-manage" },
  { path: "/google/aw/reporteditor", title: "Report editor", nav: ["Campaigns", "Insights and reports", "Report editor"], owner: "ui-manage" },
  { path: "/google/aw/auctioninsights", title: "Auction insights", nav: ["Campaigns", "Insights and reports", "Auction insights"], owner: "ui-manage" },
  { path: "/google/aw/changehistory", title: "Change history", nav: ["Campaigns", "Insights and reports", "Change history"], owner: "ui-manage" },
  { path: "/google/aw/campaigns", title: "Campaigns", nav: ["Campaigns", "Campaigns", "Campaigns"], owner: "ui-manage" },
  { path: "/google/aw/adgroups", title: "Ad groups", nav: ["Campaigns", "Campaigns", "Ad groups"], owner: "ui-manage" },
  { path: "/google/aw/ads", title: "Ads", nav: ["Campaigns", "Campaigns", "Ads"], owner: "ui-manage" },
  { path: "/google/aw/assetgroups", title: "Asset groups", nav: ["Campaigns", "Campaigns", "Asset groups"], owner: "ui-manage" },
  { path: "/google/aw/products", title: "Products", nav: ["Campaigns", "Campaigns", "Products"], owner: "ui-manage" },
  { path: "/google/aw/productgroups", title: "Product groups", nav: ["Campaigns", "Campaigns", "Product groups"], owner: "ui-manage" },
  // Local Services leads inbox (Local Services campaigns run in Google Ads since 2025-2026).
  { path: "/google/aw/leads", title: "Leads", nav: ["Campaigns", "Campaigns", "Leads"], owner: "ui-create" },
  { path: "/google/aw/assets", title: "Assets", nav: ["Campaigns", "Assets", "Assets"], owner: "ui-manage" },
  { path: "/google/aw/landingpages", title: "Landing pages", nav: ["Campaigns", "Assets", "Landing pages"], owner: "ui-manage" },
  { path: "/google/aw/keywords", title: "Search keywords", nav: ["Campaigns", "Audiences, keywords, and content", "Search keywords"], owner: "ui-manage" },
  { path: "/google/aw/keywords/negative", title: "Negative search keywords", nav: ["Campaigns", "Audiences, keywords, and content", "Negative search keywords"], owner: "ui-manage" },
  { path: "/google/aw/searchterms", title: "Search terms", nav: ["Campaigns", "Insights and reports", "Search terms"], owner: "ui-manage" },
  { path: "/google/aw/audiences", title: "Audiences", nav: ["Campaigns", "Audiences, keywords, and content", "Audiences"], owner: "ui-manage" },
  { path: "/google/aw/demographics", title: "Demographics", nav: ["Campaigns", "Audiences, keywords, and content", "Demographics"], owner: "ui-manage" },
  { path: "/google/aw/placements", title: "Content (where ads showed)", nav: ["Campaigns", "Audiences, keywords, and content", "Content"], owner: "ui-manage" },
  { path: "/google/aw/locations", title: "Locations", nav: ["Campaigns", "Audiences, keywords, and content", "Locations"], owner: "ui-manage" },
  { path: "/google/aw/adschedule", title: "Ad schedule", nav: ["Campaigns", "Audiences, keywords, and content", "Ad schedule"], owner: "ui-manage" },
  { path: "/google/aw/devices", title: "Devices", nav: ["Campaigns", "Audiences, keywords, and content", "Devices"], owner: "ui-manage" },
  { path: "/google/aw/channels", title: "Channel performance", nav: ["Campaigns", "Insights and reports", "Channel performance"], owner: "ui-manage" },
  { path: "/google/aw/notifications", title: "Notifications", nav: [], owner: "ui-manage" },
  { path: "/google/aw/adpreview", title: "Ad Preview and Diagnosis", nav: ["Tools", "Troubleshooting", "Ad Preview and Diagnosis"], owner: "ui-manage" },
  { path: "/google/aw/settings", title: "Campaign settings", nav: ["Campaigns", "Campaigns", "Settings"], owner: "ui-create" },
  // ---------------- Create flows (ui-create)
  { path: "/google/aw/campaigns/new", title: "New campaign", nav: ["Create", "Campaign"], owner: "ui-create" },
  { path: "/google/aw/adgroups/new", title: "New ad group", nav: ["Create", "Ad group"], owner: "ui-create" },
  { path: "/google/aw/ads/new", title: "New ad", nav: ["Create", "Ad"], owner: "ui-create" },
  { path: "/google/aw/ads/edit", title: "Edit ad", nav: [], owner: "ui-create" },
  { path: "/google/aw/assetgroups/new", title: "New asset group", nav: [], owner: "ui-create" },
  { path: "/google/aw/assetgroups/edit", title: "Edit asset group", nav: [], owner: "ui-create" },
  { path: "/google/aw/assets/new", title: "New asset", nav: ["Create", "Asset"], owner: "ui-create" },
  { path: "/google/aw/keywords/new", title: "Add keywords", nav: ["Create", "Keyword"], owner: "ui-create" },
  { path: "/google/aw/experiments", title: "Experiments", nav: ["Campaigns", "Experiments"], owner: "ui-create" },
  { path: "/google/aw/experiments/new", title: "New experiment", nav: ["Create", "Experiment"], owner: "ui-create" },
  // ---------------- Goals (ui-create)
  { path: "/google/aw/goals", title: "Goals summary", nav: ["Goals", "Summary"], owner: "ui-create" },
  { path: "/google/aw/conversions", title: "Conversions", nav: ["Goals", "Conversions", "Summary"], owner: "ui-create" },
  { path: "/google/aw/conversions/new", title: "New conversion action", nav: ["Create", "Conversion action"], owner: "ui-create" },
  { path: "/google/aw/conversions/detail", title: "Conversion action details", nav: [], owner: "ui-create" },
  { path: "/google/aw/conversions/settings", title: "Conversion settings", nav: ["Goals", "Conversions", "Settings"], owner: "ui-create" },
  { path: "/google/aw/conversions/customgoals", title: "Custom goals", nav: ["Goals", "Conversions", "Custom goals"], owner: "ui-create" },
  { path: "/google/aw/googletag", title: "Google tag", nav: ["Goals", "Google tag"], owner: "ui-create" },
  // ---------------- Tools (ui-create)
  { path: "/google/aw/keywordplanner", title: "Keyword Planner", nav: ["Tools", "Planning", "Keyword Planner"], owner: "ui-create" },
  { path: "/google/aw/keywordplanner/ideas", title: "Keyword ideas", nav: ["Tools", "Planning", "Keyword Planner"], owner: "ui-create" },
  { path: "/google/aw/keywordplanner/forecast", title: "Forecast", nav: ["Tools", "Planning", "Keyword Planner"], owner: "ui-create" },
  { path: "/google/aw/keywordplanner/plans", title: "Saved plans", nav: ["Tools", "Planning", "Keyword Planner"], owner: "ui-create" },
  { path: "/google/aw/audiencemanager", title: "Audience manager", nav: ["Tools", "Shared library", "Audience manager"], owner: "ui-create" },
  { path: "/google/aw/bidstrategies", title: "Bid strategies", nav: ["Tools", "Budgets and bidding", "Bid strategies"], owner: "ui-create" },
  // Seasonality adjustments and data exclusions: Tools > Budgets and bidding > Bid strategies > Advanced controls.
  { path: "/google/aw/bidstrategies/advanced", title: "Advanced controls", nav: ["Tools", "Budgets and bidding", "Bid strategies"], owner: "ui-create" },
  { path: "/google/aw/sharedbudgets", title: "Shared budgets", nav: ["Tools", "Budgets and bidding", "Shared budgets"], owner: "ui-create" },
  { path: "/google/aw/exclusionlists", title: "Exclusion lists", nav: ["Tools", "Shared library", "Exclusion lists"], owner: "ui-create" },
  { path: "/google/aw/brandlists", title: "Brand lists", nav: ["Tools", "Shared library", "Brand lists"], owner: "ui-create" },
  { path: "/google/aw/assetlibrary", title: "Asset library", nav: ["Tools", "Shared library", "Asset library"], owner: "ui-create" },
  { path: "/google/aw/labels", title: "Labels", nav: ["Tools", "Shared library", "Labels"], owner: "ui-create" },
  { path: "/google/aw/contentsuitability", title: "Content suitability", nav: ["Tools", "Content suitability"], owner: "ui-create" },
  { path: "/google/aw/policymanager", title: "Policy manager", nav: ["Tools", "Policy manager"], owner: "ui-create" },
  { path: "/google/aw/datamanager", title: "Data manager", nav: ["Tools", "Data manager"], owner: "ui-create" },
  // ---------------- Billing (ui-create)
  { path: "/google/aw/billing/summary", title: "Billing summary", nav: ["Billing", "Summary"], owner: "ui-create" },
  { path: "/google/aw/billing/transactions", title: "Transactions", nav: ["Billing", "Transactions"], owner: "ui-create" },
  { path: "/google/aw/billing/documents", title: "Documents", nav: ["Billing", "Documents"], owner: "ui-create" },
  { path: "/google/aw/billing/settings", title: "Billing settings", nav: ["Billing", "Settings"], owner: "ui-create" },
  { path: "/google/aw/billing/promotions", title: "Promotions", nav: ["Billing", "Promotions"], owner: "ui-create" },
  { path: "/google/aw/billing/verification", title: "Advertiser verification", nav: ["Billing", "Advertiser verification"], owner: "ui-create" },
  // ---------------- Admin (ui-create)
  { path: "/google/aw/accountsettings", title: "Account settings", nav: ["Admin", "Account settings"], owner: "ui-create" },
  { path: "/google/aw/accountaccess", title: "Access and security", nav: ["Admin", "Access and security"], owner: "ui-create" },
  { path: "/google/aw/linkedaccounts", title: "Linked accounts", nav: ["Admin", "Linked accounts"], owner: "ui-create" },
  { path: "/google/aw/onboarding", title: "Set up your account", nav: [], owner: "ui-create" },
  // ---------------- Merchant Center (simulated) (ui-create)
  { path: "/google/merchant", title: "Merchant Center (simulated)", nav: [], owner: "ui-create" },
  { path: "/google/merchant/overview", title: "Overview", nav: ["Merchant Center", "Overview"], owner: "ui-create" },
  { path: "/google/merchant/products", title: "All products", nav: ["Merchant Center", "Products", "All products"], owner: "ui-create" },
  { path: "/google/merchant/products/needs-attention", title: "Needs attention", nav: ["Merchant Center", "Products", "Needs attention"], owner: "ui-create" },
  { path: "/google/merchant/products/detail", title: "Product details", nav: [], owner: "ui-create" },
  { path: "/google/merchant/marketing/promotions", title: "Promotions", nav: ["Merchant Center", "Marketing", "Promotions"], owner: "ui-create" },
  { path: "/google/merchant/performance", title: "Performance", nav: ["Merchant Center", "Performance"], owner: "ui-create" },
  { path: "/google/merchant/settings/data-sources", title: "Data sources", nav: ["Merchant Center", "Settings", "Data sources"], owner: "ui-create" },
  { path: "/google/merchant/settings/business-info", title: "Business info", nav: ["Merchant Center", "Settings", "Business info"], owner: "ui-create" },
  { path: "/google/merchant/settings/shipping-returns", title: "Shipping and returns", nav: ["Merchant Center", "Settings", "Shipping and returns"], owner: "ui-create" },
  { path: "/google/merchant/settings/apps-services", title: "Apps and services", nav: ["Merchant Center", "Settings", "Apps and services"], owner: "ui-create" },
];

/** Left nav tree for the Campaigns/Goals/Tools/Billing/Admin sections, derived from GOOGLE_ROUTES (first match per label). */
export function navTree(section: string): Array<{ group: string | null; items: GoogleRoute[] }> {
  const groups = new Map<string | null, GoogleRoute[]>();
  for (const r of GOOGLE_ROUTES) {
    if (r.nav[0] !== section || r.nav.length < 2) continue;
    const group = r.nav.length >= 3 ? r.nav[1]! : null;
    const list = groups.get(group) ?? [];
    if (!list.some((x) => x.nav.at(-1) === r.nav.at(-1))) list.push(r);
    groups.set(group, list);
  }
  return [...groups.entries()].map(([group, items]) => ({ group, items }));
}

/** Component folders per team (under apps/web/src/components/google/). */
export const COMPONENT_FOLDERS: Record<GoogleUiTeam, string[]> = {
  "ui-manage": ["components/google/manage/**", "components/google/shell/**", "components/google/tables/**", "components/google/charts/**"],
  "ui-create": ["components/google/create/**", "components/google/editors/**", "components/google/merchant/**", "components/google/planner/**"],
};

// OWNER: google-spec. Simulated Merchant Center (Merchant Center Next): attributes, data sources, statuses, issue catalog.
// Sources: SOURCES.merchantSpec, SOURCES.merchantStatus, SOURCES.merchantIssues, SOURCES.productDiagnostics. Verified 2026-11.

import type { MerchantIssue } from "../types.ts";
import { VERIFIED, type Cited } from "./sources.ts";

/** Product attribute rules used for validation (product data specification). */
export const PRODUCT_ATTRIBUTES = {
  required: ["id", "title", "description", "link", "image_link", "availability", "price", "brand", "condition"] as const,
  /** GTIN required for products with a manufacturer-assigned GTIN (else "Limited performance" demotion). */
  gtinRecommended: true,
  apparelRequires: ["color", "size", "gender", "age_group"] as const,
  limits: { id: 50, title: 150, description: 5000, link: 2000, imageLink: 2000, productType: 750, customLabel: 100, additionalImages: 10 },
  /** Minimum image size (non-apparel 100x100, apparel 250x250). */
  minImage: { default: [100, 100] as const, apparel: [250, 250] as const },
  recommendedImage: [800, 800] as const,
  availability: ["in_stock", "out_of_stock", "preorder", "backorder"] as const,
  condition: ["new", "refurbished", "used"] as const,
  /** Products expire 30 days after the last update. */
  expiryDays: 30,
  cite: { source: "merchantSpec", verified: VERIFIED } satisfies Cited,
} as const;

/** Data source options (Settings > Data sources > Add product source). */
export const DATA_SOURCE_TYPES = [
  { type: "PRIMARY", input: "WEBSITE", label: "Add products from your website" },
  { type: "PRIMARY", input: "FILE_UPLOAD", label: "Add products from a file" },
  { type: "PRIMARY", input: "SCHEDULED_FETCH", label: "Add products from a file (scheduled fetch)" },
  { type: "PRIMARY", input: "GOOGLE_SHEETS", label: "Add products from Google Sheets" },
  { type: "PRIMARY", input: "API", label: "Add products using API" },
  { type: "PRIMARY", input: "MANUAL", label: "Add products one by one" },
  { type: "SUPPLEMENTAL", input: "FILE_UPLOAD", label: "Add a supplemental source" },
  { type: "PROMOTIONS", input: "FILE_UPLOAD", label: "Add promotions" },
  { type: "LOCAL_INVENTORY", input: "FILE_UPLOAD", label: "Add local inventory" },
] as const;

/** Processing timing (delivery applies results). */
export const MERCHANT_TIMING = {
  /** New/updated products: processing then review. Most reviews finish within 3 business days. */
  processingHours: [1, 6] as const,
  reviewHours: [6, 72] as const,
  /** Account review request after suspension: about 7 days (sim 3–7). */
  accountReviewDays: [3, 7] as const,
  /** Failed review requests impose a cooldown (sim 7 days after repeated failures). */
  reviewCooldownDays: 7,
  /** Account-level warnings give 28 days before suspension. */
  warningDays: 28,
  cite: { source: "merchantStatus", verified: VERIFIED } satisfies Cited,
} as const;

type IssueTemplate = Omit<MerchantIssue, "destinations" | "deadline"> & { destinations?: MerchantIssue["destinations"] };

const doc = "https://support.google.com/merchants/answer/";

/** Item-level issue catalog ("Needs attention"). */
export const MERCHANT_ITEM_ISSUES = {
  missing_gtin: { code: "missing_gtin", severity: "DEMOTED", attribute: "gtin", title: "Missing value [gtin]", detail: "Add a GTIN to give your product more visibility.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324461" },
  invalid_gtin: { code: "invalid_gtin", severity: "DISAPPROVED", attribute: "gtin", title: "Incorrect value [gtin]", detail: "The GTIN you provided is invalid or is reserved.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324461" },
  missing_brand: { code: "missing_brand", severity: "DISAPPROVED", attribute: "brand", title: "Missing value [brand]", detail: "Add the brand of your product.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324351" },
  missing_image: { code: "missing_image", severity: "DISAPPROVED", attribute: "image_link", title: "Missing value [image link]", detail: "Add a main image for your product.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324350" },
  image_too_small: { code: "image_too_small", severity: "DISAPPROVED", attribute: "image_link", title: "Image too small [image link]", detail: "Use an image of at least 100 x 100 pixels (250 x 250 for apparel).", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324350" },
  promotional_overlay: { code: "promotional_overlay", severity: "DISAPPROVED", attribute: "image_link", title: "Promotional overlay on image [image link]", detail: "Remove promotional text, watermarks or borders from your image.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324350" },
  price_mismatch: { code: "price_mismatch", severity: "DISAPPROVED", attribute: "price", title: "Mismatched value (page crawl) [price]", detail: "The price in your product data doesn't match the price on your landing page.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6098334" },
  availability_mismatch: { code: "availability_mismatch", severity: "DISAPPROVED", attribute: "availability", title: "Mismatched value (page crawl) [availability]", detail: "The availability in your product data doesn't match your landing page.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6098334" },
  landing_page_error: { code: "landing_page_error", severity: "DISAPPROVED", attribute: "link", title: "Unavailable desktop landing page", detail: "Your landing page returns an error or can't be reached.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6098155" },
  missing_shipping: { code: "missing_shipping", severity: "DISAPPROVED", attribute: "shipping", title: "Missing shipping information", detail: "Set up shipping in Business info or add the shipping attribute.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324484" },
  title_too_long: { code: "title_too_long", severity: "DISAPPROVED", attribute: "title", title: "Text too long [title]", detail: "Use 150 characters or fewer.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324415" },
  missing_apparel_attributes: { code: "missing_apparel_attributes", severity: "DEMOTED", attribute: "color", title: "Missing value [color, size, gender, age group]", detail: "Apparel products need color, size, gender and age group.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324487" },
  policy_healthcare: { code: "policy_healthcare", severity: "DISAPPROVED", attribute: null, title: "Restricted healthcare product", detail: "This product is restricted under the Healthcare and medicines policy.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6149970" },
  policy_counterfeit: { code: "policy_counterfeit", severity: "DISAPPROVED", attribute: null, title: "Counterfeit goods", detail: "This product appears to violate the Counterfeit goods policy.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6149970" },
  pending_initial_review: { code: "pending_initial_review", severity: "NOT_IMPACTED", attribute: null, title: "Pending initial review", detail: "We're reviewing this product.", resolution: "PENDING_PROCESSING", documentationUrl: doc + "160491" },
  out_of_stock: { code: "out_of_stock", severity: "NOT_IMPACTED", attribute: "availability", title: "Out of stock", detail: "This product won't show in ads while it's out of stock.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6324448" },
} as const satisfies Record<string, IssueTemplate>;

/** Account-level issues (Overview > "Needs attention"). */
export const MERCHANT_ACCOUNT_ISSUES = {
  website_not_verified: { code: "website_not_verified", severity: "DISAPPROVED", attribute: null, title: "Verify and claim your website", detail: "Verify and claim your website to show products on Google.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "176793" },
  misrepresentation: { code: "misrepresentation", severity: "DISAPPROVED", attribute: null, title: "Account suspended due to policy violation: Misrepresentation", detail: "Your account is suspended because your business or products may misrepresent who you are. Fix your website (contact info, return policy, secure checkout) and request a review.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6150127" },
  missing_return_policy: { code: "missing_return_policy", severity: "DEMOTED", attribute: null, title: "Add a return policy", detail: "Add your return policy in Business info.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "10220642" },
  missing_shipping_settings: { code: "missing_shipping_settings", severity: "DISAPPROVED", attribute: null, title: "Add shipping settings", detail: "Set up shipping for the countries you sell to.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "6069284" },
  phone_not_verified: { code: "phone_not_verified", severity: "NOT_IMPACTED", attribute: null, title: "Verify your phone number", detail: "Verify your business phone number.", resolution: "MERCHANT_ACTION", documentationUrl: doc + "12153802" },
} as const satisfies Record<string, IssueTemplate>;

/** Merchant Center Next navigation (left nav). */
export const MERCHANT_NAV = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products", children: [{ id: "all", label: "All products" }, { id: "needs-attention", label: "Needs attention" }] },
  { id: "marketing", label: "Marketing", children: [{ id: "promotions", label: "Promotions" }, { id: "ads", label: "Ads (Google Ads)" }] },
  { id: "performance", label: "Performance" },
  { id: "settings", label: "Settings", children: [{ id: "data-sources", label: "Data sources" }, { id: "business-info", label: "Business info" }, { id: "shipping-returns", label: "Shipping and returns" }, { id: "apps-services", label: "Apps and services" }] },
] as const;

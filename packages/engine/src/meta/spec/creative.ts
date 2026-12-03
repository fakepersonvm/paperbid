// OWNER: meta-spec. Ad formats, text limits, media specs, calls to action and
// Advantage+ creative enhancements.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Ads Guide (formats + placement specs) https://www.facebook.com/business/ads-guide
// - Meta Business Help Center, "About the flexible ad format" https://www.facebook.com/business/help/835561738423867
//   (confirmed: up to 10 images and videos per ad; Traffic, Engagement, Sales and App promotion only;
//   replaces 1081937016484939, which did not surface)
// - Meta Business Help Center, "About Advantage+ creative" https://www.facebook.com/business/help/297506218282224
//   (confirmed 2026-11-30: enhancements vary by format and placement, some are on by default and each can be
//   turned off; "Turn off Advantage+ creative enhancements" https://www.facebook.com/business/help/1082295769403815)
// - Marketing API v22 changelog: Standard Enhancements bundle deprecated; each enhancement is opted in
//   individually (visual touch-ups, text improvements, add overlays, relevant comments, ...)
//   https://developers.facebook.com/blog/post/2025/01/17/marketing-api-v22-impacts-to-advantage-plus-creative-enhancements/
// - Marketing API call_to_action types https://developers.facebook.com/docs/marketing-api/reference/ad-creative-link-data-call-to-action/
// Text limits: Meta publishes *recommended* lengths (text beyond them is truncated with "See more"),
// and hard maximums enforced by the API. Secondary 2026 spec guides (Buffer, Hootsuite) disagree on
// some recommended values per placement; we use the Ads Guide's single-image Feed values.

export const META_AD_FORMATS = ["SINGLE_IMAGE", "SINGLE_VIDEO", "CAROUSEL", "COLLECTION", "FLEXIBLE", "EXISTING_POST", "CATALOG"] as const;
export type MetaAdFormat = (typeof META_AD_FORMATS)[number];

export const AD_FORMAT_INFO: Record<MetaAdFormat, { label: string; description: string }> = {
  SINGLE_IMAGE: { label: "Single image or video", description: "One image or video, or a slideshow with multiple images." },
  SINGLE_VIDEO: { label: "Single image or video", description: "One image or video, or a slideshow with multiple images." },
  CAROUSEL: { label: "Carousel", description: "2 or more scrollable images or videos." },
  COLLECTION: { label: "Collection", description: "Group of items that opens into a fullscreen mobile experience." },
  FLEXIBLE: { label: "Flexible", description: "Add multiple images and videos, and we'll show the best format and creative to each person." },
  EXISTING_POST: { label: "Use existing post", description: "Use a post from your Facebook Page or Instagram account." },
  CATALOG: { label: "Advantage+ catalog ads", description: "Automatically show items from your catalog based on what people are likely to buy." },
};

export interface TextLimit {
  label: string;
  /** Recommended length before truncation. */
  recommended: number;
  /** Hard maximum (API rejects longer). */
  max: number;
  /** Max number of text variations in the "Add text options" UI. */
  maxOptions: number;
  required: boolean;
}

export const TEXT_LIMITS = {
  primaryText: { label: "Primary text", recommended: 125, max: 2200, maxOptions: 5, required: false },
  headline: { label: "Headline", recommended: 40, max: 255, maxOptions: 5, required: false },
  description: { label: "Description", recommended: 30, max: 255, maxOptions: 5, required: false },
  carouselCardHeadline: { label: "Headline", recommended: 32, max: 255, maxOptions: 1, required: false },
  carouselCardDescription: { label: "Description", recommended: 18, max: 255, maxOptions: 1, required: false },
  displayLink: { label: "Display link", recommended: 30, max: 1000, maxOptions: 1, required: false },
  adName: { label: "Ad name", recommended: 400, max: 400, maxOptions: 1, required: true },
  campaignName: { label: "Campaign name", recommended: 400, max: 400, maxOptions: 1, required: true },
  adSetName: { label: "Ad set name", recommended: 400, max: 400, maxOptions: 1, required: true },
  leadFormHeadline: { label: "Headline", recommended: 60, max: 60, maxOptions: 1, required: true },
  leadFormQuestion: { label: "Question", recommended: 80, max: 80, maxOptions: 1, required: true },
  urlParameters: { label: "URL parameters", recommended: 1024, max: 1024, maxOptions: 1, required: false },
} as const satisfies Record<string, TextLimit>;

/** Media constraints (images/videos). */
export const MEDIA_SPECS = {
  image: {
    fileTypes: ["jpg", "jpeg", "png"],
    maxBytes: 30 * 1024 * 1024,
    minWidth: 600,
    minHeight: 600,
    recommendedResolution: "1440 x 1440 (1:1), 1440 x 1800 (4:5), 1440 x 2560 (9:16)",
    aspectRatioRange: { min: 0.5625, max: 1.91 },
    /** Sim storage cap: data URLs stored in SimState must stay small. */
    simMaxDataUrlBytes: 200 * 1024,
  },
  video: {
    fileTypes: ["mp4", "mov", "gif"],
    maxBytes: 4 * 1024 * 1024 * 1024,
    minDurationSec: 1,
    maxDurationSec: 241 * 60,
    storiesMaxDurationSec: 60,
    reelsMaxDurationSec: 15 * 60,
    recommendedResolution: "1440 x 1440 minimum",
    simMaxDataUrlBytes: 200 * 1024,
  },
} as const;

export const CAROUSEL_LIMITS = { minCards: 2, maxCards: 10 } as const;
export const FLEXIBLE_LIMITS = { maxMedia: 10, maxGroups: 5 } as const;
export const COLLECTION_LIMITS = { minProducts: 4 } as const;
/** Ads per ad set (non-archived, non-deleted). */
export const ADS_PER_AD_SET_LIMIT = 50;

export const META_CTA_TYPES = [
  "NO_BUTTON",
  "LEARN_MORE",
  "SHOP_NOW",
  "BUY_NOW",
  "ORDER_NOW",
  "SIGN_UP",
  "SUBSCRIBE",
  "APPLY_NOW",
  "BOOK_TRAVEL",
  "CONTACT_US",
  "DOWNLOAD",
  "GET_OFFER",
  "GET_QUOTE",
  "GET_SHOWTIMES",
  "GET_DIRECTIONS",
  "GET_PROMOTIONS",
  "GET_ACCESS",
  "REQUEST_TIME",
  "SEE_MENU",
  "WATCH_MORE",
  "LISTEN_NOW",
  "SEND_UPDATES",
  "INSTALL_MOBILE_APP",
  "USE_APP",
  "PLAY_GAME",
  "DONATE_NOW",
  "BUY_TICKETS",
  "MESSAGE_PAGE",
  "WHATSAPP_MESSAGE",
  "INSTAGRAM_MESSAGE",
  "CALL_NOW",
  "OPEN_LINK",
  "SEE_MORE",
] as const;
export type MetaCtaType = (typeof META_CTA_TYPES)[number];

export const CTA_LABELS: Record<MetaCtaType, string> = {
  NO_BUTTON: "No button",
  LEARN_MORE: "Learn more",
  SHOP_NOW: "Shop now",
  BUY_NOW: "Buy now",
  ORDER_NOW: "Order now",
  SIGN_UP: "Sign up",
  SUBSCRIBE: "Subscribe",
  APPLY_NOW: "Apply now",
  BOOK_TRAVEL: "Book now",
  CONTACT_US: "Contact us",
  DOWNLOAD: "Download",
  GET_OFFER: "Get offer",
  GET_QUOTE: "Get quote",
  GET_SHOWTIMES: "Get showtimes",
  GET_DIRECTIONS: "Get directions",
  GET_PROMOTIONS: "Get promotions",
  GET_ACCESS: "Get access",
  REQUEST_TIME: "Request time",
  SEE_MENU: "See menu",
  WATCH_MORE: "Watch more",
  LISTEN_NOW: "Listen now",
  SEND_UPDATES: "Get updates",
  INSTALL_MOBILE_APP: "Install now",
  USE_APP: "Use app",
  PLAY_GAME: "Play game",
  DONATE_NOW: "Donate now",
  BUY_TICKETS: "Buy tickets",
  MESSAGE_PAGE: "Send message",
  WHATSAPP_MESSAGE: "Send WhatsApp message",
  INSTAGRAM_MESSAGE: "Send Instagram message",
  CALL_NOW: "Call now",
  OPEN_LINK: "Open link",
  SEE_MORE: "See more",
};

/** CTAs offered per destination type (UI dropdown contents). */
export const CTAS_BY_DESTINATION: Record<string, MetaCtaType[]> = {
  WEBSITE: ["LEARN_MORE", "SHOP_NOW", "BUY_NOW", "ORDER_NOW", "SIGN_UP", "SUBSCRIBE", "APPLY_NOW", "BOOK_TRAVEL", "CONTACT_US", "DOWNLOAD", "GET_OFFER", "GET_QUOTE", "GET_SHOWTIMES", "GET_PROMOTIONS", "GET_ACCESS", "REQUEST_TIME", "SEE_MENU", "WATCH_MORE", "LISTEN_NOW", "SEND_UPDATES", "DONATE_NOW", "BUY_TICKETS", "SEE_MORE", "NO_BUTTON"],
  INSTANT_FORM: ["SIGN_UP", "SUBSCRIBE", "APPLY_NOW", "GET_QUOTE", "LEARN_MORE", "DOWNLOAD", "GET_OFFER", "BOOK_TRAVEL", "CONTACT_US", "REQUEST_TIME", "SEND_UPDATES", "GET_ACCESS"],
  MESSENGER: ["MESSAGE_PAGE", "LEARN_MORE", "SHOP_NOW", "SIGN_UP", "BOOK_TRAVEL", "GET_QUOTE", "APPLY_NOW", "CONTACT_US"],
  WHATSAPP: ["WHATSAPP_MESSAGE", "LEARN_MORE", "SHOP_NOW", "SIGN_UP", "BOOK_TRAVEL", "GET_QUOTE", "APPLY_NOW", "CONTACT_US"],
  INSTAGRAM_DIRECT: ["INSTAGRAM_MESSAGE", "LEARN_MORE", "SHOP_NOW", "SIGN_UP", "BOOK_TRAVEL", "GET_QUOTE", "APPLY_NOW", "CONTACT_US"],
  APP: ["INSTALL_MOBILE_APP", "USE_APP", "PLAY_GAME", "DOWNLOAD", "SHOP_NOW", "BOOK_TRAVEL", "LEARN_MORE", "SIGN_UP", "SUBSCRIBE", "WATCH_MORE", "LISTEN_NOW", "ORDER_NOW"],
  PHONE_CALL: ["CALL_NOW"],
  FACEBOOK_PAGE: ["LEARN_MORE", "NO_BUTTON"],
  INSTAGRAM_PROFILE: ["LEARN_MORE", "NO_BUTTON"],
  NONE: ["NO_BUTTON", "LEARN_MORE"],
};

/** Advantage+ creative enhancements, opted into one by one (MAPI v22+). `ai`=generative AI feature. */
export const CREATIVE_ENHANCEMENTS = [
  { id: "visual_touch_ups", label: "Visual touch-ups", description: "Automatically crop and expand images to fit more placements.", appliesTo: ["image"], ai: false, defaultOn: true },
  { id: "text_improvements", label: "Text improvements", description: "Your text options may appear in different fields, like primary text, headline or description.", appliesTo: ["image", "video", "carousel"], ai: false, defaultOn: true },
  { id: "add_overlays", label: "Add overlays", description: "Add text from your ad, like your headline, on top of your image.", appliesTo: ["image", "carousel"], ai: false, defaultOn: true },
  { id: "relevant_comments", label: "Relevant comments", description: "Show a relevant comment below your ad.", appliesTo: ["image", "video", "carousel"], ai: false, defaultOn: true },
  { id: "enhance_cta", label: "Enhance CTA", description: "Pair key phrases from your ad with your call to action.", appliesTo: ["image", "video", "carousel"], ai: false, defaultOn: true },
  { id: "brightness_and_contrast", label: "Adjust brightness and contrast", description: "Adjust the brightness and contrast of your image.", appliesTo: ["image"], ai: false, defaultOn: true },
  { id: "image_templates", label: "Add image templates", description: "Place your image within a frame or template.", appliesTo: ["image"], ai: false, defaultOn: false },
  { id: "image_animation", label: "Image animation", description: "Add motion to images, like zooming or panning.", appliesTo: ["image"], ai: false, defaultOn: false },
  { id: "music", label: "Music", description: "Add music to your ad when it might perform better.", appliesTo: ["image", "carousel"], ai: false, defaultOn: true },
  { id: "add_site_links", label: "Add site links", description: "Show links to pages on your website below your ad.", appliesTo: ["image", "video"], ai: false, defaultOn: false },
  { id: "add_catalog_items", label: "Add catalog items", description: "Show items from your catalog below your image or video.", appliesTo: ["image", "video"], ai: false, defaultOn: false },
  { id: "reveal_details_over_time", label: "Reveal details over time", description: "Show details like your headline after people start viewing your ad.", appliesTo: ["video"], ai: false, defaultOn: false },
  { id: "show_spotlights", label: "Show spotlights", description: "Show highlights about your business, like ratings.", appliesTo: ["image", "video"], ai: false, defaultOn: false },
  { id: "dynamic_description", label: "Dynamic description", description: "Show different descriptions based on what's likely to perform best.", appliesTo: ["carousel"], ai: false, defaultOn: false },
  { id: "profile_end_card", label: "Profile end card", description: "Show your profile at the end of a carousel.", appliesTo: ["carousel"], ai: false, defaultOn: false },
  { id: "translate_text", label: "Translate text", description: "Translate your text into other languages.", appliesTo: ["image", "video", "carousel"], ai: true, defaultOn: false },
  { id: "generate_text", label: "Text generation", description: "Generate text variations based on your original text.", appliesTo: ["image", "video", "carousel"], ai: true, defaultOn: false },
  { id: "image_expansion", label: "Expand image", description: "Use generative AI to extend your image to fit more placements.", appliesTo: ["image"], ai: true, defaultOn: false },
  { id: "image_generation_background", label: "Generate backgrounds", description: "Generate backgrounds for product images.", appliesTo: ["image"], ai: true, defaultOn: false },
  { id: "video_generation", label: "Image to video", description: "Turn your images into a video with motion and music.", appliesTo: ["image"], ai: true, defaultOn: false },
] as const;
export type MetaCreativeEnhancement = (typeof CREATIVE_ENHANCEMENTS)[number]["id"];

/** Destination types for an ad (the "Destination" section of the ad). */
export const META_AD_DESTINATIONS = ["WEBSITE", "INSTANT_FORM", "MESSENGER", "WHATSAPP", "INSTAGRAM_DIRECT", "APP", "PHONE_CALL", "FACEBOOK_PAGE", "INSTAGRAM_PROFILE", "INSTANT_EXPERIENCE", "NONE"] as const;
export type MetaAdDestination = (typeof META_AD_DESTINATIONS)[number];

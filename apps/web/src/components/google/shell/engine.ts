// Google Ads (simulated) bridge to the engine's public Google namespace (@paperbid/engine `google`). OWNER: google ui-manage.
// google ui-create may import from here too (read-only).
//
//   import { spec, model, type GoogleCampaign } from "@/components/google/shell/engine";

import { google, market } from "@paperbid/engine";

export const spec = google.googleSpec;
export const model = google.googleModel;
export const upcomingEvents = market.upcomingEvents;
export { activeBanners, activeIncidents } from "@paperbid/engine";

export type EntityStatus = google.EntityStatus;
export type GoogleAd = google.GoogleAd;
export type GoogleAdGroup = google.GoogleAdGroup;
export type GoogleAdGroupCriterion = google.GoogleAdGroupCriterion;
export type GoogleAssetGroup = google.GoogleAssetGroup;
export type GoogleAssetLink = google.GoogleAssetLink;
export type GoogleCampaign = google.GoogleCampaign;
export type GoogleChangeEvent = google.GoogleChangeEvent;
export type GoogleRecommendation = google.GoogleRecommendation;
export type GoogleRecommendationType = google.GoogleRecommendationType;
export type GoogleResponsiveSearchAd = google.GoogleResponsiveSearchAd;
export type GoogleStatGrain = google.GoogleStatGrain;
export type KeywordMatchType = google.KeywordMatchType;

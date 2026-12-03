// OWNER: policy-chaos team. Zod schema for AdReviewInput (policy.preview query, API/MCP docs).
import { z } from "zod";

const str = z.string().max(5000);
const CREATIVE_TAGS = [
  "before_after", "text_heavy", "nudity", "suggestive", "violent", "shocking", "pinching_fat", "body_zoom", "fake_ui", "flashing",
  "low_quality", "alcohol", "tobacco", "weapon", "drugs", "celebrity", "minor", "money", "medical", "logo_third_party",
] as const;
const LANDING_STATUS = [
  "ok", "not_found", "server_error", "timeout", "dns_error", "redirect_offdomain", "under_construction", "geo_blocked", "login_wall",
  "malware", "cloaking", "popups_block_exit",
] as const;

export const adReviewInputSchema = z.object({
  platform: z.enum(["meta", "google"]),
  entity: z.string().max(50).optional(),
  adFormat: z.string().max(50).optional(),
  primaryTexts: z.array(str).max(20).optional(),
  headlines: z.array(str).max(20).optional(),
  longHeadlines: z.array(str).max(10).optional(),
  descriptions: z.array(str).max(10).optional(),
  displayPaths: z.array(z.string().max(50)).max(2).optional(),
  sitelinks: z.array(z.object({ text: str, description1: str.optional(), description2: str.optional(), assetId: z.string().optional() })).max(20).optional(),
  callouts: z.array(str).max(20).optional(),
  structuredSnippets: z.array(str).max(20).optional(),
  businessName: z.string().max(100).optional(),
  cta: z.string().max(50).optional(),
  fields: z
    .array(z.object({ field: z.string(), value: str, assetId: z.string().optional(), kind: z.string().optional() }))
    .max(50)
    .optional(),
  landingPage: z
    .object({
      finalUrl: z.string().max(2048),
      displayUrl: z.string().max(2048).optional(),
      status: z.enum(LANDING_STATUS).optional(),
      httpStatus: z.number().int().optional(),
      content: z.string().max(20000).optional(),
      mismatch: z.boolean().optional(),
      hasPrivacyPolicy: z.boolean().optional(),
      loadTimeSec: z.number().optional(),
    })
    .optional(),
  brand: z
    .object({
      name: z.string().optional(),
      vertical: z.string().optional(),
      website: z.string().optional(),
      description: z.string().optional(),
      policy: z.record(z.string(), z.unknown()).optional(),
      competitors: z.array(z.object({ name: z.string() })).optional(),
    })
    .optional(),
  specialAdCategories: z.array(z.enum(["NONE", "HOUSING", "EMPLOYMENT", "FINANCIAL_PRODUCTS_SERVICES", "ISSUES_ELECTIONS_POLITICS", "CREDIT"])).optional(),
  targeting: z
    .object({
      ageMin: z.number().int().min(13).max(65).optional(),
      ageMax: z.number().int().min(13).max(65).optional(),
      locations: z.array(z.string().length(2)).optional(),
      genders: z.array(z.enum(["male", "female", "all"])).optional(),
      interests: z.array(z.string()).optional(),
    })
    .optional(),
  creatives: z
    .array(
      z.object({
        id: z.string(),
        type: z.enum(["image", "video", "carousel_card", "html5"]),
        tags: z.array(z.enum(CREATIVE_TAGS)).optional(),
        overlayText: str.optional(),
        transcript: z.string().max(20000).optional(),
      }),
    )
    .max(30)
    .optional(),
  verification: z
    .object({
      identity: z.boolean().optional(),
      financialServices: z.boolean().optional(),
      political: z.boolean().optional(),
      healthcare: z.boolean().optional(),
      gambling: z.boolean().optional(),
      crypto: z.boolean().optional(),
      dating: z.boolean().optional(),
      trademarks: z.array(z.string()).optional(),
    })
    .optional(),
  accountHistory: z.object({ priorViolations: z.number().int().min(0), severeViolations: z.number().int().min(0).optional(), accountAgeDays: z.number().optional() }).optional(),
  subjectId: z.string().optional(),
});

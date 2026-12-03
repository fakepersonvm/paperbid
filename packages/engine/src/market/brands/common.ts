// OWNER: market team. Shared helpers for fictional brand specs.
import { image } from "../build.ts";
import type { ImageAsset } from "../types.ts";

/** Standard non-product creative set every fictional brand ships with (SVGs in apps/web/public/brands/<id>/). */
export function stdImages(id: string, alts: { hero: string; lifestyle: string; story: string; banner: string; promo: string }): ImageAsset[] {
  return [
    image(id, "hero.svg", "lifestyle", "1:1", alts.hero, 0.66),
    image(id, "lifestyle.svg", "lifestyle", "4:5", alts.lifestyle, 0.72),
    image(id, "story.svg", "lifestyle", "9:16", alts.story, 0.68),
    image(id, "banner.svg", "lifestyle", "1.91:1", alts.banner, 0.58),
    image(id, "promo.svg", "promo", "1:1", alts.promo, 0.62),
  ];
}

/** Common long-tail modifiers for ecommerce brands. */
export const ECOM_MODIFIERS = [
  { pattern: "best {kw}", volume: 0.12, bid: 1.08, intent: "commercial" as const },
  { pattern: "{kw} sale", volume: 0.07, bid: 1.12, intent: "transactional" as const, cvr: 1.15 },
  { pattern: "cheap {kw}", volume: 0.06, bid: 0.78, lp: 0.7, cvr: 0.65 },
  { pattern: "{kw} online", volume: 0.04, bid: 1.0, intent: "transactional" as const },
  { pattern: "{kw} black friday", volume: 0.03, bid: 1.25, intent: "transactional" as const, cvr: 1.2 },
  { pattern: "{kw} reviews", volume: 0.035, bid: 0.9, intent: "commercial" as const },
  { pattern: "{kw} brands", volume: 0.03, bid: 1.0, intent: "commercial" as const, cvr: 0.85 },
  { pattern: "{kw} on sale", volume: 0.03, bid: 1.1, intent: "transactional" as const },
];

/** Common modifiers for local service brands; {city} variants are added per brand. */
export const LOCAL_MODIFIERS = [
  { pattern: "{kw} near me", volume: 0.55, bid: 1.12, intent: "local" as const, cvr: 1.15 },
  { pattern: "best {kw}", volume: 0.08, bid: 1.05, intent: "commercial" as const },
  { pattern: "{kw} cost", volume: 0.06, bid: 0.85, intent: "commercial" as const, cvr: 0.7 },
  { pattern: "affordable {kw}", volume: 0.04, bid: 0.95, cvr: 0.9 },
  { pattern: "{kw} reviews", volume: 0.03, bid: 0.9, intent: "commercial" as const },
  { pattern: "{kw} open now", volume: 0.03, bid: 1.2, intent: "local" as const, cvr: 1.25 },
];

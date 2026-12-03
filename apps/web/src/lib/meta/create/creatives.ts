// OWNER: meta ui-create. Ad creatives (the Marketing API's AdCreative objects) for the Media library's
// "Ad creatives" tab: the payload the Create ad creative dialog sends to meta.creative.create, its
// inline checks, and a one-line summary per creative.
// Source (checked 2026-11-30): https://developers.facebook.com/docs/marketing-api/reference/ad-creative/
// (an ad account's creatives exist on their own; ads point at one with creative: {creative_id}).

import type { MetaCtaType } from "./engine.ts";
import { isValidUrl } from "./format.ts";

export interface CreativeDraft {
  name: string;
  media: { kind: "image" | "video"; id: string } | null;
  primaryText: string;
  headline: string;
  description: string;
  callToAction: MetaCtaType;
  url: string;
  pageId: string | null;
  instagramAccountId: string | null;
}

export function emptyCreativeDraft(pageId: string | null, instagramAccountId: string | null): CreativeDraft {
  return { name: "", media: null, primaryText: "", headline: "", description: "", callToAction: "LEARN_MORE", url: "", pageId, instagramAccountId };
}

/** Inline errors keyed by field, in the order the dialog shows them. Empty when the draft can be sent. */
export function creativeDraftErrors(d: CreativeDraft): Partial<Record<"media" | "url" | "pageId", string>> {
  const e: Partial<Record<"media" | "url" | "pageId", string>> = {};
  if (!d.pageId) e.pageId = "Choose a Facebook Page. Ads run from a Page.";
  if (!d.media) e.media = "Choose an image or video from your media library.";
  if (!d.url.trim()) e.url = "Enter the website URL people go to when they click your ad.";
  else if (!isValidUrl(d.url.trim())) e.url = "Enter a valid URL, like https://example.com.";
  return e;
}

/** meta.creative.create payload for a single image or video creative that sends people to a website. */
export function creativePayload(accountId: string, d: CreativeDraft) {
  const text = (s: string) => (s.trim() ? [s.trim()] : []);
  return {
    accountId,
    ...(d.name.trim() ? { name: d.name.trim() } : {}),
    creative: {
      format: d.media?.kind === "video" ? ("SINGLE_VIDEO" as const) : ("SINGLE_IMAGE" as const),
      media: d.media ? [{ kind: d.media.kind, id: d.media.id }] : [],
      primaryTexts: text(d.primaryText),
      headlines: text(d.headline),
      descriptions: text(d.description),
      callToAction: d.callToAction,
      destination: { type: "WEBSITE" as const, url: d.url.trim() },
    },
    identity: { pageId: d.pageId, instagramAccountId: d.instagramAccountId, useFacebookPageForInstagram: !d.instagramAccountId },
  };
}

/** Short description of a creative's content for the list ("Single image · Shop the sale"). */
export function creativeSummary(spec: { format: string; headlines: string[]; primaryTexts: string[] }, formatLabel: (f: string) => string): string {
  const line = spec.headlines[0] || spec.primaryTexts[0] || "";
  return [formatLabel(spec.format), line].filter(Boolean).join(" · ");
}

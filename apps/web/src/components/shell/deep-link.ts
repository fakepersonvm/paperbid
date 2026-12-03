// Deep links from notifications / activity into platform UIs. URL shapes mirror the real
// products so platform teams can route them (verified 2026-11 against live UIs):
//   Meta Ads Manager: adsmanager.facebook.com/adsmanager/manage/campaigns?act=<id>&selected_campaign_ids=<id>
//   Google Ads:       ads.google.com/aw/campaigns?campaignId=<id>, /aw/adgroups?..., /aw/ads?adGroupId=...
// Simulated equivalents:
//   /meta/adsmanager/manage/{campaigns|adsets|ads}?act=<digits>&selected_{campaign|adset|ad}_ids=<id>
//   /google/aw/{campaigns|adgroups|ads|keywords}?campaignId=|adGroupId=|adId=|keywordId=
// Unknown kinds fall back to the platform root. OWNER: shell team.

import type { Notification, Platform } from "@paperbid/engine";

const META_KINDS: Record<string, { tab: string; param: string }> = {
  campaign: { tab: "campaigns", param: "selected_campaign_ids" },
  adset: { tab: "adsets", param: "selected_adset_ids" },
  ad_set: { tab: "adsets", param: "selected_adset_ids" },
  ad: { tab: "ads", param: "selected_ad_ids" },
};

const GOOGLE_KINDS: Record<string, { page: string; param: string }> = {
  campaign: { page: "campaigns", param: "campaignId" },
  adgroup: { page: "adgroups", param: "adGroupId" },
  ad_group: { page: "adgroups", param: "adGroupId" },
  ad: { page: "ads", param: "adId" },
  keyword: { page: "keywords", param: "keywordId" },
  asset_group: { page: "assetgroups", param: "assetGroupId" },
};

/** Entry routes for each simulated platform. */
export const PLATFORM_HOME: Record<Platform, string> = {
  meta: "/meta",
  google: "/google",
};

export function refHref(platform: Platform | "system", ref?: { kind: string; id: string }, accountId?: string): string {
  if (platform === "system") {
    if (ref?.kind === "scenario") return `/learn?scenario=${encodeURIComponent(ref.id)}`;
    if (ref?.kind === "account" || ref?.kind === "billing") return "/settings";
    return "/home";
  }
  if (ref?.kind === "account" || ref?.kind === "billing") {
    return platform === "meta" ? "/meta/billing" : "/google/aw/billing";
  }
  if (platform === "meta") {
    const m = ref ? META_KINDS[ref.kind] : undefined;
    const qs = new URLSearchParams();
    if (accountId) qs.set("act", accountId.replace(/^act_/, ""));
    if (m && ref) qs.set(m.param, ref.id);
    const q = qs.toString();
    return `/meta/adsmanager/manage/${m?.tab ?? "campaigns"}${q ? `?${q}` : ""}`;
  }
  const g = ref ? GOOGLE_KINDS[ref.kind] : undefined;
  if (!g || !ref) return PLATFORM_HOME.google;
  return `/google/aw/${g.page}?${g.param}=${encodeURIComponent(ref.id)}`;
}

export const notificationHref = (n: Notification) => refHref(n.platform, n.ref, n.accountId);

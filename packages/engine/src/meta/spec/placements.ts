// OWNER: meta-spec. Placements: Advantage+ placements vs manual placements, all positions.
//
// Sources (verified 2026-11-30 unless marked UNCONFIRMED; see the re-check notes below):
// Re-check method (2026-11-30): facebook.com/business/help pages return an error page to curl and
// headless fetches, so each article was read through Meta's own Help Center search API (the help
// article tool of the official Meta Ads connector), which returns the article text and its URL.
// - Meta Business Help Center, "About Advantage+ placements" / "Available placements by objective"
//   https://www.facebook.com/business/help/196554084569964 (confirmed "About Advantage+ placements")
//   https://www.facebook.com/business/help/175741192481247 (confirmed "Choose ad placements")
//   Replace 965529646866485 and 279271845888065, which did not surface. Confirmed 2026-11-30: Sales,
//   Leads and App promotion now default to Advantage+ placements with manual selection removed (only
//   exclusions through placement controls, which turns Advantage+ off); Awareness, Traffic and
//   Engagement keep manual placements (see "What's new in placement settings" below). "Allow limited spending to excluded placements" lets up to 5%
//   of budget reach excluded placements. Platforms: Facebook, Messenger, Instagram, WhatsApp, Audience
//   Network, Threads.
// - Marketing API targeting spec: publisher_platforms, facebook_positions, instagram_positions,
//   audience_network_positions, messenger_positions, threads_positions, whatsapp_positions
//   https://developers.facebook.com/docs/marketing-api/audiences/reference/placement-targeting
// - Threads ads opened to all advertisers in 2025; WhatsApp Status ads launched in the Updates tab (2025).
//   https://www.facebook.com/business/news (2025 announcements)
// - Meta Business Help Center, "What's new in placement settings in Meta Ads Manager"
//   https://www.facebook.com/business/help/1546753450586085 (read 2026-11-30 through Meta's Help Center search,
//   rolling out gradually): for Leads, App promotion and Sales "you no longer choose placements manually at the ad
//   set level"; "campaigns using the Awareness, Traffic and Engagement objectives aren't affected by this change".
//   Placement control moves to account controls: account-level placement exclusions "by objective" are available
//   for all six objectives and apply to every campaign in the account with that objective, next to the account-wide
//   controls (Audience Network, Marketplace, right column). Some secondary coverage (Jon Loomer, relevantaudience.com)
//   also listed Engagement; Meta's own article does not, so the sim follows Meta. Ad sets that already had manual
//   placements keep them until edited (the sim grandfathers them, as the gradual rollout did).
// - "How to allow limited spending on placements" https://www.facebook.com/business/help/754604704121371
//   (confirmed 2026-11-30): up to 5% of budget may reach excluded placements; excluding a placement turns
//   Advantage+ off.
// - Marketing API "Opt out with limited spend" for excluded placements (Sales and Leads):
//   https://developers.facebook.com/blog/post/2025/10/08/introducing-limited-spend-on-excluded-placements-in-marketing-api/
// UI groups match the Ads Manager "Placements" section (manual placements).

/**
 * "Allow limited spending to excluded placements" (Help Center 754604704121371 and 1462437878221374, read 2026-11-30
 * through Meta's Help Center search; Marketing API field placement_soft_opt_out, developers blog 2025-10-08). For
 * Sales, Leads, Traffic, Engagement and App promotion: when placements are excluded, Meta "aim[s] to only spend a total
 * of up to 5% of your budget on excluded placements when it's likely to improve performance". Ads Manager selects it
 * by default for eligible advertisers when you exclude placements; the Marketing API doesn't opt you in. Placements
 * with limited spending show up in the placement breakdown.
 */
export const LIMITED_SPEND = {
  /** Total share of the ad set's delivery that may go to excluded placements. */
  maxShare: 0.05,
  objectives: ["OUTCOME_SALES", "OUTCOME_LEADS", "OUTCOME_TRAFFIC", "OUTCOME_ENGAGEMENT", "OUTCOME_APP_PROMOTION"] as readonly string[],
  label: "Allow limited spending to excluded placements",
  help: "We'll aim to spend a total of up to 5% of your budget on excluded placements when it's likely to improve performance.",
  source: "https://www.facebook.com/business/help/754604704121371",
  verified: "2026-11-30",
} as const;

/** Objectives whose ad sets can no longer choose placements manually: placement control is only exclusions, set in
 * the ad account's placement controls by objective (Help Center 1546753450586085). Awareness, Traffic and Engagement
 * keep manual placements. */
export const MANUAL_PLACEMENTS_REMOVED_OBJECTIVES: readonly string[] = ["OUTCOME_SALES", "OUTCOME_LEADS", "OUTCOME_APP_PROMOTION"];

export const META_PUBLISHER_PLATFORMS = ["facebook", "instagram", "audience_network", "messenger", "threads", "whatsapp"] as const;
export type MetaPublisherPlatform = (typeof META_PUBLISHER_PLATFORMS)[number];

export const PUBLISHER_PLATFORM_LABELS: Record<MetaPublisherPlatform, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  audience_network: "Audience Network",
  messenger: "Messenger",
  threads: "Threads",
  whatsapp: "WhatsApp",
};

/** Placement position ids are "<platform>:<position>" to stay unique across platforms. */
export const META_PLACEMENT_POSITIONS = [
  "facebook:feed",
  "facebook:profile_feed",
  "facebook:marketplace",
  "facebook:video_feeds",
  "facebook:right_hand_column",
  "facebook:business_explore",
  "facebook:notification",
  "facebook:story",
  "facebook:facebook_reels",
  "facebook:facebook_reels_overlay",
  "facebook:instream_video",
  "facebook:search",
  "instagram:stream",
  "instagram:profile_feed",
  "instagram:explore",
  "instagram:explore_home",
  "instagram:story",
  "instagram:reels",
  "instagram:profile_reels",
  "instagram:ig_search",
  "messenger:messenger_home",
  "messenger:sponsored_messages",
  "threads:threads_stream",
  "whatsapp:status",
  "audience_network:classic",
  "audience_network:rewarded_video",
] as const;
export type MetaPlacementPosition = (typeof META_PLACEMENT_POSITIONS)[number];

export const PLACEMENT_GROUPS = ["feeds", "stories_status_reels", "instream", "search", "messages", "apps_and_sites"] as const;
export type MetaPlacementGroup = (typeof PLACEMENT_GROUPS)[number];

export const PLACEMENT_GROUP_INFO: Record<MetaPlacementGroup, { label: string; description: string }> = {
  feeds: { label: "Feeds", description: "Appear in the main scrolling feeds where people spend most of their time." },
  stories_status_reels: { label: "Stories, Status, Reels", description: "Full-screen vertical ads that play between stories, status updates and reels." },
  instream: { label: "In-stream ads for videos and reels", description: "Short ad breaks shown around the videos and reels people are already watching." },
  search: { label: "Search results", description: "Show up alongside results when people search on Facebook or Instagram." },
  messages: { label: "Messages", description: "Reach people inside their message threads, including those who have chatted with you before." },
  apps_and_sites: { label: "Apps and sites", description: "Extend delivery to partner apps and websites outside Meta's own platforms." },
};

export interface MetaPlacementInfo {
  id: MetaPlacementPosition;
  platform: MetaPublisherPlatform;
  /** API position value. */
  position: string;
  label: string;
  group: MetaPlacementGroup;
  /** Recommended aspect ratio for media in this placement. */
  aspectRatio: "1:1" | "4:5" | "9:16" | "1.91:1" | "16:9";
  supportsImage: boolean;
  supportsVideo: boolean;
  supportsCarousel: boolean;
  /** Relative CPM factor used by delivery (1 = Facebook Feed). Simulated, not a Meta number. */
  cpmFactor: number;
  /** Relative share of Advantage+ placements inventory (simulated). */
  inventoryWeight: number;
  /** Not available for these objectives. */
  excludedObjectives?: string[];
  /** Requires a video creative. */
  videoOnly?: boolean;
}

const p = (
  id: MetaPlacementPosition,
  label: string,
  group: MetaPlacementGroup,
  aspectRatio: MetaPlacementInfo["aspectRatio"],
  cpmFactor: number,
  inventoryWeight: number,
  extra: Partial<MetaPlacementInfo> = {},
): MetaPlacementInfo => {
  const [platform, position] = id.split(":") as [MetaPublisherPlatform, string];
  return { id, platform, position, label, group, aspectRatio, supportsImage: true, supportsVideo: true, supportsCarousel: true, cpmFactor, inventoryWeight, ...extra };
};

export const PLACEMENTS: Record<MetaPlacementPosition, MetaPlacementInfo> = {
  "facebook:feed": p("facebook:feed", "Facebook Feed", "feeds", "4:5", 1, 22),
  "facebook:profile_feed": p("facebook:profile_feed", "Facebook profile feed", "feeds", "4:5", 0.8, 2),
  "facebook:marketplace": p("facebook:marketplace", "Facebook Marketplace", "feeds", "1:1", 0.7, 5),
  "facebook:video_feeds": p("facebook:video_feeds", "Facebook video feeds", "feeds", "4:5", 0.75, 3, { supportsImage: false, videoOnly: true }),
  "facebook:right_hand_column": p("facebook:right_hand_column", "Facebook right column", "feeds", "1:1", 0.35, 3, { supportsVideo: false }),
  "facebook:business_explore": p("facebook:business_explore", "Facebook Business Explore", "feeds", "1:1", 0.6, 1),
  "facebook:notification": p("facebook:notification", "Facebook notifications", "feeds", "1:1", 0.5, 1, { supportsCarousel: false }),
  "facebook:story": p("facebook:story", "Facebook Stories", "stories_status_reels", "9:16", 0.7, 6),
  "facebook:facebook_reels": p("facebook:facebook_reels", "Facebook Reels", "stories_status_reels", "9:16", 0.65, 7),
  "facebook:facebook_reels_overlay": p("facebook:facebook_reels_overlay", "Ads on Facebook Reels", "instream", "9:16", 0.45, 2, { supportsCarousel: false }),
  "facebook:instream_video": p("facebook:instream_video", "Facebook in-stream videos", "instream", "16:9", 0.6, 2, { supportsImage: true, supportsCarousel: false }),
  "facebook:search": p("facebook:search", "Facebook search results", "search", "1:1", 0.9, 1),
  "instagram:stream": p("instagram:stream", "Instagram feed", "feeds", "4:5", 1.35, 14),
  "instagram:profile_feed": p("instagram:profile_feed", "Instagram profile feed", "feeds", "4:5", 1.1, 2),
  "instagram:explore": p("instagram:explore", "Instagram Explore", "feeds", "4:5", 1.05, 3),
  "instagram:explore_home": p("instagram:explore_home", "Instagram Explore home", "feeds", "1:1", 1.0, 2),
  "instagram:story": p("instagram:story", "Instagram Stories", "stories_status_reels", "9:16", 1.0, 9),
  "instagram:reels": p("instagram:reels", "Instagram Reels", "stories_status_reels", "9:16", 0.95, 10),
  "instagram:profile_reels": p("instagram:profile_reels", "Instagram profile reels", "stories_status_reels", "9:16", 0.8, 1, { supportsImage: false, videoOnly: true, supportsCarousel: false }),
  "instagram:ig_search": p("instagram:ig_search", "Instagram search results", "search", "4:5", 1.0, 1),
  "messenger:messenger_home": p("messenger:messenger_home", "Messenger inbox", "messages", "1.91:1", 0.5, 1, { supportsVideo: false }),
  "messenger:sponsored_messages": p("messenger:sponsored_messages", "Messenger sponsored messages", "messages", "1.91:1", 1.2, 0, { excludedObjectives: ["OUTCOME_AWARENESS", "OUTCOME_APP_PROMOTION"] }),
  "threads:threads_stream": p("threads:threads_stream", "Threads feed", "feeds", "4:5", 0.6, 2),
  "whatsapp:status": p("whatsapp:status", "WhatsApp Status", "stories_status_reels", "9:16", 0.55, 2, { supportsCarousel: false }),
  "audience_network:classic": p("audience_network:classic", "Audience Network native, banner and interstitial", "apps_and_sites", "1.91:1", 0.25, 5),
  "audience_network:rewarded_video": p("audience_network:rewarded_video", "Audience Network rewarded videos", "apps_and_sites", "16:9", 0.35, 1, { supportsImage: false, videoOnly: true, supportsCarousel: false }),
};

/** Positions Advantage+ placements uses (everything eligible except sponsored messages). */
export const ADVANTAGE_PLACEMENTS_DEFAULT: MetaPlacementPosition[] = META_PLACEMENT_POSITIONS.filter((id) => id !== "messenger:sponsored_messages");

export const META_DEVICES = ["all", "mobile", "desktop"] as const;
export type MetaDevice = (typeof META_DEVICES)[number];

export const PLACEMENT_LABELS = {
  advantage: "Advantage+ placements (recommended)",
  advantageDescription:
    "Let Meta pick where your ads appear. Your budget is spread across every eligible placement and shifted toward the ones getting the best results, which usually lowers your cost per result.",
  manual: "Manual placements",
  manualDescription: "Pick each placement yourself. Leaving more placements switched on gives the system more room to find your audience at a good price.",
} as const;

/** Brand safety: inventory filter levels for Facebook in-stream, Audience Network and Reels overlay. */
export const INVENTORY_FILTERS = [
  { id: "EXPANDED", label: "Expanded inventory", description: "Widest reach: ads can run next to any content that meets Meta's monetization rules." },
  { id: "MODERATE", label: "Moderate inventory", description: "Skips content that is moderately sensitive." },
  { id: "LIMITED", label: "Limited inventory", description: "Skips more sensitive content and every live video, at the cost of some reach." },
] as const;
export type MetaInventoryFilter = (typeof INVENTORY_FILTERS)[number]["id"];

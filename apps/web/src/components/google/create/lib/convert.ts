// Convert stored Google entities back into editor drafts (campaign settings, ad editors, asset groups) and
// diff drafts into the update commands of docs/platforms/google.md §3. Pure; no React. OWNER: google ui-create.
import {
  GEO_TARGETS,
  emptyGoogleState,
  type GoogleAd,
  type GoogleAsset,
  type GoogleAssetFieldType,
  type GoogleAssetGroup,
  type GoogleCampaign,
  type GoogleState,
  type SimImage,
  type RsaHeadlinePin,
  type RsaDescriptionPin,
  type Brand,
} from "./engine.ts";
import { biddingPayload, emptyAssetGroup, emptyCreative, expandSchedule, initialDraft, locationsPayload, defaultCreativeFormat, type AssetGroupDraft, type CreativeDraft, type RsaDraft, type SchedulePeriod, type WizardDraft } from "./wizard.ts";
import type { ImageChoice, VideoChoice } from "./images.ts";
import { fieldForDimensions } from "./images.ts";

const money = (v: number | null | undefined) => (v == null ? "" : String(v));

/** Image asset id -> ImageChoice (for editors). */
export function imageChoiceFromAsset(a: GoogleAsset | undefined, fieldType?: GoogleAssetFieldType): ImageChoice | null {
  if (!a || a.data.type !== "IMAGE") return null;
  const image = (a.data as { image: SimImage }).image;
  return { key: `asset:${a.id}`, assetId: a.id, image, fieldType: fieldType ?? fieldForDimensions(image.width, image.height) };
}

export function videoChoiceFromAsset(a: GoogleAsset | undefined): VideoChoice | null {
  if (!a || a.data.type !== "YOUTUBE_VIDEO") return null;
  const v = a.data;
  return { assetId: a.id, youtubeVideoId: v.youtubeVideoId, title: v.title, durationSeconds: v.durationSeconds, orientation: v.orientation };
}

export function rsaDraftFromAd(ad: GoogleAd): RsaDraft | null {
  if (ad.type !== "RESPONSIVE_SEARCH_AD") return null;
  return {
    headlines: ad.headlines.map((h) => ({ text: h.text, pinnedField: (h.pinnedField ?? null) as RsaHeadlinePin | null })),
    descriptions: ad.descriptions.map((h) => ({ text: h.text, pinnedField: (h.pinnedField ?? null) as RsaDescriptionPin | null })),
    path1: ad.path1 ?? "",
    path2: ad.path2 ?? "",
    finalUrl: ad.finalUrls[0] ?? "",
  };
}

const texts = (arr: Array<{ text: string }> | undefined) => (arr?.length ? arr.map((x) => x.text) : [""]);

export function creativeDraftFromAd(ad: GoogleAd, g: GoogleState): CreativeDraft {
  const img = (ids: string[] | undefined, f: GoogleAssetFieldType) => (ids ?? []).map((id) => imageChoiceFromAsset(g.assets[id], f)).filter((x): x is ImageChoice => !!x);
  const vids = (ids: string[] | undefined) => (ids ?? []).map((id) => videoChoiceFromAsset(g.assets[id])).filter((x): x is VideoChoice => !!x);
  const base = emptyCreative("IMAGE", ad.finalUrls[0] ?? "");
  base.name = ad.name ?? "";
  switch (ad.type) {
    case "RESPONSIVE_DISPLAY_AD":
      return { ...base, format: "DISPLAY", headlines: texts(ad.headlines), longHeadlines: [ad.longHeadline.text], descriptions: texts(ad.descriptions), businessName: ad.businessName, callToAction: ad.callToActionText ?? "Automated", images: [...img(ad.marketingImageAssetIds, "MARKETING_IMAGE"), ...img(ad.squareMarketingImageAssetIds, "SQUARE_MARKETING_IMAGE"), ...img(ad.portraitMarketingImageAssetIds, "PORTRAIT_MARKETING_IMAGE")], logos: [...img(ad.squareLogoImageAssetIds, "LOGO"), ...img(ad.logoImageAssetIds, "LANDSCAPE_LOGO")], videos: vids(ad.youtubeVideoAssetIds) };
    case "DEMAND_GEN_MULTI_ASSET_AD":
      return { ...base, format: "IMAGE", headlines: texts(ad.headlines), descriptions: texts(ad.descriptions), businessName: ad.businessName, callToAction: ad.callToActionText ?? "Automated", logos: img(ad.logoImageAssetIds, "LOGO"), images: [...img(ad.marketingImageAssetIds, "MARKETING_IMAGE"), ...img(ad.squareMarketingImageAssetIds, "SQUARE_MARKETING_IMAGE"), ...img(ad.portraitMarketingImageAssetIds, "PORTRAIT_MARKETING_IMAGE"), ...img(ad.tallPortraitMarketingImageAssetIds, "TALL_PORTRAIT_MARKETING_IMAGE")] };
    case "DEMAND_GEN_VIDEO_RESPONSIVE_AD":
      return { ...base, format: "VIDEO", headlines: texts(ad.headlines), longHeadlines: texts(ad.longHeadlines), descriptions: texts(ad.descriptions), businessName: ad.businessName, callToAction: ad.callToActionText ?? "Automated", logos: img(ad.logoImageAssetIds, "LOGO"), videos: vids(ad.youtubeVideoAssetIds) };
    case "DEMAND_GEN_PRODUCT_AD":
      return { ...base, format: "PRODUCT", headlines: texts(ad.headlines), descriptions: texts(ad.descriptions), businessName: ad.businessName, callToAction: ad.callToActionText ?? "Automated", logos: img(ad.logoImageAssetIds, "LOGO") };
    case "DEMAND_GEN_CAROUSEL_AD":
      return {
        ...base,
        format: "CAROUSEL",
        headlines: [ad.headline],
        descriptions: [ad.description],
        businessName: ad.businessName,
        callToAction: ad.callToActionText ?? "Automated",
        logos: ad.logoImageAssetId ? img([ad.logoImageAssetId], "LOGO") : [],
        cards: ad.cards.map((c) => ({ headline: c.headline, finalUrl: c.finalUrl, callToAction: c.callToActionText ?? "Automated", image: imageChoiceFromAsset(g.assets[c.marketingImageAssetId ?? c.squareMarketingImageAssetId ?? c.portraitMarketingImageAssetId ?? ""]) })),
      };
    case "VIDEO_RESPONSIVE_AD":
      return { ...base, format: "RESPONSIVE", headlines: texts(ad.headlines), longHeadlines: texts(ad.longHeadlines), descriptions: texts(ad.descriptions), callToAction: ad.callToAction ?? "Automated", videos: vids(ad.youtubeVideoAssetIds), displayUrl: ad.displayUrl ?? "" };
    case "IN_STREAM_VIDEO_AD":
    case "NON_SKIPPABLE_VIDEO_AD":
    case "BUMPER_AD":
      return { ...base, format: ad.type === "IN_STREAM_VIDEO_AD" ? "IN_STREAM" : ad.type === "BUMPER_AD" ? "BUMPER" : "NON_SKIPPABLE", callToAction: ad.callToAction ?? "Automated", videos: vids(ad.youtubeVideoAssetIds), displayUrl: ad.displayUrl ?? "" };
    case "IN_FEED_VIDEO_AD":
      return { ...base, format: "IN_FEED", headlines: [ad.headline], descriptions: [ad.description1, ad.description2 ?? ""], videos: vids(ad.youtubeVideoAssetIds) };
    case "APP_AD":
    case "APP_ENGAGEMENT_AD":
    case "APP_PRE_REGISTRATION_AD":
      return { ...base, format: "APP", headlines: texts(ad.headlines), descriptions: texts(ad.descriptions), images: (ad.imageAssetIds ?? []).map((id) => imageChoiceFromAsset(g.assets[id])).filter((x): x is ImageChoice => !!x), videos: vids(ad.youtubeVideoAssetIds) };
    default:
      return base;
  }
}

/** Rebuild an asset group draft from its asset links, signals and listing tree. */
export function assetGroupDraftFromState(ag: GoogleAssetGroup, g: GoogleState): AssetGroupDraft & { linkIds: Record<string, string> } {
  const d = emptyAssetGroup(ag.finalUrls[0] ?? "", "");
  const linkIds: Record<string, string> = {};
  const links = Object.values(g.assetLinks).filter((l) => l.level === "ASSET_GROUP" && l.ownerId === ag.id && l.status !== "REMOVED");
  const h: string[] = [];
  const lh: string[] = [];
  const ds: string[] = [];
  for (const l of links) {
    const a = g.assets[l.assetId];
    if (!a) continue;
    const key = `${l.fieldType}:${a.id}`;
    linkIds[key] = l.id;
    if (a.data.type === "TEXT") {
      if (l.fieldType === "HEADLINE") h.push(a.data.text);
      else if (l.fieldType === "LONG_HEADLINE") lh.push(a.data.text);
      else if (l.fieldType === "DESCRIPTION") ds.push(a.data.text);
      else if (l.fieldType === "BUSINESS_NAME") d.businessName = a.data.text;
    } else if (a.data.type === "IMAGE") {
      const c = imageChoiceFromAsset(a, l.fieldType);
      if (c) (l.fieldType === "LOGO" || l.fieldType === "LANDSCAPE_LOGO" ? d.logos : d.images).push(c);
    } else if (a.data.type === "YOUTUBE_VIDEO") {
      const v = videoChoiceFromAsset(a);
      if (v) d.videos.push(v);
    } else if (a.data.type === "CALL_TO_ACTION") d.callToAction = a.data.callToAction;
  }
  const signals = Object.values(g.assetGroupSignals).filter((s) => s.assetGroupId === ag.id);
  const tree = Object.values(g.listingGroups).filter((l) => l.ownerKind === "ASSET_GROUP" && l.ownerId === ag.id);
  const included = tree.filter((l) => l.type === "UNIT_INCLUDED" && l.dimension?.value);
  return {
    ...d,
    name: ag.name,
    path1: ag.path1 ?? "",
    path2: ag.path2 ?? "",
    headlines: h.length ? h : ["", "", ""],
    longHeadlines: lh.length ? lh : [""],
    descriptions: ds.length ? ds : ["", ""],
    searchThemes: signals.flatMap((s) => (s.signal.kind === "SEARCH_THEME" ? [s.signal.text] : [])),
    audienceId: signals.find((s) => s.signal.kind === "AUDIENCE")?.signal.kind === "AUDIENCE" ? (signals.find((s) => s.signal.kind === "AUDIENCE")!.signal as { audienceId: string }).audienceId : null,
    listing: included.length && included[0]!.dimension ? { mode: "SELECTED", dimension: included[0]!.dimension.kind, values: included.map((l) => l.dimension!.value!) } : { mode: "ALL", dimension: "PRODUCT_BRAND", values: [] },
    linkIds,
  };
}

const DAY_ORDER = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

/** Campaign -> wizard draft (used by the campaign settings editor so it can reuse the creation steps). */
export function campaignToDraft(c: GoogleCampaign, g: GoogleState, today: string, brand?: Brand | null): WizardDraft {
  const d = initialDraft({ today, website: brand?.website ?? "", businessName: brand?.identity?.businessName ?? brand?.name ?? "" });
  const crit = Object.values(g.campaignCriteria).filter((x) => x.campaignId === c.id && x.status !== "REMOVED");
  const locs = crit.flatMap((x) => (x.target.kind === "LOCATION" ? [{ id: x.target.geoTargetConstantId, negative: x.negative }] : []));
  const pos = locs.filter((l) => !l.negative).map((l) => l.id);
  const preset: WizardDraft["locationPreset"] = pos.length === 0 ? "ALL" : pos.length === 1 && pos[0] === 2840 ? "US" : pos.length === 2 && pos.includes(2840) && pos.includes(2124) ? "US_CA" : "CUSTOM";
  const name = (id: number) => GEO_TARGETS.find((x) => x.id === id)?.canonicalName ?? `Location ${id}`;
  const schedule: SchedulePeriod[] = crit
    .flatMap((x) => (x.target.kind === "AD_SCHEDULE" ? [x.target] : []))
    .sort((a, b) => DAY_ORDER.indexOf(a.dayOfWeek) - DAY_ORDER.indexOf(b.dayOfWeek))
    .map((t) => ({ day: t.dayOfWeek, start: hhmm(t.startHour, t.startMinute), end: hhmm(t.endHour, t.endMinute) }));
  const b = c.bidding;
  const budget = g.budgets[c.budgetId];
  const nca = c.conversionGoals.customerAcquisition;
  return {
    ...d,
    objective: c.objective,
    type: c.type,
    subtype: c.subtype,
    name: c.name,
    goals: { useAccountDefault: c.conversionGoals.useAccountDefault, selected: c.conversionGoals.goals.map((x) => ({ category: x.category, origin: x.origin })) },
    customerAcquisition: { enabled: !!nca && nca.mode !== "BID_EQUALLY", mode: nca?.mode === "ONLY_BID_FOR_NEW_CUSTOMERS" ? "ONLY_BID_FOR_NEW_CUSTOMERS" : "BID_HIGHER_FOR_NEW_CUSTOMERS", newCustomerValue: money(nca?.newCustomerValue) },
    merchant: { merchantId: c.shopping?.merchantId || c.performanceMax?.merchant?.merchantId || c.demandGen?.merchant?.merchantId || null, feedLabel: c.shopping?.feedLabel ?? c.performanceMax?.merchant?.feedLabel ?? null, enableLocal: c.shopping?.enableLocal ?? c.performanceMax?.merchant?.enableLocal ?? false },
    app: { appStore: c.app?.appStore ?? "GOOGLE_PLAY", appId: c.app?.appId ?? "", appName: c.app?.appId ?? "" },
    focus: (b.focus as WizardDraft["focus"]) ?? (b.type === "MAXIMIZE_CONVERSIONS" ? "CONVERSIONS" : b.type === "MAXIMIZE_CONVERSION_VALUE" ? "CONVERSION_VALUE" : b.type === "MAXIMIZE_CLICKS" ? "CLICKS" : b.type === "TARGET_IMPRESSION_SHARE" ? "IMPRESSION_SHARE" : null),
    bidType: c.type === "SEARCH" ? (b.type === "MANUAL_CPC" ? "MANUAL_CPC" : null) : c.type === "DEMAND_GEN" || c.type === "PERFORMANCE_MAX" ? null : b.type,
    setTarget: b.targetCpa != null || b.targetRoas != null || (c.type === "DEMAND_GEN" && b.type === "TARGET_CPC"),
    targetCpa: money(b.targetCpa),
    targetRoasPct: b.targetRoas != null ? String(Math.round(b.targetRoas * 10000) / 100) : "",
    maxCpcLimit: money(b.maxCpcBidLimit),
    tis: { location: b.targetImpressionShare?.location ?? "ANYWHERE_ON_PAGE", percent: b.targetImpressionShare ? String(Math.round(b.targetImpressionShare.fraction * 100)) : "65", maxCpc: money(b.targetImpressionShare?.maxCpcBidLimit) },
    targetCpm: money(b.targetCpm),
    targetCpv: money(b.targetCpv),
    targetCpc: money(b.targetCpc),
    portfolioId: b.portfolioId,
    networks: { search: c.networkSettings.targetGoogleSearch, partners: c.networkSettings.targetSearchNetwork, display: c.networkSettings.targetContentNetwork },
    locationPreset: preset,
    locations: [...(preset === "CUSTOM" ? locs.filter((l) => !l.negative) : []), ...locs.filter((l) => l.negative)].map((l) => ({ id: l.id, name: name(l.id), negative: l.negative })),
    geoTargetType: c.geoTargetTypeSetting.positiveGeoTargetType,
    languages: crit.flatMap((x) => (x.target.kind === "LANGUAGE" ? [x.target.languageConstantId] : [])),
    broadMatch: c.search?.broadMatchForAllKeywords ?? false,
    // Local Services: weekly budget = average daily budget x 7 (Google divides weekly budgets by 7).
    localServices: c.localServices ? { jobTypes: [...c.localServices.jobTypes], messageLeads: c.localServices.messageLeads, bookingLeads: c.localServices.bookingLeads, weeklyBudget: money(budget?.amount != null ? Math.round(budget.amount * 7 * 100) / 100 : null) } : d.localServices,
    startDate: c.startDate,
    endDate: c.endDate,
    schedule,
    devices: c.performanceMax?.devices ?? [],
    ageRanges: c.performanceMax?.ageRanges ?? [],
    genders: c.performanceMax?.genders ?? [],
    trackingTemplate: c.trackingTemplate ?? "",
    finalUrlSuffix: c.finalUrlSuffix ?? "",
    brandExclusionListIds: c.performanceMax?.brandExclusionSetIds ?? c.search?.aiMax.brandExclusionSetIds ?? [],
    negativeKeywordListIds: c.sharedSetIds.filter((id) => g.sharedSets[id]?.type === "NEGATIVE_KEYWORDS"),
    frequencyCap: c.frequencyCaps[0] ? { enabled: true, events: String(c.frequencyCaps[0].events), timeUnit: c.frequencyCaps[0].timeUnit } : d.frequencyCap,
    inventoryType: c.inventoryType,
    videoNetworks: c.video?.networks ?? d.videoNetworks,
    targetFrequency: String(c.video?.targetFrequency?.count ?? 2),
    shopping: { priority: c.shopping?.campaignPriority ?? 0, inventoryFilter: c.shopping?.inventoryFilter[0]?.value ?? "" },
    pmax: c.performanceMax
      ? { finalUrlExpansion: c.performanceMax.finalUrlExpansion, urlExclusions: c.performanceMax.urlExclusions.map((u) => u.value).join("\n"), ...c.performanceMax.assetAutomation, searchPartners: c.performanceMax.searchPartners }
      : d.pmax,
    aiMax: c.search
      ? { enabled: c.search.aiMax.enabled, textCustomization: c.search.aiMax.textCustomization, finalUrlExpansion: c.search.aiMax.finalUrlExpansion, urlExclusions: c.search.aiMax.urlExclusions.map((u) => u.value).join("\n"), termExclusions: c.search.aiMax.textGuidelines.termExclusions.join("\n"), messagingRestrictions: c.search.aiMax.textGuidelines.messagingRestrictions.join("\n") }
      : d.aiMax,
    budgetMode: budget?.explicitlyShared ? "SHARED" : budget?.period === "CUSTOM_PERIOD" ? "TOTAL" : "DAILY",
    dailyBudget: money(budget?.amount),
    totalBudget: money(budget?.totalAmount),
    sharedBudgetId: budget?.explicitlyShared ? budget.id : null,
    creatives: [emptyCreative(defaultCreativeFormat(c.type, c.subtype))],
  };
}

const lines = (t: string) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const urlRules = (t: string) => lines(t).map((v) => (/^https?:\/\//i.test(v) ? { kind: "URL_EQUALS" as const, value: v } : { kind: "URL_CONTAINS" as const, value: v }));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Commands needed to save campaign settings edits (only changed groups are sent). */
export function campaignSettingsCommands(c: GoogleCampaign, before: WizardDraft, after: WizardDraft, g: GoogleState = emptyGoogleState()): Array<{ type: string; payload: Record<string, unknown> }> {
  const cmds: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const upd: Record<string, unknown> = {};
  if (before.name !== after.name) upd.name = after.name.trim();
  if (before.startDate !== after.startDate) upd.startDate = after.startDate;
  if (before.endDate !== after.endDate) upd.endDate = after.endDate;
  if (!same(before.networks, after.networks) && (c.type === "SEARCH" || c.type === "SHOPPING"))
    upd.networkSettings = { ...c.networkSettings, targetSearchNetwork: after.networks.partners, targetContentNetwork: c.type === "SEARCH" ? after.networks.display : c.networkSettings.targetContentNetwork };
  if (!same(before.videoNetworks, after.videoNetworks) && c.type === "VIDEO") upd.video = { ...c.video, networks: after.videoNetworks };
  if (before.geoTargetType !== after.geoTargetType) upd.geoTargetTypeSetting = { positiveGeoTargetType: after.geoTargetType, negativeGeoTargetType: "PRESENCE" };
  if (before.trackingTemplate !== after.trackingTemplate) upd.trackingTemplate = after.trackingTemplate.trim() || null;
  if (before.finalUrlSuffix !== after.finalUrlSuffix) upd.finalUrlSuffix = after.finalUrlSuffix.trim() || null;
  if (!same(before.goals, after.goals) || !same(before.customerAcquisition, after.customerAcquisition))
    upd.conversionGoals = {
      useAccountDefault: after.goals.useAccountDefault,
      goals: after.goals.useAccountDefault ? [] : after.goals.selected.map((x) => ({ ...x, biddable: true })),
      customGoalId: c.conversionGoals.customGoalId,
      customerAcquisition: after.customerAcquisition.enabled ? { mode: after.customerAcquisition.mode, newCustomerValue: after.customerAcquisition.newCustomerValue ? Number(after.customerAcquisition.newCustomerValue) : null, identification: "AUTO_DETECT" } : null,
    };
  if (c.type === "SEARCH" && (!same(before.aiMax, after.aiMax) || before.broadMatch !== after.broadMatch || !same(before.brandExclusionListIds, after.brandExclusionListIds)))
    upd.search = {
      aiMax: {
        ...(c.search?.aiMax ?? {}),
        enabled: after.aiMax.enabled,
        textCustomization: after.aiMax.enabled && after.aiMax.textCustomization,
        finalUrlExpansion: after.aiMax.enabled && after.aiMax.textCustomization && after.aiMax.finalUrlExpansion,
        urlExclusions: urlRules(after.aiMax.urlExclusions),
        textGuidelines: { termExclusions: lines(after.aiMax.termExclusions), messagingRestrictions: lines(after.aiMax.messagingRestrictions) },
        brandExclusionSetIds: after.brandExclusionListIds,
      },
      broadMatchForAllKeywords: after.broadMatch,
    };
  if (c.type === "PERFORMANCE_MAX" && (!same(before.pmax, after.pmax) || !same(before.devices, after.devices) || !same(before.ageRanges, after.ageRanges) || !same(before.genders, after.genders) || !same(before.brandExclusionListIds, after.brandExclusionListIds)))
    upd.performanceMax = {
      ...c.performanceMax,
      finalUrlExpansion: after.pmax.finalUrlExpansion,
      urlExclusions: after.pmax.finalUrlExpansion ? urlRules(after.pmax.urlExclusions) : [],
      assetAutomation: { textCustomization: after.pmax.textCustomization, imageEnhancement: after.pmax.imageEnhancement, videoEnhancement: after.pmax.videoEnhancement, landingPageImages: after.pmax.landingPageImages, autoGeneratedVideos: after.pmax.autoGeneratedVideos },
      devices: after.devices,
      ageRanges: after.ageRanges,
      genders: after.genders,
      brandExclusionSetIds: after.brandExclusionListIds,
      searchPartners: after.pmax.searchPartners,
    };
  if (c.type === "SHOPPING" && !same(before.shopping, after.shopping))
    upd.shopping = { ...c.shopping, campaignPriority: after.shopping.priority, inventoryFilter: after.shopping.inventoryFilter.trim() ? [{ dimension: "PRODUCT_BRAND", value: after.shopping.inventoryFilter.trim() }] : [] };
  if (!same(before.frequencyCap, after.frequencyCap)) upd.frequencyCaps = after.frequencyCap.enabled ? [{ events: Number(after.frequencyCap.events) || 1, eventType: "IMPRESSION", timeUnit: after.frequencyCap.timeUnit, level: "CAMPAIGN" }] : [];
  if (before.inventoryType !== after.inventoryType) upd.inventoryType = after.inventoryType;
  if (Object.keys(upd).length) cmds.push({ type: "google.campaign.update", payload: { campaignId: c.id, ...upd } });

  const tgt: Record<string, unknown> = {};
  if (before.locationPreset !== after.locationPreset || !same(before.locations, after.locations)) Object.assign(tgt, locationsPayload(after));
  if (!same(before.languages, after.languages)) tgt.languages = after.languages;
  if (!same(before.schedule, after.schedule)) tgt.adSchedule = expandSchedule(after.schedule);
  if (Object.keys(tgt).length) cmds.push({ type: "google.campaign.setTargeting", payload: { campaignId: c.id, ...tgt } });

  const bb = biddingPayload(before);
  const ba = biddingPayload(after);
  if (!same(bb, ba)) cmds.push({ type: "google.campaign.setBidding", payload: { campaignId: c.id, bidding: ba } });

  if (before.budgetMode !== after.budgetMode || (after.budgetMode === "SHARED" && before.sharedBudgetId !== after.sharedBudgetId)) {
    // Shared <-> own budget (google.campaign.setBudget): {budgetId} moves the campaign to a shared budget; {amount}
    // gives it its own standalone daily budget. Campaign total budgets can't switch type (TOTAL_BUDGET_TYPE_IMMUTABLE).
    if (after.budgetMode === "SHARED" && after.sharedBudgetId) cmds.push({ type: "google.campaign.setBudget", payload: { campaignId: c.id, budgetId: after.sharedBudgetId } });
    else if (after.budgetMode === "DAILY") cmds.push({ type: "google.campaign.setBudget", payload: { campaignId: c.id, amount: Number(after.dailyBudget) } });
  } else if (before.dailyBudget !== after.dailyBudget || before.totalBudget !== after.totalBudget) {
    const budget = g.budgets[c.budgetId];
    if (after.budgetMode === "TOTAL") cmds.push({ type: "google.budget.update", payload: { budgetId: c.budgetId, totalAmount: Number(after.totalBudget) } });
    else if (!budget?.explicitlyShared) cmds.push({ type: "google.budget.update", payload: { budgetId: c.budgetId, amount: Number(after.dailyBudget) } });
  }
  if (!same(before.negativeKeywordListIds, after.negativeKeywordListIds)) {
    const add = after.negativeKeywordListIds.filter((x) => !before.negativeKeywordListIds.includes(x));
    const remove = before.negativeKeywordListIds.filter((x) => !after.negativeKeywordListIds.includes(x));
    cmds.push({ type: "google.campaign.setSharedSets", payload: { campaignId: c.id, add, remove } });
  }
  return cmds;
}

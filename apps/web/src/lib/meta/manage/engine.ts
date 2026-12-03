// Facade over the public @paperbid/engine entry for Ads Manager (ui-manage): the `meta` namespace
// names flattened so components can import them by name. ui-create may import from here read-only.
import { meta } from "@paperbid/engine";

export { activeBanners, activeIncidents } from "@paperbid/engine";
export type MetaAd = meta.MetaAd;
export type MetaAdSet = meta.MetaAdSet;
export type MetaCampaign = meta.MetaCampaign;
export type MetaLevel = meta.MetaLevel;
export const { accountFromAct, actParam, adDeliveryStatus, adSetDeliveryStatus, campaignDeliveryStatus, draftsOf, formatMoney, metaSpec, minDailyBudget, significantEdits } = meta;

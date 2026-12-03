// OWNER: google-delivery. Demand Gen campaign-level Display backfill (week of Dec 1, 2026).
// Source: Google Ads Developer Blog, "Display targeting changes in Demand Gen campaigns starting the week of
// December 1, 2026" (SOURCES.demandGenDisplayDec2026, spec DEMAND_GEN_DISPLAY_CHANGE). Existing campaigns set to
// target_content_network = false are switched to true, and their ad groups are adjusted so serving doesn't change:
//   - campaign and every ad group already off Display: no ad group changes
//   - ALL_CHANNELS -> ALL_OWNED_AND_OPERATED_CHANNELS
//   - selected channels with Display and other channels: Display turned off
//   - Display-only ad groups: PAUSED, channel controls left as they were (an ad group must target a channel)
import type { Ctx, SimState } from "../../core/types.ts";
import { recordChange } from "../model.ts";
import { DEMAND_GEN_DISPLAY_CHANGE } from "../spec/campaign-types.ts";
import type { GoogleAdGroup, GoogleCustomer } from "../types.ts";

const DG_CHANNELS = ["youtubeInStream", "youtubeInFeed", "youtubeShorts", "discover", "gmail", "display", "maps"] as const;

/** Run at the account's local midnight. `date` is the account-local date that is starting. */
export function demandGenDisplayBackfill(draft: SimState, ctx: Ctx, customer: GoogleCustomer, date: string): void {
  if (date < DEMAND_GEN_DISPLAY_CHANGE.lockDate) return;
  const g = draft.google;
  const sys = { nextId: ctx.nextId, now: ctx.now, actor: "system" as const };
  const campaigns = Object.values(g.campaigns)
    .filter((c) => c.customerId === customer.id && c.type === "DEMAND_GEN" && c.status !== "REMOVED" && !c.networkSettings.targetContentNetwork)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const c of campaigns) {
    c.networkSettings = { ...c.networkSettings, targetContentNetwork: true };
    recordChange(draft, sys, {
      customerId: c.customerId, resourceType: "CAMPAIGN", resourceId: c.id, operation: "UPDATE", campaignId: c.id, adGroupId: null,
      changedFields: ["network_settings.target_content_network"], oldValue: { targetContentNetwork: false }, newValue: { targetContentNetwork: true },
      summary: "Display targeting moved to ad group channel controls (campaign-level Display can no longer be turned off)",
    });
    const groups = Object.values(g.adGroups)
      .filter((ag) => ag.campaignId === c.id && ag.status !== "REMOVED" && ag.demandGen)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const ag of groups) backfillAdGroup(draft, sys, c.customerId, ag);
  }
}

function backfillAdGroup(draft: SimState, sys: Pick<Ctx, "nextId" | "now" | "actor">, customerId: string, ag: GoogleAdGroup): void {
  const cc = ag.demandGen!.channelControls;
  const change = (field: string, oldValue: Record<string, unknown>, newValue: Record<string, unknown>, summary: string) =>
    recordChange(draft, sys, { customerId, resourceType: "AD_GROUP", resourceId: ag.id, operation: "UPDATE", campaignId: ag.campaignId, adGroupId: ag.id, changedFields: [field], oldValue, newValue, summary });
  if (cc.strategy === "ALL_CHANNELS") {
    ag.demandGen!.channelControls = { strategy: "ALL_OWNED_AND_OPERATED_CHANNELS", selected: { ...cc.selected, display: false } };
    change("demand_gen_ad_group_settings.channel_controls.channel_strategy", { strategy: "ALL_CHANNELS" }, { strategy: "ALL_OWNED_AND_OPERATED_CHANNELS" }, "Channel controls changed from All Google channels to Google-owned channels (Display stays off)");
    return;
  }
  if (cc.strategy !== "SELECTED_CHANNELS" || !cc.selected.display) return;
  const others = DG_CHANNELS.some((k) => k !== "display" && cc.selected[k]);
  if (others) {
    ag.demandGen!.channelControls = { strategy: "SELECTED_CHANNELS", selected: { ...cc.selected, display: false } };
    change("demand_gen_ad_group_settings.channel_controls.selected_channels.display", { display: true }, { display: false }, "Display turned off in ad group channel controls");
  } else if (ag.status === "ENABLED") {
    ag.status = "PAUSED";
    change("status", { status: "ENABLED" }, { status: "PAUSED" }, "Ad group paused: it targeted only Display, which the campaign had turned off");
  }
}

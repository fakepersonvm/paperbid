// OWNER: google-commands. Change history "Undo" for simple field edits (status, name, budget amount, bids). Recording of
// every change happens in each command via logChange(). Sources: SOURCES.changeHistory. Verified 2026-11.

import { z } from "zod";
import { defineCommand } from "../../core/types.ts";
import { googleFail } from "../model.ts";
import { RSA_LIMITS } from "../spec/ads.ts";
import { adsOf } from "../model.ts";
import { customerFor, logChange, money, zId } from "./shared.ts";

const UNDOABLE: Record<string, string[]> = {
  CAMPAIGN: ["status", "name"],
  CAMPAIGN_BUDGET: ["amount", "totalAmount"],
  AD_GROUP: ["status", "name", "cpcBid", "targetCpa"],
  AD_GROUP_CRITERION: ["status", "cpcBid"],
  AD: ["status"],
  ASSET_GROUP: ["status"],
};

export const changeHistoryCommands = [
  defineCommand({
    type: "google.changeHistory.undo",
    description: "Undo a change from Change history. Available for simple edits: campaign/ad group/ad/keyword/asset group status, names, budget amounts and bids, as long as the item hasn't changed since. The undo is recorded as a new change.",
    schema: z.object({ changeEventId: zId }),
    handler(draft, p, ctx) {
      const ev = draft.google.changeHistory.find((e) => e.id === p.changeEventId) ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "change" }, field: "changeEventId" });
      customerFor(draft, ctx, ev.customerId);
      const fields = UNDOABLE[ev.resourceType];
      const cannot = (message = "This change can't be undone") => googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field: "changeEventId", params: { entity: "change" }, message });
      if (ev.operation !== "UPDATE" || !fields || !ev.oldValue || !ev.newValue || !ev.changedFields.length || !ev.changedFields.every((f) => fields.includes(f))) return cannot();
      const g = draft.google;
      const table: Record<string, Record<string, Record<string, unknown>>> = { CAMPAIGN: g.campaigns as never, CAMPAIGN_BUDGET: g.budgets as never, AD_GROUP: g.adGroups as never, AD_GROUP_CRITERION: g.adGroupCriteria as never, AD: g.ads as never, ASSET_GROUP: g.assetGroups as never };
      const obj = table[ev.resourceType]?.[ev.resourceId] ?? cannot("The item this change was made to no longer exists");
      if (obj.status === "REMOVED") cannot("You can't undo changes to a removed item");
      for (const f of ev.changedFields) if (JSON.stringify(obj[f]) !== JSON.stringify(ev.newValue[f])) cannot("This item has changed since, so this change can't be undone");
      if (ev.resourceType === "CAMPAIGN" && ev.changedFields.includes("name")) {
        const name = String(ev.oldValue.name);
        if (Object.values(g.campaigns).some((c) => c.id !== ev.resourceId && c.customerId === ev.customerId && c.status !== "REMOVED" && c.name.toLowerCase() === name.toLowerCase())) googleFail("CAMPAIGN_DUPLICATE_NAME", { field: "changeEventId" });
      }
      if (ev.resourceType === "AD" && ev.oldValue.status === "ENABLED") {
        const ad = g.ads[ev.resourceId]!;
        if (ad.type === "RESPONSIVE_SEARCH_AD" && adsOf(draft, ad.adGroupId).filter((a) => a.type === "RESPONSIVE_SEARCH_AD" && a.status === "ENABLED").length >= RSA_LIMITS.enabledPerAdGroup) googleFail("RSA_LIMIT", { field: "changeEventId" });
      }
      for (const f of ev.changedFields) obj[f] = structuredClone(ev.oldValue[f]);
      if ("updatedAt" in obj) obj.updatedAt = ctx.now;
      const desc = ev.changedFields.map((f) => (f === "amount" || f === "cpcBid" || f === "targetCpa" ? `${f} restored to ${money(ev.oldValue![f] as number | null)}` : `${f} restored to ${String(ev.oldValue![f])}`)).join(", ");
      const undo = logChange(draft, ctx, { customerId: ev.customerId, resourceType: ev.resourceType, resourceId: ev.resourceId, operation: "UPDATE", campaignId: ev.campaignId, adGroupId: ev.adGroupId, changedFields: [...ev.changedFields], oldValue: ev.newValue, newValue: ev.oldValue, summary: `Undo: ${desc}` });
      ctx.ref(ev.resourceId);
      return { changeEventId: undo.id };
    },
  }),
];

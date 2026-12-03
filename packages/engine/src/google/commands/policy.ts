// OWNER: google-commands. Policy manager appeals ("Dispute decision" / "Made changes to comply with policy") for ads,
// assets, keywords and asset groups. The outcome is pre-rolled by the shared policy library (submitAppeal) and applied
// by delivery via takeResolvedAppeals(). Sources: SOURCES.reviewStatus, SOURCES.policyList. Verified 2026-11.

import { z } from "zod";
import { defineCommand, fail, type Ctx, type SimState } from "../../core/types.ts";
import { googleFail } from "../model.ts";
import type { GooglePolicySummary } from "../types.ts";
import { reviewAd, submitAppeal } from "../../policy/index.ts";
import type { ReviewOutcome } from "../../policy/types.ts";
import { reviewDelayMultiplier } from "../../chaos/index.ts";
import { assetLinksOf } from "../model.ts";
import { customerFor, logChange, zId } from "./shared.ts";

interface Target {
  kind: "ad" | "asset" | "keyword";
  id: string;
  customerId: string;
  campaignId: string | null;
  adGroupId: string | null;
  policy: GooglePolicySummary;
  label: string;
}

function appealOne(draft: SimState, ctx: Ctx, t: Target, reason: "DISPUTE_DECISION" | "MADE_CHANGES", field: string): { id: string; resolvesAt: string } {
  const pol = t.policy;
  if (pol.reviewStatus === "REVIEW_IN_PROGRESS") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: t.kind }, message: "This item is still under review. You can appeal after the review is complete." });
  if (pol.approvalStatus !== "DISAPPROVED" && pol.approvalStatus !== "APPROVED_LIMITED" && pol.approvalStatus !== "AREA_OF_INTEREST_ONLY") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: t.kind }, message: "Only disapproved or limited items can be appealed" });
  if (pol.appeal?.status === "IN_PROGRESS") googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: t.kind }, message: "An appeal for this item is already in progress" });
  let outcome: ReviewOutcome | null | undefined = pol.review;
  if (!outcome) {
    // Keyword policy decisions are made at submit without a stored review; re-run the reviewer on the evidence.
    outcome = reviewAd({ platform: "google", entity: t.kind, fields: [{ field: "text", value: pol.topics.flatMap((x) => x.evidences).join(" ") || t.label, kind: "other" }], subjectId: t.id }, ctx.rng, { now: ctx.now, noFalsePositives: true });
    if (outcome.decision === "approved") outcome = { ...outcome, decision: pol.approvalStatus === "DISAPPROVED" ? "rejected" : "approved_limited", appealable: true, appealOverturnProbability: 0.1 };
  }
  const res = submitAppeal(draft, { accountId: t.customerId, outcome, ref: { kind: t.kind, id: t.id }, backlogMultiplier: reviewDelayMultiplier(draft, "google") }, ctx);
  if (!res.ok) fail({ code: res.code, message: res.message, field, title: "Appeal not available", platformCode: "POLICY_FINDING_ERROR.POLICY_TOPIC_NOT_APPEALABLE" });
  pol.appeal = { reason, submittedAt: ctx.now, resolvesAt: res.appeal.resolveAt, outcome: res.appeal.resolution.overturned ? "OVERTURNED" : "UPHELD", status: "IN_PROGRESS" };
  pol.reviewStatus = "UNDER_APPEAL";
  logChange(draft, ctx, { customerId: t.customerId, resourceType: t.kind === "ad" ? "AD" : t.kind === "asset" ? "ASSET" : "AD_GROUP_CRITERION", resourceId: t.id, operation: "UPDATE", campaignId: t.campaignId, adGroupId: t.adGroupId, changedFields: ["policy.appeal"], oldValue: null, newValue: { reason }, summary: `Appeal submitted for ${t.label} (${reason === "DISPUTE_DECISION" ? "Dispute decision" : "Made changes to comply with policy"})` });
  ctx.ref(t.id);
  return { id: t.id, resolvesAt: res.appeal.resolveAt };
}

export const policyCommands = [
  defineCommand({
    type: "google.policy.appeal",
    description:
      "Policy manager > Appeal: appeal disapproved or limited ads, assets, keywords or every disapproved asset in an asset group. reason DISPUTE_DECISION ('I think the decision is incorrect') or MADE_CHANGES ('I made changes to comply'). Editorial disapprovals can't be appealed: edit the ad instead. Appeals usually resolve within 1-2 business days.",
    schema: z.object({ entity: z.enum(["ad", "asset", "keyword", "assetGroup"]), ids: z.array(zId).min(1).max(1000), reason: z.enum(["DISPUTE_DECISION", "MADE_CHANGES"]) }),
    handler(draft, p, ctx) {
      const out: Array<{ id: string; resolvesAt: string }> = [];
      p.ids.forEach((id, i) => {
        const field = `ids.${i}`;
        if (p.entity === "ad") {
          const a = draft.google.ads[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "ad" }, field });
          customerFor(draft, ctx, a.customerId);
          if (a.status === "REMOVED") googleFail("OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", { params: { entity: "ad" }, field });
          out.push(appealOne(draft, ctx, { kind: "ad", id, customerId: a.customerId, campaignId: a.campaignId, adGroupId: a.adGroupId, policy: a.policy, label: `ad ${id}` }, p.reason, field));
        } else if (p.entity === "asset") {
          const a = draft.google.assets[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset" }, field });
          customerFor(draft, ctx, a.customerId);
          out.push(appealOne(draft, ctx, { kind: "asset", id, customerId: a.customerId, campaignId: null, adGroupId: null, policy: a.policy, label: `asset ${id}` }, p.reason, field));
        } else if (p.entity === "keyword") {
          const k = draft.google.adGroupCriteria[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "keyword" }, field });
          customerFor(draft, ctx, k.customerId);
          if (!k.policy) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: "keyword" }, message: "Only disapproved or limited items can be appealed" });
          out.push(appealOne(draft, ctx, { kind: "keyword", id, customerId: k.customerId, campaignId: k.campaignId, adGroupId: k.adGroupId, policy: k.policy, label: k.target.kind === "KEYWORD" ? `keyword "${k.target.text}"` : `criterion ${id}` }, p.reason, field));
        } else {
          const ag = draft.google.assetGroups[id] ?? googleFail("RESOURCE_NOT_FOUND", { params: { entity: "asset group" }, field });
          customerFor(draft, ctx, ag.customerId);
          const assets = [...new Set(assetLinksOf(draft, "ASSET_GROUP", ag.id).map((l) => l.assetId))]
            .map((aid) => draft.google.assets[aid]!)
            .filter((a) => a && (a.policy.approvalStatus === "DISAPPROVED" || a.policy.approvalStatus === "APPROVED_LIMITED") && a.policy.appeal?.status !== "IN_PROGRESS" && a.policy.reviewStatus === "REVIEWED");
          if (!assets.length) googleFail("OPERATION_NOT_PERMITTED_FOR_CONTEXT", { field, params: { entity: "asset group" }, message: "This asset group has no disapproved or limited assets to appeal" });
          for (const a of assets) {
            try {
              out.push(appealOne(draft, ctx, { kind: "asset", id: a.id, customerId: a.customerId, campaignId: ag.campaignId, adGroupId: null, policy: a.policy, label: `asset ${a.id} in "${ag.name}"` }, p.reason, field));
            } catch (e) {
              if (assets.length === 1) throw e;
            }
          }
        }
      });
      return { appeals: out };
    },
  }),
];

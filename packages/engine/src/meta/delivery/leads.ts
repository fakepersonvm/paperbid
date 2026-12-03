// OWNER: meta delivery team. Instant form leads (Leads Center records). All personal data is fake
// (example.com emails, 555 phone numbers) and bounded per form (spec LEADS_KEPT_PER_FORM).

import type { Ctx, SimState } from "../../core/types.ts";
import type { Rng } from "../../core/rng.ts";
import type { MetaAd, MetaLead, MetaLeadForm } from "../types.ts";
import { LEADS_KEPT_PER_FORM } from "../spec/tools.ts";
import { newMetaId } from "../model.ts";
import { memo } from "./cache.ts";

const FIRST = ["Jordan", "Taylor", "Morgan", "Casey", "Riley", "Avery", "Jamie", "Alex", "Sam", "Drew", "Maria", "Luis", "Priya", "Chen", "Aisha", "Noah", "Emma", "Liam", "Olivia", "Mateo", "Grace", "Ethan", "Zoe", "Isaac"];
const LAST = ["Rivera", "Nguyen", "Patel", "Smith", "Johnson", "Garcia", "Kim", "Brown", "Lopez", "Davis", "Martin", "Clark", "Lewis", "Walker", "Young", "Allen"];
const CITIES = ["Houston", "Austin", "Phoenix", "Charlotte", "Denver", "Chicago", "Atlanta", "Seattle"];

function answerFor(q: MetaLeadForm["questions"][number], rng: Rng, first: string, last: string): string {
  if (q.kind === "custom") {
    if (q.choices.length) return rng.pick(q.choices);
    if (q.customType === "APPOINTMENT_REQUEST") return `Next week, ${rng.pick(["morning", "afternoon", "evening"])}`;
    return rng.pick(["Looking for a quote", "Interested", "Please call me", "Need more info"]);
  }
  switch (q.prefillType) {
    case "EMAIL":
    case "WORK_EMAIL":
      return `${first.toLowerCase()}.${last[0]!.toLowerCase()}${rng.int(1, 99)}@example.com`;
    case "FULL_NAME":
      return `${first} ${last}`;
    case "FIRST_NAME":
      return first;
    case "LAST_NAME":
      return last;
    case "PHONE":
    case "WORK_PHONE_NUMBER":
      return `+1 555-01${String(rng.int(0, 99)).padStart(2, "0")}`;
    case "CITY":
      return rng.pick(CITIES);
    case "STATE":
      return rng.pick(["TX", "AZ", "NC", "CO", "IL", "GA"]);
    case "ZIP":
      return String(rng.int(10000, 99999));
    case "COUNTRY":
      return "US";
    case "JOB_TITLE":
      return rng.pick(["Owner", "Manager", "Director", "Coordinator"]);
    case "COMPANY_NAME":
      return `${last} ${rng.pick(["LLC", "Co.", "Group"])}`;
    default:
      return "";
  }
}

/** Leads per form (ids, oldest first), built once per state for cheap bounding. */
function leadsByForm(state: SimState): Map<string, string[]> {
  return memo(state, "leadsByForm", () => {
    const m = new Map<string, string[]>();
    const all = Object.values(state.meta.leads).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
    for (const l of all) {
      let a = m.get(l.formId);
      if (!a) m.set(l.formId, (a = []));
      a.push(l.id);
    }
    return m;
  });
}

/** Create `count` leads for a form from an ad (called by delivery as submissions happen). */
export function createLeads(draft: SimState, ctx: Ctx, rng: Rng, form: MetaLeadForm, ad: MetaAd, count: number, qualityShare: number) {
  if (count <= 0) return;
  const index = leadsByForm(draft);
  let ids = index.get(form.id);
  if (!ids) index.set(form.id, (ids = []));
  for (let i = 0; i < count; i++) {
    const id = newMetaId(draft, ctx, "lead");
    const first = rng.pick(FIRST);
    const last = rng.pick(LAST);
    const answers: Record<string, string> = {};
    for (const q of form.questions) answers[q.id] = answerFor(q, rng, first, last);
    const lead: MetaLead = {
      id,
      formId: form.id,
      pageId: form.pageId,
      campaignId: ad.campaignId,
      adSetId: ad.adSetId,
      adId: ad.id,
      createdAt: ctx.now,
      platform: rng.chance(0.58) ? "fb" : rng.chance(0.9) ? "ig" : "msgr",
      isOrganic: false,
      answers,
      stage: "new",
      quality: Math.round(Math.min(1, Math.max(0, rng.normal(qualityShare, 0.18))) * 100) / 100,
      notes: [],
    };
    draft.meta.leads[id] = lead;
    ids.push(id);
  }
  form.stats.submissions += count;
  form.stats.lastLeadAt = ctx.now;
  while (ids.length > LEADS_KEPT_PER_FORM) {
    const drop = ids.shift()!;
    delete draft.meta.leads[drop];
  }
}

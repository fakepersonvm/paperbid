// OWNER: meta commands team. Instant forms (lead ads forms) and Leads Center.
//
// Sources (verified 2026-11): spec/tools.ts header; Meta Business Help Center "Create an instant
// form" https://www.facebook.com/business/help/1441016272585779 (form types More volume / Higher
// intent / Rich creative, privacy policy required, published forms can't be edited: duplicate them)
// and "About Leads Center" https://www.facebook.com/business/help/1093398557859925.
import { z } from "zod";
import { defineCommand, type CommandDef, type Ctx, type SimState } from "../../core/types.ts";
import { newMetaId } from "../model.ts";
import { LEAD_FORM_TYPES, LEAD_FORM_PREFILL_QUESTIONS, LEAD_FORM_CUSTOM_QUESTION_TYPES, LEAD_FORM_LIMITS, LEAD_STAGES } from "../spec/tools.ts";
import { TEXT_LIMITS } from "../spec/creative.ts";
import type { MetaLeadForm, MetaLeadFormQuestion } from "../types.ts";
import { zId, err, raise, failCustom, isValidUrl, metaAccount } from "./shared.ts";
import { accountZone } from "../../core/clock.ts";
import { wallTime } from "../../core/time.ts";

const zQuestion = z.object({
  id: z.string().optional(),
  kind: z.enum(["prefill", "custom"]),
  prefillType: z.enum(LEAD_FORM_PREFILL_QUESTIONS).nullable().optional(),
  customType: z.enum(LEAD_FORM_CUSTOM_QUESTION_TYPES).nullable().optional(),
  label: z.string().max(500).optional(),
  choices: z.array(z.string().max(100)).optional(),
  required: z.boolean().optional(),
  dependsOn: z.object({ questionId: z.string(), answer: z.string() }).nullable().optional(),
});

const zFormBody = {
  name: z.string().max(200).optional(),
  formType: z.enum(LEAD_FORM_TYPES.map((t) => t.id) as ["MORE_VOLUME", "HIGHER_INTENT", "RICH_CREATIVE"]).optional(),
  language: z.string().max(10).optional(),
  intro: z
    .object({ headline: z.string().max(1000).optional(), description: z.string().max(5000).optional(), imageMode: z.enum(["ad_image", "custom", "none"]).optional(), imageHash: z.string().nullable().optional(), layout: z.enum(["paragraph", "list"]).optional() })
    .optional(),
  questions: z.array(zQuestion).max(50).optional(),
  questionsDescription: z.string().max(1000).optional(),
  privacyPolicy: z.object({ url: z.string().optional(), linkText: z.string().max(70).optional(), customDisclaimer: z.string().max(2000).nullable().optional() }).optional(),
  completion: z
    .object({
      headline: z.string().max(1000).optional(),
      description: z.string().max(5000).optional(),
      ctaType: z.enum(["VIEW_WEBSITE", "CALL_BUSINESS", "DOWNLOAD", "NONE"]).optional(),
      ctaText: z.string().max(60).optional(),
      url: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
    })
    .optional(),
  sharing: z.enum(["restricted", "open"]).optional(),
};
type FormBody = z.infer<z.ZodObject<typeof zFormBody>>;

const PREFILL_LABELS: Record<string, string> = {
  EMAIL: "Email",
  FULL_NAME: "Full name",
  FIRST_NAME: "First name",
  LAST_NAME: "Last name",
  PHONE: "Phone number",
  STREET_ADDRESS: "Street address",
  CITY: "City",
  STATE: "State",
  ZIP: "ZIP code",
  COUNTRY: "Country",
  DATE_OF_BIRTH: "Date of birth",
  GENDER: "Gender",
  JOB_TITLE: "Job title",
  COMPANY_NAME: "Company name",
  WORK_EMAIL: "Work email",
  WORK_PHONE_NUMBER: "Work phone number",
};

function applyForm(ctx: Ctx, f: MetaLeadForm, p: FormBody) {
  if (p.name !== undefined) f.name = p.name.trim();
  if (p.formType) f.formType = p.formType;
  if (p.language) f.language = p.language;
  if (p.intro) f.intro = { ...f.intro, ...Object.fromEntries(Object.entries(p.intro).filter(([, v]) => v !== undefined)) };
  if (p.questions)
    f.questions = p.questions.map((q): MetaLeadFormQuestion => ({
      id: q.id ?? `q_${ctx.nextId("meta:id:question")}`,
      kind: q.kind,
      prefillType: q.kind === "prefill" ? (q.prefillType ?? null) : null,
      customType: q.kind === "custom" ? (q.customType ?? "SHORT_ANSWER") : null,
      label: q.label ?? (q.kind === "prefill" && q.prefillType ? PREFILL_LABELS[q.prefillType]! : ""),
      choices: q.choices ?? [],
      required: q.required ?? true,
      dependsOn: q.dependsOn ?? null,
    }));
  if (p.questionsDescription !== undefined) f.questionsDescription = p.questionsDescription;
  if (p.privacyPolicy) f.privacyPolicy = { ...f.privacyPolicy, ...Object.fromEntries(Object.entries(p.privacyPolicy).filter(([, v]) => v !== undefined)) };
  if (p.completion) f.completion = { ...f.completion, ...Object.fromEntries(Object.entries(p.completion).filter(([, v]) => v !== undefined)) };
  if (p.sharing) f.sharing = p.sharing;
}

/** Hard limits (draft) and, with full=true, everything needed to publish. */
function validateForm(state: SimState, ctx: Ctx, f: MetaLeadForm, full: boolean) {
  if (full && !f.name.trim()) failCustom(ctx, { title: "Enter a form name", message: "Enter a name for your form.", field: "name" });
  if (f.intro.headline.length > LEAD_FORM_LIMITS.headlineMax) raise(err(ctx, "textTooLong", { field: "Headline", max: LEAD_FORM_LIMITS.headlineMax }, "intro.headline"));
  if (f.intro.description.length > LEAD_FORM_LIMITS.descriptionMax) raise(err(ctx, "textTooLong", { field: "Description", max: "1,000" }, "intro.description"));
  if (f.intro.imageMode === "custom" && f.intro.imageHash && !state.meta.images[f.intro.imageHash]) raise(err(ctx, "mediaNotFound", {}, "intro.imageHash"));
  if (f.questions.length > LEAD_FORM_LIMITS.maxQuestions) failCustom(ctx, { title: "Too many questions", message: `Forms can have up to ${LEAD_FORM_LIMITS.maxQuestions} questions.`, field: "questions" });
  const prefill = new Set<string>();
  f.questions.forEach((q, i) => {
    const field = `questions.${i}`;
    if (q.kind === "prefill") {
      if (!q.prefillType) failCustom(ctx, { title: "Choose a question", message: "Choose which information to pre-fill.", field: `${field}.prefillType` });
      if (prefill.has(q.prefillType)) failCustom(ctx, { title: "Duplicate question", message: `"${PREFILL_LABELS[q.prefillType]}" is already in your form.`, field });
      prefill.add(q.prefillType);
    } else {
      if (q.label.length > TEXT_LIMITS.leadFormQuestion.max) raise(err(ctx, "textTooLong", { field: "Question", max: TEXT_LIMITS.leadFormQuestion.max }, `${field}.label`));
      if (full && !q.label.trim()) failCustom(ctx, { title: "Enter a question", message: "Enter the question you want to ask.", field: `${field}.label` });
      if (q.choices.length > LEAD_FORM_LIMITS.maxChoices) failCustom(ctx, { title: "Too many answers", message: `Questions can have up to ${LEAD_FORM_LIMITS.maxChoices} answer choices.`, field: `${field}.choices` });
      if (full && (q.customType === "MULTIPLE_CHOICE" || q.customType === "CONDITIONAL") && q.choices.filter((c) => c.trim()).length < 2)
        failCustom(ctx, { title: "Add answers", message: "Multiple choice questions need at least 2 answers.", field: `${field}.choices` });
      if (q.dependsOn) {
        const dep = f.questions.findIndex((x) => x.id === q.dependsOn!.questionId);
        if (dep < 0 || dep >= i) failCustom(ctx, { title: "Invalid condition", message: "Conditional questions must depend on an earlier question in the form.", field: `${field}.dependsOn` });
        if (!f.questions[dep]!.choices.includes(q.dependsOn.answer)) failCustom(ctx, { title: "Invalid condition", message: "Choose one of the earlier question's answers.", field: `${field}.dependsOn.answer` });
      }
    }
  });
  if (f.completion.headline.length > LEAD_FORM_LIMITS.headlineMax) raise(err(ctx, "textTooLong", { field: "Headline", max: LEAD_FORM_LIMITS.headlineMax }, "completion.headline"));
  if (!full) return;
  if (f.questions.length < LEAD_FORM_LIMITS.minQuestions) raise(err(ctx, "formQuestionsRequired", {}, "questions"));
  if (f.formType === "RICH_CREATIVE" && !f.intro.headline.trim()) failCustom(ctx, { title: "Add a greeting", message: "Rich creative forms need an intro headline.", field: "intro.headline" });
  if (!f.privacyPolicy.url || !isValidUrl(f.privacyPolicy.url)) raise(err(ctx, "privacyPolicyRequired", {}, "privacyPolicy.url"));
  if (!f.completion.headline.trim()) failCustom(ctx, { title: "Add a headline", message: "Add a headline to your completion screen.", field: "completion.headline" });
  if ((f.completion.ctaType === "VIEW_WEBSITE" || f.completion.ctaType === "DOWNLOAD") && !isValidUrl(f.completion.url)) raise(err(ctx, "urlRequired", {}, "completion.url"));
  if (f.completion.ctaType === "CALL_BUSINESS" && !/^\+?[\d\s().-]{7,20}$/.test(f.completion.phone ?? ""))
    failCustom(ctx, { title: "Enter a phone number", message: "Enter the phone number people will call.", field: "completion.phone" });
}

function getForm(state: SimState, ctx: Ctx, id: string): MetaLeadForm {
  const f = state.meta.leadForms[id];
  if (!f) raise(err(ctx, "notFound", { id }, "formId"));
  return f;
}

const fmtDate = (iso: string, tz: string) => {
  const d = new Date(wallTime(iso, tz));
  const h = d.getUTCHours();
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export const leadCommands: CommandDef[] = [
  defineCommand({
    type: "meta.leadForm.create",
    description:
      "Create an instant form for lead ads on a Facebook Page: form type (MORE_VOLUME, HIGHER_INTENT adds a review step, RICH_CREATIVE), intro, up to 15 questions (pre-fill: email, full name, phone...; custom: multiple choice, short answer, conditional, appointment request, store locator), privacy policy link (required) and completion screen. Saved as a draft unless publish: true. Returns {id, status}.",
    schema: z.object({ pageId: zId, accountId: zId.optional(), ...zFormBody, publish: z.boolean().default(false) }),
    handler(draft, p, ctx) {
      const page = draft.meta.pages[p.pageId];
      if (!page) raise(err(ctx, "notFound", { id: p.pageId }, "pageId"));
      if (p.accountId) {
        const { business } = metaAccount(draft, ctx, p.accountId);
        if (!business.pageIds.includes(p.pageId)) raise(err(ctx, "permission", {}, "pageId"));
      }
      const id = newMetaId(draft, ctx, "form");
      const site = page.website ?? null;
      const f: MetaLeadForm = {
        id,
        pageId: page.id,
        accountId: p.accountId ?? null,
        name: `Untitled form ${fmtDate(ctx.now, accountZone(draft, p.accountId))}`,
        status: "draft",
        formType: "MORE_VOLUME",
        language: "en_US",
        intro: { headline: "", description: "", imageMode: "ad_image", imageHash: null, layout: "paragraph" },
        questions: [],
        questionsDescription: "",
        privacyPolicy: { url: "", linkText: "", customDisclaimer: null },
        completion: { headline: "Thanks, you're all set.", description: "You can visit our website or exit the form now.", ctaType: site ? "VIEW_WEBSITE" : "NONE", ctaText: "View website", url: site, phone: page.phone },
        sharing: "restricted",
        createdAt: ctx.now,
        publishedAt: null,
        stats: { opens: 0, submissions: 0, lastLeadAt: null },
        crmConnected: false,
        lastDownloadAt: null,
      };
      applyForm(ctx, f, p);
      if (!f.name) f.name = `Untitled form ${fmtDate(ctx.now, accountZone(draft, p.accountId))}`;
      validateForm(draft, ctx, f, p.publish);
      if (p.publish) {
        f.status = "published";
        f.publishedAt = ctx.now;
      }
      draft.meta.leadForms[id] = f;
      ctx.ref(id);
      return { id, status: f.status };
    },
  }),

  defineCommand({
    type: "meta.leadForm.update",
    description: "Edit a draft instant form. Published forms can't be edited: duplicate them to make changes.",
    schema: z.object({ formId: zId, changes: z.object(zFormBody) }),
    handler(draft, p, ctx) {
      const f = getForm(draft, ctx, p.formId);
      if (f.status !== "draft") raise(err(ctx, "formPublishedImmutable", {}, "formId"));
      applyForm(ctx, f, p.changes);
      validateForm(draft, ctx, f, false);
      ctx.ref(f.id);
      return { id: f.id };
    },
  }),

  defineCommand({
    type: "meta.leadForm.publish",
    description: "Publish a draft instant form (full validation: at least one question, a privacy policy link and a completion screen). Published forms can be used by lead ads and can't be edited.",
    schema: z.object({ formId: zId }),
    handler(draft, p, ctx) {
      const f = getForm(draft, ctx, p.formId);
      if (f.status !== "draft") raise(err(ctx, "formPublishedImmutable", {}, "formId"));
      validateForm(draft, ctx, f, true);
      f.status = "published";
      f.publishedAt = ctx.now;
      ctx.ref(f.id);
      return { id: f.id, status: f.status };
    },
  }),

  defineCommand({
    type: "meta.leadForm.archive",
    description: "Archive an instant form (Forms library). Forms used by active ads can't be archived.",
    schema: z.object({ formId: zId }),
    handler(draft, p, ctx) {
      const f = getForm(draft, ctx, p.formId);
      const inUse = Object.values(draft.meta.ads).filter((a) => a.publishedAt !== null && a.status === "ACTIVE" && a.creative.destination.leadFormId === f.id);
      if (inUse.length) failCustom(ctx, { code: "in_use", title: "Form in use", message: `This form is used by ${inUse.length} active ${inUse.length === 1 ? "ad" : "ads"}. Turn them off before archiving the form.`, field: "formId" });
      f.status = "archived";
      return { id: f.id, status: f.status };
    },
  }),

  defineCommand({
    type: "meta.leadForm.duplicate",
    description: "Duplicate an instant form as a new draft named '<name> (copy)'. Returns {id}.",
    schema: z.object({ formId: zId }),
    handler(draft, p, ctx) {
      const src = getForm(draft, ctx, p.formId);
      const id = newMetaId(draft, ctx, "form");
      const idMap = new Map<string, string>();
      const questions = src.questions.map((q) => {
        const nid = `q_${ctx.nextId("meta:id:question")}`;
        idMap.set(q.id, nid);
        return { ...structuredClone(q), id: nid };
      });
      for (const q of questions) if (q.dependsOn) q.dependsOn = { ...q.dependsOn, questionId: idMap.get(q.dependsOn.questionId) ?? q.dependsOn.questionId };
      draft.meta.leadForms[id] = { ...structuredClone(src), id, name: `${src.name} (copy)`.slice(0, 200), status: "draft", questions, createdAt: ctx.now, publishedAt: null, stats: { opens: 0, submissions: 0, lastLeadAt: null }, lastDownloadAt: null };
      ctx.ref(id);
      return { id };
    },
  }),

  defineCommand({
    type: "meta.leadForm.connectCrm",
    description: "Connect (or disconnect) a simulated CRM to an instant form. Sending CRM lead stages back is required to optimize for conversion leads.",
    schema: z.object({ formId: zId, connected: z.boolean() }),
    handler(draft, p, ctx) {
      const f = getForm(draft, ctx, p.formId);
      f.crmConnected = p.connected;
      return { id: f.id, crmConnected: f.crmConnected };
    },
  }),

  defineCommand({
    type: "meta.leadForm.recordDownload",
    description: "Record that this form's leads were downloaded now (Forms library 'Download leads'). 'Download new leads' then counts from this time. Returns {id, lastDownloadAt}.",
    schema: z.object({ formId: zId }),
    handler(draft, p, ctx) {
      const f = getForm(draft, ctx, p.formId);
      f.lastDownloadAt = ctx.now;
      return { id: f.id, lastDownloadAt: f.lastDownloadAt };
    },
  }),

  defineCommand({
    type: "meta.lead.updateStage",
    description: "Leads Center: move leads to a stage (new, contacted, qualified, converted, unqualified, lost). With a CRM connected, qualified/converted stages feed conversion leads optimization.",
    schema: z.object({ leadIds: z.array(zId).min(1).max(1000), stage: z.enum(LEAD_STAGES) }),
    handler(draft, p, ctx) {
      for (const id of p.leadIds) if (!draft.meta.leads[id]) raise(err(ctx, "notFound", { id }, "leadIds"));
      for (const id of p.leadIds) draft.meta.leads[id]!.stage = p.stage;
      return { updated: p.leadIds.length, stage: p.stage };
    },
  }),

  defineCommand({
    type: "meta.lead.addNote",
    description: "Leads Center: add a note to a lead.",
    schema: z.object({ leadId: zId, note: z.string().min(1).max(1000) }),
    handler(draft, p, ctx) {
      const lead = draft.meta.leads[p.leadId];
      if (!lead) raise(err(ctx, "notFound", { id: p.leadId }, "leadId"));
      lead.notes.push(p.note.trim());
      if (lead.notes.length > 50) lead.notes.splice(0, lead.notes.length - 50);
      return { id: lead.id, notes: lead.notes.length };
    },
  }),
];

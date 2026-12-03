"use client";
// OWNER: meta ui-create. Instant forms (lead ads): forms library, form builder with a live phone
// preview (form type More volume / Higher intent / Rich creative, intro, prefill and custom questions,
// privacy policy, completion screen), publish (published forms are immutable: duplicate to edit), and
// Leads Center (stages, notes, CSV download, CRM connection for Conversion leads).
// Sources (verified 2026-11): spec/tools.ts LEAD_FORM_*; https://www.facebook.com/business/help/1441016272585779

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, Copy, Download, FileText, Lock, Plus, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun, metaHref } from "@/lib/meta/create/hooks";
import { downloadCsv, fmtDate, fmtDateTime, isValidUrl } from "@/lib/meta/create/format";
import { LEAD_DOWNLOAD_DAYS, leadsCenterCsvRows, leadsCsvRows, retrieveLeads, type LeadDateRange } from "@/lib/meta/create/leads";
import {
  LEAD_FORM_CUSTOM_QUESTION_TYPES,
  LEAD_FORM_LIMITS,
  LEAD_FORM_PREFILL_QUESTIONS,
  LEAD_FORM_TYPES,
  LEAD_STAGES,
  type MetaLeadForm,
  type MetaLeadFormQuestion,
  type MetaLeadStage,
} from "@/lib/meta/create/engine";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { MBadge, MBanner, MButton, MCheckbox, MDialog, MEmpty, MField, MInput, MMenu, MRadio, MSelect, MTextInput, MToggle, TABLE } from "../ui/primitives";
import { toZonedDate } from "@/lib/sim/display-zone.ts";

const PREFILL_LABEL: Record<string, string> = {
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
const CUSTOM_LABEL: Record<string, string> = { MULTIPLE_CHOICE: "Multiple choice", SHORT_ANSWER: "Short answer", CONDITIONAL: "Conditional", APPOINTMENT_REQUEST: "Appointment request", STORE_LOCATOR: "Store locator" };
const STAGE_LABEL: Record<MetaLeadStage, string> = { new: "New", contacted: "Contacted", qualified: "Qualified", converted: "Converted", unqualified: "Unqualified", lost: "Lost" };

let qSeq = 0;
const qid = () => `q_${Date.now().toString(36)}_${qSeq++}`;

function defaultForm(name: string, website: string | null) {
  return {
    name,
    formType: "MORE_VOLUME",
    language: "en_US",
    intro: { headline: "Get a free quote", description: "Tell us a bit about what you need and we'll get back to you within 1 business day.", imageMode: "ad_image", imageHash: null, layout: "paragraph" },
    questions: [
      { id: qid(), kind: "prefill", prefillType: "FULL_NAME", customType: null, label: "Full name", choices: [], required: true, dependsOn: null },
      { id: qid(), kind: "prefill", prefillType: "EMAIL", customType: null, label: "Email", choices: [], required: true, dependsOn: null },
      { id: qid(), kind: "prefill", prefillType: "PHONE", customType: null, label: "Phone number", choices: [], required: true, dependsOn: null },
    ],
    questionsDescription: "",
    privacyPolicy: { url: website ? `${website.replace(/\/$/, "")}/privacy` : "", linkText: "Privacy policy", customDisclaimer: null },
    completion: { headline: "Thanks, you're all set.", description: "We'll be in touch soon.", ctaType: website ? "VIEW_WEBSITE" : "NONE", ctaText: "View website", url: website, phone: null },
    publish: false,
  };
}

// ------------------------------------------------------------------ Library

export function InstantFormsPage() {
  return (
    <MetaToolPage tool="Instant forms" title="Instant forms" subtitle="Forms people fill out without leaving Facebook or Instagram. Use them with lead ads.">
      <AccountGate>{(accountId) => <Library accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function Library({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(params.get("new") === "1");
  const [name, setName] = useState("");
  const [pageId, setPageId] = useState("");
  const [tab, setTab] = useState<"all" | "draft" | "published" | "archived">("all");
  const [downloadFor, setDownloadFor] = useState<MetaLeadForm | null>(null);
  const pages = data?.pages ?? [];
  const forms = Object.values(state?.meta.leadForms ?? {}).filter((f) => pages.some((p) => p.id === f.pageId) && (tab === "all" ? f.status !== "archived" : f.status === tab)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const leadsBy = (id: string) => Object.values(state?.meta.leads ?? {}).filter((l) => l.formId === id).length;
  const create = async () => {
    const page = pageId || pages[0]?.id;
    if (!page) return;
    const r = await run<{ id: string }>({ type: "meta.leadForm.create", payload: { pageId: page, accountId, ...defaultForm(name.trim() || `Untitled form ${fmtDate(state?.now)}`, data?.brand?.website ?? null) } }, { success: "Draft form created" });
    if (r.ok && r.data?.id) router.push(metaHref(accountId, `/meta/instant_forms/${r.data.id}`));
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <MButton variant="success" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
          Create form
        </MButton>
        <Link href={metaHref(accountId, "/meta/leads_center")} className="inline-flex h-9 items-center rounded-md border border-(--m-rule) bg-(--m-card) px-4 text-sm font-semibold hover:bg-(--m-hover)">
          Leads Center
        </Link>
        <MSelect
          className="ml-auto w-44"
          value={tab}
          onChange={(e) => setTab(e.target.value as typeof tab)}
          options={[
            { value: "all", label: "All forms" },
            { value: "draft", label: "Drafts" },
            { value: "published", label: "Active" },
            { value: "archived", label: "Archived" },
          ]}
        />
      </div>
      <Card>
        {forms.length === 0 ? (
          <MEmpty icon={<FileText className="size-6" />} title="No forms yet" body="Create an instant form to collect leads. You need a published form to run ads with the Instant forms conversion location." action={<MButton variant="primary" onClick={() => setOpen(true)}>Create form</MButton>} />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  {["Form name", "Status", "Form type", "Page", "Leads", "Created", ""].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {forms.map((f) => (
                  <tr key={f.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <Link className="font-semibold text-(--m-blue) hover:underline" href={metaHref(accountId, `/meta/instant_forms/${f.id}`)}>
                        {f.name}
                      </Link>
                      <p className="text-[11px] text-(--m-ink-3)">ID {f.id}</p>
                    </td>
                    <td className={TABLE.td}>{f.status === "published" ? <MBadge tone="green">Active</MBadge> : f.status === "draft" ? <MBadge>Draft</MBadge> : <MBadge tone="gray">Archived</MBadge>}</td>
                    <td className={TABLE.td}>{LEAD_FORM_TYPES.find((t) => t.id === f.formType)?.label}</td>
                    <td className={TABLE.td}>{state?.meta.pages[f.pageId]?.name}</td>
                    <td className={TABLE.td}>{leadsBy(f.id)}</td>
                    <td className={TABLE.td}>{fmtDate(f.createdAt)}</td>
                    <td className={TABLE.td + " text-right"}>
                      <MMenu
                        align="right"
                        trigger={({ toggle }) => (
                          <MButton size="xs" variant="outline" onClick={toggle}>
                            Actions
                          </MButton>
                        )}
                        items={[
                          { label: f.status === "draft" ? "Edit" : "Preview", onClick: () => router.push(metaHref(accountId, `/meta/instant_forms/${f.id}`)) },
                          { label: "Duplicate", onClick: async () => { const r = await run<{ id: string }>({ type: "meta.leadForm.duplicate", payload: { formId: f.id } }, { success: "Form duplicated" }); if (r.ok && r.data?.id) router.push(metaHref(accountId, `/meta/instant_forms/${r.data.id}`)); } },
                          { label: "Download leads", onClick: () => setDownloadFor(f) },
                          "divider",
                          { label: "Archive", disabled: f.status === "archived", onClick: () => void run({ type: "meta.leadForm.archive", payload: { formId: f.id } }, { success: "Form archived" }) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <DownloadLeadsDialog form={downloadFor} onClose={() => setDownloadFor(null)} />
      <MDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Create form"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setOpen(false)}>Cancel</MButton>
            <MButton variant="primary" disabled={pages.length === 0} onClick={() => void create()}>
              Next
            </MButton>
          </>
        }
      >
        <div className="space-y-3">
          <MField label="Facebook Page" hint="Forms belong to a Page. Leads are delivered to the Page.">
            <MSelect value={pageId || pages[0]?.id || ""} onChange={(e) => setPageId(e.target.value)} options={pages.map((p) => ({ value: p.id, label: p.name }))} />
          </MField>
          <MField label="Form name">
            <MTextInput value={name} debounceMs={0} placeholder="Untitled form" onCommit={setName} />
          </MField>
        </div>
      </MDialog>
    </div>
  );
}

// ------------------------------------------------------------------ Builder

export function FormBuilderRoute() {
  const p = useParams<{ formId: string }>();
  return <FormBuilderPage formId={p.formId} />;
}

export function FormBuilderPage({ formId }: { formId: string }) {
  const state = useSimState();
  const f = state?.meta.leadForms[formId];
  return (
    <MetaToolPage tool="Instant forms" title={f?.name ?? "Instant form"} subtitle={f ? `${f.status === "published" ? "Active" : f.status === "draft" ? "Draft" : "Archived"} · Form ID ${f.id}` : undefined} wide>
      <AccountGate>{(accountId) => (f ? <Builder form={f} accountId={accountId} /> : <Card><MEmpty title="Form not found" action={<Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/instant_forms")}>Back to forms</Link>} /></Card>)}</AccountGate>
    </MetaToolPage>
  );
}

type Changes = Partial<Pick<MetaLeadForm, "name" | "formType" | "intro" | "questions" | "questionsDescription" | "privacyPolicy" | "completion" | "sharing" | "language">>;

function Builder({ form, accountId }: { form: MetaLeadForm; accountId: string }) {
  const run = useMetaRun();
  const router = useRouter();
  const [local, setLocal] = useState<MetaLeadForm>(form);
  const [step, setStep] = useState<"intro" | "questions" | "review" | "privacy" | "completion">("intro");
  const [error, setError] = useState<string | null>(null);
  const [synced, setSynced] = useState(form);
  if (synced !== form) {
    setSynced(form);
    setLocal(form);
  }
  const locked = form.status !== "draft";
  const save = async (changes: Changes) => {
    setLocal({ ...local, ...changes } as MetaLeadForm);
    if (locked) return;
    const r = await run({ type: "meta.leadForm.update", payload: { formId: form.id, changes } }, { quiet: true });
    if (!r.ok) setError(r.error?.message ?? "Couldn't save the form.");
    else setError(null);
  };
  const questions = local.questions;
  const setQ = (qs: MetaLeadFormQuestion[]) => void save({ questions: qs });
  const publishErrors = [
    questions.length < LEAD_FORM_LIMITS.minQuestions && "Add at least one question to your form.",
    !isValidUrl(local.privacyPolicy.url) && "Add a link to your privacy policy.",
    !local.intro.headline.trim() && local.formType === "RICH_CREATIVE" && "Add a headline to your intro.",
  ].filter(Boolean) as string[];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={metaHref(accountId, "/meta/instant_forms")} className="inline-flex items-center gap-1 text-[13px] text-(--m-blue) hover:underline">
          <ChevronLeft className="size-4" /> All forms
        </Link>
        <div className="ml-auto flex gap-2">
          {locked ? (
            <MButton variant="outline" icon={<Copy className="size-4" />} onClick={async () => { const r = await run<{ id: string }>({ type: "meta.leadForm.duplicate", payload: { formId: form.id } }, { success: "Form duplicated" }); if (r.ok && r.data?.id) router.push(metaHref(accountId, `/meta/instant_forms/${r.data.id}`)); }}>
              Duplicate to edit
            </MButton>
          ) : (
            <MButton variant="success" disabled={publishErrors.length > 0} onClick={async () => { const r = await run({ type: "meta.leadForm.publish", payload: { formId: form.id } }, { quiet: true, success: "Form published" }); if (!r.ok) setError(r.error?.message ?? "Couldn't publish."); }}>
              Publish
            </MButton>
          )}
        </div>
      </div>
      {locked && (
        <MBanner tone="info" title={form.status === "archived" ? "This form is archived" : "This form is published"}>
          <span className="inline-flex items-center gap-1"><Lock className="size-3.5" /> Published forms can&apos;t be edited. Duplicate the form to make changes.</span>
        </MBanner>
      )}
      {error && <MBanner tone="error">{error}</MBanner>}
      {!locked && publishErrors.length > 0 && <MBanner tone="warning" title="Before you publish">{publishErrors.join(" ")}</MBanner>}
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <fieldset disabled={locked} className="min-w-0 space-y-4">
          <Card className="space-y-3 p-4">
            <MField label="Form name">
              <MTextInput value={local.name} onCommit={(name) => void save({ name })} />
            </MField>
            <MField label="Form type">
              <div className="space-y-2">
                {LEAD_FORM_TYPES.map((t) => (
                  <MRadio key={t.id} name="ft" checked={local.formType === t.id} onChange={() => void save({ formType: t.id })} label={t.label} description={t.description} />
                ))}
              </div>
            </MField>
          </Card>
          <Card className="space-y-3 p-4" >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Intro</h3>
              <button type="button" className="text-[12px] text-(--m-blue)" onClick={() => setStep("intro")}>Preview</button>
            </div>
            <MField label="Headline" counter={<span className="text-[12px] text-(--m-ink-3)">{local.intro.headline.length}/{LEAD_FORM_LIMITS.headlineMax}</span>}>
              <MTextInput value={local.intro.headline} maxLength={LEAD_FORM_LIMITS.headlineMax} onCommit={(headline) => void save({ intro: { ...local.intro, headline } })} />
            </MField>
            <MField label="Description" optional>
              <MTextInput multiline value={local.intro.description} maxLength={LEAD_FORM_LIMITS.descriptionMax} onCommit={(description) => void save({ intro: { ...local.intro, description } })} />
            </MField>
            <MField label="Background image">
              <MSelect value={local.intro.imageMode} onChange={(e) => void save({ intro: { ...local.intro, imageMode: e.target.value as MetaLeadForm["intro"]["imageMode"] } })} options={[{ value: "ad_image", label: "Use image from ad" }, { value: "custom", label: "Upload image" }, { value: "none", label: "No image" }]} />
            </MField>
          </Card>
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Questions</h3>
              <button type="button" className="text-[12px] text-(--m-blue)" onClick={() => setStep("questions")}>Preview</button>
            </div>
            <MField label="Description" optional hint="Let people know how their information will be used.">
              <MTextInput value={local.questionsDescription} onCommit={(questionsDescription) => void save({ questionsDescription })} />
            </MField>
            <ol className="space-y-2">
              {questions.map((q, i) => (
                <li key={q.id} className="rounded-md border border-(--m-rule) p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="text-[12px] font-semibold text-(--m-ink-3)">{q.kind === "prefill" ? `Prefill: ${PREFILL_LABEL[q.prefillType ?? ""] ?? q.prefillType}` : CUSTOM_LABEL[q.customType ?? ""] ?? "Custom question"}</p>
                      {q.kind === "custom" ? (
                        <MTextInput value={q.label} maxLength={80} placeholder="Ask a question" onCommit={(label) => setQ(questions.map((x, j) => (j === i ? { ...x, label } : x)))} />
                      ) : (
                        <p className="text-[13px]">{q.label}</p>
                      )}
                      {q.kind === "custom" && (q.customType === "MULTIPLE_CHOICE" || q.customType === "CONDITIONAL") && (
                        <div className="space-y-1.5 pl-3">
                          {q.choices.map((c, ci) => (
                            <div key={ci} className="flex gap-2">
                              <MInput value={c} onChange={(e) => setQ(questions.map((x, j) => (j === i ? { ...x, choices: x.choices.map((cc, k) => (k === ci ? e.target.value : cc)) } : x)))} />
                              <button type="button" aria-label="Remove answer" onClick={() => setQ(questions.map((x, j) => (j === i ? { ...x, choices: x.choices.filter((_, k) => k !== ci) } : x)))} className="text-(--m-ink-3) hover:text-(--m-red)">
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          ))}
                          {q.choices.length < LEAD_FORM_LIMITS.maxChoices && (
                            <MButton size="xs" variant="link" icon={<Plus className="size-3.5" />} onClick={() => setQ(questions.map((x, j) => (j === i ? { ...x, choices: [...x.choices, `Answer ${x.choices.length + 1}`] } : x)))}>
                              Add answer
                            </MButton>
                          )}
                        </div>
                      )}
                      <MCheckbox checked={q.required} onChange={(required) => setQ(questions.map((x, j) => (j === i ? { ...x, required } : x)))} label="Required" />
                    </div>
                    <div className="flex flex-col">
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => setQ(questions.map((x, j) => (j === i - 1 ? questions[i]! : j === i ? questions[i - 1]! : x)))} className="p-1 text-(--m-ink-3) disabled:opacity-30">
                        <ArrowUp className="size-4" />
                      </button>
                      <button type="button" aria-label="Move down" disabled={i === questions.length - 1} onClick={() => setQ(questions.map((x, j) => (j === i + 1 ? questions[i]! : j === i ? questions[i + 1]! : x)))} className="p-1 text-(--m-ink-3) disabled:opacity-30">
                        <ArrowDown className="size-4" />
                      </button>
                      <button type="button" aria-label="Remove question" onClick={() => setQ(questions.filter((_, j) => j !== i))} className="p-1 text-(--m-ink-3) hover:text-(--m-red)">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            {questions.length < LEAD_FORM_LIMITS.maxQuestions && (
              <div className="flex flex-wrap gap-2">
                <MSelect className="w-56" value="" placeholder="Add prefill question" onChange={(e) => e.target.value && setQ([...questions, { id: qid(), kind: "prefill", prefillType: e.target.value as MetaLeadFormQuestion["prefillType"], customType: null, label: PREFILL_LABEL[e.target.value] ?? e.target.value, choices: [], required: true, dependsOn: null }])} options={LEAD_FORM_PREFILL_QUESTIONS.filter((p) => !questions.some((q) => q.prefillType === p)).map((p) => ({ value: p, label: PREFILL_LABEL[p] ?? p }))} />
                <MSelect className="w-56" value="" placeholder="Add custom question" onChange={(e) => e.target.value && setQ([...questions, { id: qid(), kind: "custom", prefillType: null, customType: e.target.value as MetaLeadFormQuestion["customType"], label: "", choices: e.target.value === "MULTIPLE_CHOICE" || e.target.value === "CONDITIONAL" ? ["Answer 1", "Answer 2"] : [], required: true, dependsOn: null }])} options={LEAD_FORM_CUSTOM_QUESTION_TYPES.map((c) => ({ value: c, label: CUSTOM_LABEL[c] ?? c }))} />
              </div>
            )}
            <p className="text-[12px] text-(--m-ink-3)">
              {questions.length} of {LEAD_FORM_LIMITS.maxQuestions} questions. Prefill questions are filled in from people&apos;s profile information; each extra question tends to lower the completion rate.
            </p>
          </Card>
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Privacy policy</h3>
              <button type="button" className="text-[12px] text-(--m-blue)" onClick={() => setStep("privacy")}>Preview</button>
            </div>
            <MField label="Link text">
              <MTextInput value={local.privacyPolicy.linkText} maxLength={70} onCommit={(linkText) => void save({ privacyPolicy: { ...local.privacyPolicy, linkText } })} />
            </MField>
            <MField label="Link URL" error={local.privacyPolicy.url && !isValidUrl(local.privacyPolicy.url) ? "Enter a valid URL, like https://www.example.com/privacy." : null} hint="Required. Your privacy policy will appear on the form.">
              <MTextInput value={local.privacyPolicy.url} placeholder="https://www.example.com/privacy" onCommit={(url) => void save({ privacyPolicy: { ...local.privacyPolicy, url } })} />
            </MField>
            <MCheckbox checked={local.privacyPolicy.customDisclaimer !== null} onChange={(v) => void save({ privacyPolicy: { ...local.privacyPolicy, customDisclaimer: v ? "By submitting this form, you agree to be contacted about our services." : null } })} label="Add custom disclaimer" />
            {local.privacyPolicy.customDisclaimer !== null && <MTextInput multiline value={local.privacyPolicy.customDisclaimer} onCommit={(customDisclaimer) => void save({ privacyPolicy: { ...local.privacyPolicy, customDisclaimer } })} />}
          </Card>
          <Card className="space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold">Message for leads (completion)</h3>
              <button type="button" className="text-[12px] text-(--m-blue)" onClick={() => setStep("completion")}>Preview</button>
            </div>
            <MField label="Headline">
              <MTextInput value={local.completion.headline} maxLength={60} onCommit={(headline) => void save({ completion: { ...local.completion, headline } })} />
            </MField>
            <MField label="Description">
              <MTextInput multiline value={local.completion.description} onCommit={(description) => void save({ completion: { ...local.completion, description } })} />
            </MField>
            <MField label="Call to action">
              <MSelect value={local.completion.ctaType} onChange={(e) => void save({ completion: { ...local.completion, ctaType: e.target.value as MetaLeadForm["completion"]["ctaType"], ctaText: e.target.value === "CALL_BUSINESS" ? "Call business" : e.target.value === "DOWNLOAD" ? "Download" : "View website" } })} options={[{ value: "VIEW_WEBSITE", label: "View website" }, { value: "CALL_BUSINESS", label: "Call business" }, { value: "DOWNLOAD", label: "Download" }, { value: "NONE", label: "No button" }]} />
            </MField>
            {(local.completion.ctaType === "VIEW_WEBSITE" || local.completion.ctaType === "DOWNLOAD") && (
              <MField label="Website link">
                <MTextInput value={local.completion.url ?? ""} onCommit={(url) => void save({ completion: { ...local.completion, url: url || null } })} />
              </MField>
            )}
            {local.completion.ctaType === "CALL_BUSINESS" && (
              <MField label="Phone number">
                <MTextInput value={local.completion.phone ?? ""} onCommit={(phone) => void save({ completion: { ...local.completion, phone: phone || null } })} />
              </MField>
            )}
          </Card>
          <Card className="space-y-3 p-4">
            <h3 className="text-[15px] font-bold">Settings</h3>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13px] font-semibold">Sharing</p>
                <p className="text-[12px] text-(--m-ink-3)">Restricted: only people you deliver the ad to can submit. Open: the form can be shared.</p>
              </div>
              <MSelect className="w-36" value={local.sharing} onChange={(e) => void save({ sharing: e.target.value as "restricted" | "open" })} options={[{ value: "restricted", label: "Restricted" }, { value: "open", label: "Open" }]} />
            </div>
          </Card>
        </fieldset>
        <div className="lg:sticky lg:top-4 lg:self-start">
          <FormPreview form={local} step={step} onStep={setStep} />
          <CrmCard form={form} />
        </div>
      </div>
    </div>
  );
}

function CrmCard({ form }: { form: MetaLeadForm }) {
  const run = useMetaRun();
  return (
    <Card className="mt-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold">CRM integration</p>
          <p className="text-[12px] leading-4 text-(--m-ink-3)">Send lead stages from your CRM back to Meta. Required to optimize for Conversion leads.</p>
        </div>
        <MToggle checked={form.crmConnected} label="CRM connected" onChange={(connected) => void run({ type: "meta.leadForm.connectCrm", payload: { formId: form.id, connected } }, { success: connected ? "CRM connected" : "CRM disconnected" })} />
      </div>
    </Card>
  );
}

function FormPreview({ form, step, onStep }: { form: MetaLeadForm; step: string; onStep: (s: "intro" | "questions" | "review" | "privacy" | "completion") => void }) {
  const steps = ["intro", "questions", ...(form.formType === "HIGHER_INTENT" ? ["review"] : []), "privacy", "completion"] as ("intro" | "questions" | "review" | "privacy" | "completion")[];
  const cur = steps.includes(step as (typeof steps)[number]) ? step : "intro";
  const idx = steps.indexOf(cur as (typeof steps)[number]);
  return (
    <div className="rounded-[28px] border-8 border-[#1c1e21] bg-white p-0 text-[#050505] shadow-lg">
      <div className="flex items-center justify-between border-b border-[#e4e6eb] px-4 py-2.5 text-[12px]">
        <span className="font-semibold">{form.name}</span>
        <span className="text-[#65676b]">
          {idx + 1}/{steps.length}
        </span>
      </div>
      <div className="min-h-[360px] space-y-3 px-4 py-4 text-[13px]">
        {cur === "intro" && (
          <>
            {form.intro.imageMode !== "none" && <div className="aspect-[1.91/1] rounded-lg bg-gradient-to-br from-(--m-blue-fixed-soft) to-[#f0f2f5]" />}
            <p className="text-[17px] font-bold">{form.intro.headline || "Headline"}</p>
            <p className="text-[#65676b]">{form.intro.description}</p>
          </>
        )}
        {cur === "questions" && (
          <>
            {form.questionsDescription && <p className="text-[#65676b]">{form.questionsDescription}</p>}
            {form.questions.map((q) => (
              <div key={q.id}>
                <p className="mb-1 text-[12px] font-semibold">
                  {q.label || "Question"}
                  {!q.required && <span className="font-normal text-[#65676b]"> (optional)</span>}
                </p>
                {q.choices.length ? (
                  <div className="space-y-1">
                    {q.choices.map((c) => (
                      <div key={c} className="rounded-md border border-[#ced0d4] px-3 py-1.5">
                        {c}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-md border border-[#ced0d4] px-3 py-1.5 text-[#65676b]">{q.kind === "prefill" ? `${q.label} (prefilled)` : "Enter your answer"}</div>
                )}
              </div>
            ))}
            {form.questions.length === 0 && <p className="text-[#65676b]">Add questions to see them here.</p>}
          </>
        )}
        {cur === "review" && (
          <>
            <p className="text-[15px] font-bold">Review your info</p>
            <p className="text-[#65676b]">Make sure your info is correct before you submit.</p>
            {form.questions.slice(0, 4).map((q) => (
              <p key={q.id} className="border-b border-[#e4e6eb] py-1">
                <span className="text-[#65676b]">{q.label}:</span> Jordan Rivera
              </p>
            ))}
          </>
        )}
        {cur === "privacy" && (
          <>
            <p className="text-[15px] font-bold">Privacy policy</p>
            <p className="text-[#65676b]">By clicking Submit, you agree to send your info to {form.name.split(" ")[0]} who agrees to use it according to their privacy policy.</p>
            <p className="font-semibold text-(--m-blue-fixed)">{form.privacyPolicy.linkText || "Privacy policy"}</p>
            {form.privacyPolicy.customDisclaimer && <p className="text-[12px] text-[#65676b]">{form.privacyPolicy.customDisclaimer}</p>}
          </>
        )}
        {cur === "completion" && (
          <div className="pt-8 text-center">
            <p className="text-[17px] font-bold">{form.completion.headline}</p>
            <p className="mt-1 text-[#65676b]">{form.completion.description}</p>
            {form.completion.ctaType !== "NONE" && <span className="mt-4 inline-flex rounded-md bg-(--m-blue-fixed) px-4 py-2 font-semibold text-white">{form.completion.ctaText}</span>}
          </div>
        )}
      </div>
      <div className="flex justify-between border-t border-[#e4e6eb] px-4 py-2.5">
        <button type="button" disabled={idx === 0} onClick={() => onStep(steps[idx - 1]!)} className="text-[13px] font-semibold text-[#65676b] disabled:opacity-30">
          Back
        </button>
        <button type="button" disabled={idx === steps.length - 1} onClick={() => onStep(steps[idx + 1]!)} className={cn("rounded-md px-4 py-1.5 text-[13px] font-semibold", idx === steps.length - 2 ? "bg-(--m-blue-fixed) text-white" : "bg-[#e4e6eb]")}>
          {idx === steps.length - 2 ? "Submit" : "Next"}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Leads Center

export function LeadsCenterPage() {
  return (
    <MetaToolPage tool="Leads Center" title="Leads Center" subtitle="View, organize and follow up with the leads from your instant forms." wide>
      <AccountGate>{(accountId) => <Leads accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function Leads({ accountId }: { accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const params = useSearchParams();
  const [formId, setFormId] = useState(params.get("form") ?? "");
  const [stage, setStage] = useState<MetaLeadStage | "">("");
  const [sel, setSel] = useState<string[]>([]);
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const pages = data?.pages ?? [];
  const forms = Object.values(state?.meta.leadForms ?? {}).filter((f) => pages.some((p) => p.id === f.pageId));
  const leads = Object.values(state?.meta.leads ?? {})
    .filter((l) => forms.some((f) => f.id === l.formId) && (!formId || l.formId === formId) && (!stage || l.stage === stage))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const answer = (l: (typeof leads)[number], key: string) => {
    const f = state?.meta.leadForms[l.formId];
    const q = f?.questions.find((x) => x.prefillType === key);
    return (q ? l.answers[q.id] : undefined) ?? l.answers[key] ?? l.answers[key.toLowerCase()] ?? "";
  };
  // Leads Center's download follows the current filter and, like Meta's, is limited to date, name,
  // email, phone number, stage, source and owner. Full field data comes from the forms library.
  const download = () => {
    if (!state) return;
    const shown = new Set(leads.map((l) => l.id));
    const retrieved = retrieveLeads(state, [...new Set(leads.map((l) => l.formId))]).filter((l) => shown.has(l.id));
    downloadCsv(`leads_center_${state.now.slice(0, 10)}.csv`, leadsCenterCsvRows(retrieved, (s) => STAGE_LABEL[s as MetaLeadStage] ?? s));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <MSelect className="w-60" value={formId} onChange={(e) => { setFormId(e.target.value); setSel([]); }} options={[{ value: "", label: "All forms" }, ...forms.map((f) => ({ value: f.id, label: f.name }))]} />
        <MSelect className="w-44" value={stage} onChange={(e) => { setStage(e.target.value as MetaLeadStage | ""); setSel([]); }} options={[{ value: "", label: "All stages" }, ...LEAD_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))]} />
        {sel.length > 0 && <MSelect className="w-48" value="" placeholder={`Change stage (${sel.length})`} onChange={async (e) => { if (!e.target.value) return; const r = await run({ type: "meta.lead.updateStage", payload: { leadIds: sel, stage: e.target.value } }, { success: "Leads updated" }); if (r.ok) setSel([]); }} options={LEAD_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} />}
        <MButton className="ml-auto" variant="outline" icon={<Download className="size-4" />} onClick={download} disabled={leads.length === 0}>
          Download
        </MButton>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {LEAD_STAGES.map((s) => (
          <Card key={s} className="p-3">
            <p className="text-[12px] text-(--m-ink-3)">{STAGE_LABEL[s]}</p>
            <p className="text-[18px] font-bold">{leads.filter((l) => l.stage === s).length}</p>
          </Card>
        ))}
      </div>
      <Card>
        {leads.length === 0 ? (
          <MEmpty title="No leads yet" body="Leads appear here when people submit your instant forms. Publish a lead ad and fast-forward the sim clock to start getting leads." />
        ) : (
          <div className={TABLE.wrap + " rounded-none border-0"}>
            <table className={TABLE.table}>
              <thead>
                <tr>
                  <th className={TABLE.th}>
                    <input type="checkbox" aria-label="Select all leads" className="accent-(--m-blue)" checked={sel.length === leads.length} onChange={(e) => setSel(e.target.checked ? leads.map((l) => l.id) : [])} />
                  </th>
                  {["Name", "Email", "Phone", "Form", "Source", "Created", "Stage", "Notes"].map((h) => (
                    <th key={h} className={TABLE.th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {leads.slice(0, 500).map((l) => (
                  <tr key={l.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <input type="checkbox" aria-label="Select lead" className="accent-(--m-blue)" checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} />
                    </td>
                    <td className={TABLE.td + " font-semibold"}>{answer(l, "FULL_NAME") || [answer(l, "FIRST_NAME"), answer(l, "LAST_NAME")].filter(Boolean).join(" ") || "—"}</td>
                    <td className={TABLE.td}>{answer(l, "EMAIL") || "—"}</td>
                    <td className={TABLE.td}>{answer(l, "PHONE") || "—"}</td>
                    <td className={TABLE.td}>{state?.meta.leadForms[l.formId]?.name}</td>
                    <td className={TABLE.td}>
                      {l.platform === "ig" ? "Instagram" : l.platform === "msgr" ? "Messenger" : "Facebook"}
                      {l.isOrganic && <span className="block text-[11px] text-(--m-ink-3)">Organic</span>}
                    </td>
                    <td className={TABLE.td}>{fmtDateTime(l.createdAt)}</td>
                    <td className={TABLE.td}>
                      <MSelect className="w-36" value={l.stage} onChange={(e) => void run({ type: "meta.lead.updateStage", payload: { leadIds: [l.id], stage: e.target.value } })} options={LEAD_STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} />
                    </td>
                    <td className={TABLE.td}>
                      {l.notes.length > 0 && <p className="max-w-48 truncate text-[12px]">{l.notes.at(-1)}</p>}
                      <button type="button" className="text-[12px] text-(--m-blue) hover:underline" onClick={() => setNote({ id: l.id, text: "" })}>
                        Add note
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {leads.length > 500 && <p className="text-[12px] text-(--m-ink-3)">Showing the 500 most recent leads. Download to see all {leads.length}.</p>}
      <MDialog
        open={!!note}
        onClose={() => setNote(null)}
        title="Add note"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setNote(null)}>Cancel</MButton>
            <MButton variant="primary" disabled={!note?.text.trim()} onClick={async () => { if (!note) return; const r = await run({ type: "meta.lead.addNote", payload: { leadId: note.id, note: note.text.trim() } }, { success: "Note added" }); if (r.ok) setNote(null); }}>
              Save
            </MButton>
          </>
        }
      >
        <MTextInput multiline value={note?.text ?? ""} debounceMs={0} onCommit={(text) => note && setNote({ ...note, text })} placeholder="Called back, interested in a quote for next week…" />
      </MDialog>
    </div>
  );
}

/**
 * Forms library "Download leads": Download new leads (since the form's last download, saved on the form in the
 * workspace by meta.leadForm.recordDownload, like Meta keeps it on its servers) or Download by date range, as a CSV with every question's field data (lib/meta/create/leads.ts).
 */
function DownloadLeadsDialog({ form, onClose }: { form: MetaLeadForm | null; onClose: () => void }) {
  const state = useSimState();
  const run = useMetaRun();
  const [mode, setMode] = useState<"new" | "range">("range");
  const [preset, setPreset] = useState<"all" | "last_7d" | "last_30d" | "last_90d" | "custom">("all");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  if (!form || !state) return null;
  const last = state.meta.leadForms[form.id]?.lastDownloadAt ?? null;
  const range: LeadDateRange = mode === "new" ? { preset: "new", lastDownloadAt: last } : preset === "custom" ? { preset: "custom", since: since || toZonedDate(state.now), until: until || toZonedDate(state.now) } : { preset };
  const leads = retrieveLeads(state, [form.id], range);
  const save = async () => {
    downloadCsv(`${form.name.replace(/[^\w-]+/g, "_")}_leads_${state.now.slice(0, 10)}.csv`, leadsCsvRows(state, leads));
    await run({ type: "meta.leadForm.recordDownload", payload: { formId: form.id } }, { quiet: true });
    onClose();
  };
  return (
    <MDialog
      open
      onClose={onClose}
      title="Download leads"
      subtitle={form.name}
      width="max-w-lg"
      footer={
        <>
          <MButton onClick={onClose}>Cancel</MButton>
          <MButton variant="primary" icon={<Download className="size-4" />} disabled={leads.length === 0} onClick={() => void save()}>
            Download CSV
          </MButton>
        </>
      }
    >
      <div className="space-y-3">
        <MRadio name="lead-dl" checked={mode === "new"} onChange={() => setMode("new")} label="Download new leads" description={last ? `Leads received since your last download (${fmtDateTime(last)}).` : "You haven't downloaded leads from this form yet, so this includes every lead available."} />
        <MRadio name="lead-dl" checked={mode === "range"} onChange={() => setMode("range")} label="Download by date range" />
        {mode === "range" && (
          <div className="space-y-2 pl-6">
            <MSelect
              className="w-56"
              value={preset}
              onChange={(e) => setPreset(e.target.value as typeof preset)}
              options={[
                { value: "all", label: "Lifetime" },
                { value: "last_7d", label: "Last 7 days" },
                { value: "last_30d", label: "Last 30 days" },
                { value: "last_90d", label: "Last 90 days" },
                { value: "custom", label: "Custom" },
              ]}
            />
            {preset === "custom" && (
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <MInput type="date" aria-label="Start date" className="w-40" value={since} max={toZonedDate(state.now)} onChange={(e) => setSince(e.target.value)} />
                <span>to</span>
                <MInput type="date" aria-label="End date" className="w-40" value={until} max={toZonedDate(state.now)} onChange={(e) => setUntil(e.target.value)} />
              </div>
            )}
          </div>
        )}
        <p className="rounded-md bg-(--m-card-2) px-3 py-2 text-[12px] text-(--m-ink-2)">
          {leads.length === 0 ? "No leads match." : `${leads.length} lead${leads.length === 1 ? "" : "s"} will be downloaded.`} Leads can be downloaded for {LEAD_DOWNLOAD_DAYS} days after they&apos;re submitted, so download them regularly.
        </p>
      </div>
    </MDialog>
  );
}

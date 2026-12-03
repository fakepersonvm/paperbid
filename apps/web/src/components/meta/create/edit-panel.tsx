"use client";
// OWNER: meta ui-create. CONTRACT (fixed, docs/platforms/meta.md 6.3): MetaEditPanel.
// The ad-level editing experience of Ads Manager:
//  - layout "fullscreen": the /meta/adsmanager/manage/edit view with the left tree (campaign > ad sets >
//    ads), the form in the middle and a right column (campaign summary / audience definition +
//    estimated daily results / ad preview per placement), plus a bottom bar (Close, "All edits saved",
//    Back, Next, Publish).
//  - layout "panel": side-panel editing over the table (ui-manage's drawer hosts it).
//  - Multi-select edit of the same level shows shared fields only ("Mixed" values).
// Every change is saved as a draft (meta.<level>.update, asDraft: true, debounced) and validated live;
// Publish opens "Review and publish" (meta.drafts.validate + meta.drafts.publish).
// The legacy stub props {level, ids} are still accepted so either host version works.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronLeft, ChevronRight, FolderClosed, LayoutGrid, Loader2, RectangleHorizontal, Sparkles, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { sectionForField } from "@/lib/meta/create/errors";
import { hasUnpublished, treeIds, validateEntities, type ValidationItem } from "@/lib/meta/create/validate";
import { money } from "@/lib/meta/create/format";
import {
  OBJECTIVES,
  SPECIAL_AD_CATEGORIES,
  adSetsOf,
  adsOfCampaign,
  computeAdvantageState,
  withDraft,
  type MetaAdSet,
  type MetaCampaign,
  type MetaLevel,
  type MetaPlacementPosition,
} from "@/lib/meta/create/engine";
import { EditorStoreProvider, ValidationErrorsCtx, useEditorStore, useEntity } from "./edit/store";
import { addError, type FieldErrorMap } from "@/lib/meta/create/errors";
import { EditTree, useTreeNodes } from "./edit/tree";
import { CampaignForm } from "./edit/campaign-form";
import { AdSetForm } from "./edit/adset-form";
import { AdForm } from "./edit/ad-form";
import { MultiEdit } from "./edit/multi-edit";
import { PublishDialog } from "./edit/publish-dialog";
import { AudienceDefinitionCard, DailyResultsCard } from "./edit/side-cards";
import { AdPreviewPanel } from "./ad-preview";
import { MBadge, MBanner, MButton, MEmpty, MSpinner } from "./ui/primitives";

export interface MetaEditPanelProps {
  accountId: string; // "act_..."
  /** What is being edited. Multi-select edit of the same level is supported (shared fields only). */
  selection: { level: "campaign" | "adset" | "ad"; ids: string[] };
  /** "panel": slides in over the table (ui-manage tables). "fullscreen": the /meta/adsmanager/manage/edit page
   *  with the left tree (campaign > ad sets > ads) and the preview column. */
  layout: "panel" | "fullscreen";
  /** "create" right after the objective dialog (entities are new drafts), "edit" otherwise. */
  mode: "create" | "edit";
  /** User navigated the tree (e.g. clicked an ad set). The host updates the URL / selection. */
  onSelectionChange?(selection: { level: "campaign" | "adset" | "ad"; ids: string[] }): void;
  /** Close button / Escape. Drafts are already saved (every change dispatches with asDraft: true). */
  onClose(): void;
  /** After a successful meta.drafts.publish from inside the panel. */
  onPublished?(result: { published: { level: "campaign" | "adset" | "ad"; id: string }[] }): void;
  /** @deprecated legacy stub props; use `selection`. */
  level?: "campaign" | "adset" | "ad";
  /** @deprecated legacy stub props; use `selection`. */
  ids?: string[];
}

type Sel = { level: MetaLevel; ids: string[] };

function campaignIdOf(state: ReturnType<typeof useSimState>, sel: Sel): string | null {
  const id = sel.ids[0];
  if (!state || !id) return null;
  if (sel.level === "campaign") return state.meta.campaigns[id] ? id : null;
  if (sel.level === "adset") return state.meta.adSets[id]?.campaignId ?? null;
  return state.meta.ads[id]?.campaignId ?? null;
}

export function MetaEditPanel(props: MetaEditPanelProps) {
  return (
    <EditorStoreProvider>
      <PanelInner {...props} />
    </EditorStoreProvider>
  );
}

function PanelInner(props: MetaEditPanelProps) {
  const state = useSimState();
  const store = useEditorStore();
  const initial: Sel = props.selection ?? { level: props.level ?? "campaign", ids: props.ids ?? [] };
  const [sel, setSelState] = useState<Sel>(initial);
  const initialKey = `${initial.level}:${initial.ids.join(",")}`;
  const [syncedKey, setSyncedKey] = useState(initialKey);
  if (syncedKey !== initialKey) {
    // Host changed the selection (URL navigation): follow it.
    setSyncedKey(initialKey);
    setSelState(initial);
  }
  const accountId = props.accountId || (() => {
    const id = initial.ids[0];
    if (!state || !id) return "";
    return (state.meta.campaigns[id] ?? state.meta.adSets[id] ?? state.meta.ads[id])?.accountId ?? "";
  })();
  const multi = sel.ids.length > 1;
  const campaignId = multi ? null : campaignIdOf(state, sel);
  const ids = useMemo(() => (campaignId ? treeIds(state, campaignId) : []), [state, campaignId]);
  const nodes = useTreeNodes(campaignId);
  const validation = useMemo(() => (campaignId ? validateEntities(state, accountId, ids).items : multi ? validateEntities(state, accountId, sel.ids.map((id) => ({ level: sel.level, id }))).items : []), [state, accountId, ids, campaignId, multi, sel]);
  const validationMap = useMemo(() => {
    const m: Record<string, FieldErrorMap> = {};
    for (const it of validation) for (const e of it.errors) if (e.field) m[it.id] = addError(m[it.id] ?? {}, { field: e.field, message: e.message });
    return m;
  }, [validation]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [jumpField, setJumpField] = useState<string | null>(null);

  const select = useCallback(
    (level: MetaLevel, id: string) => {
      const next = { level, ids: [id] };
      setSelState(next);
      props.onSelectionChange?.(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.onSelectionChange],
  );

  const close = useCallback(async () => {
    await store.flush();
    props.onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.flush, props.onClose]);

  useEffect(() => {
    if (props.layout !== "fullscreen") return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) && !document.querySelector("dialog[open]")) void close();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [props.layout, close]);

  // Scroll to a field's section after jumping from the publish dialog.
  useEffect(() => {
    if (!jumpField) return;
    const t = setTimeout(() => {
      const el = document.getElementById(`sec-${sel.level}-${sectionForField(sel.level, jumpField)}`) ?? document.getElementById(`sec-${sel.level}-setup`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
      setJumpField(null);
    }, 60);
    return () => clearTimeout(t);
  }, [jumpField, sel.level]);

  const unpublished = useMemo(() => {
    if (!state) return [];
    const list = campaignId ? ids : sel.ids.map((id) => ({ level: sel.level, id }));
    return list.filter(({ level, id }) => {
      const e = level === "campaign" ? state.meta.campaigns[id] : level === "adset" ? state.meta.adSets[id] : state.meta.ads[id];
      return (e && e.status !== "DELETED" && hasUnpublished(e)) || !!store.pending[id];
    });
  }, [state, campaignId, ids, sel, store.pending]);

  if (!state) return <MSpinner label="Loading" />;
  const current = sel.ids[0];
  const exists = current && (sel.level === "campaign" ? state.meta.campaigns[current] : sel.level === "adset" ? state.meta.adSets[current] : state.meta.ads[current]);
  if (!exists || exists.status === "DELETED") {
    return (
      <div className="p-6">
        <MEmpty title="This item isn't available" body="It may have been deleted or discarded. Close the editor to go back to your campaigns." action={<MButton onClick={() => void close()}>Close</MButton>} />
      </div>
    );
  }

  const flat = nodes.map((n) => ({ level: n.level, id: n.id }));
  const idx = flat.findIndex((n) => n.id === current);
  const errCount = validation.reduce((n, v) => n + v.errors.length, 0);
  const currentErrors = validation.find((v) => v.id === current);
  const form = multi ? (
    <MultiEdit level={sel.level} ids={sel.ids} />
  ) : sel.level === "campaign" ? (
    <CampaignForm key={current} id={current} accountId={accountId} />
  ) : sel.level === "adset" ? (
    <AdSetForm key={current} id={current} accountId={accountId} />
  ) : (
    <AdForm key={current} id={current} accountId={accountId} />
  );

  const footer = (
    <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 border-t border-(--m-rule) bg-(--m-card) px-4 py-2.5">
      <MButton variant="secondary" onClick={() => void close()}>
        Close
      </MButton>
      <SaveStatus errCount={errCount} />
      <div className="ml-auto flex items-center gap-2">
        {!multi && idx > 0 && (
          <MButton variant="outline" icon={<ChevronLeft className="size-4" />} onClick={() => select(flat[idx - 1]!.level, flat[idx - 1]!.id)}>
            Back
          </MButton>
        )}
        {!multi && idx >= 0 && idx < flat.length - 1 && (
          <MButton variant="primary" onClick={() => select(flat[idx + 1]!.level, flat[idx + 1]!.id)}>
            Next <ChevronRight className="size-4" />
          </MButton>
        )}
        <MButton
          variant="success"
          disabled={unpublished.length === 0}
          onClick={async () => {
            await store.flush();
            setPublishOpen(true);
          }}
        >
          Publish
        </MButton>
      </div>
    </div>
  );

  const rightColumn = !multi && <RightColumn level={sel.level} id={current} accountId={accountId} />;
  const levelErrorsBanner = currentErrors && currentErrors.errors.length > 0 && (
    <MBanner tone="error" title={`${currentErrors.errors.length} issue${currentErrors.errors.length === 1 ? "" : "s"} to fix before publishing`}>
      <ul className="list-disc pl-4">
        {currentErrors.errors.slice(0, 4).map((e, i) => (
          <li key={i}>
            <button type="button" className="text-left hover:underline" onClick={() => setJumpField(e.field ?? "")}>
              {e.message}
            </button>
          </li>
        ))}
      </ul>
    </MBanner>
  );
  const warningsBanner = currentErrors && currentErrors.warnings.length > 0 && (
    <MBanner tone="warning">
      {currentErrors.warnings.slice(0, 3).map((w, i) => (
        <span key={i} className="block">
          {w.message}
        </span>
      ))}
    </MBanner>
  );

  const publishDialog = (
    <PublishDialog
      open={publishOpen}
      onClose={() => setPublishOpen(false)}
      accountId={accountId}
      targets={unpublished}
      validation={validation}
      onJump={(level, id, field) => {
        setPublishOpen(false);
        select(level, id);
        if (field) setJumpField(field);
      }}
      onPublished={(r) => props.onPublished?.(r)}
    />
  );

  if (props.layout === "panel") {
    return (
      <ValidationErrorsCtx.Provider value={validationMap}>
      <div className="flex min-h-full flex-col bg-(--m-bg)">
        {!multi && campaignId && <Breadcrumbs nodes={nodes} current={current} onSelect={select} validation={validation} />}
        <div className="flex-1 space-y-3 p-4">
          {props.mode === "create" && <MBadge tone="green">New campaign draft</MBadge>}
          {levelErrorsBanner}
          {warningsBanner}
          {form}
          {rightColumn && <div className="space-y-3 pt-2">{rightColumn}</div>}
        </div>
        {footer}
        {publishDialog}
      </div>
      </ValidationErrorsCtx.Provider>
    );
  }

  return (
    <ValidationErrorsCtx.Provider value={validationMap}>
    <div className="flex min-h-full flex-1 flex-col bg-(--m-bg)">
      <div className="flex flex-1 items-start">
        {!multi && campaignId && (
          <aside className="sticky top-0 hidden max-h-[calc(100dvh-3rem)] w-[280px] shrink-0 overflow-y-auto border-r border-(--m-rule) bg-(--m-card) p-2 lg:block">
            <p className="px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wide text-(--m-ink-3) uppercase">{props.mode === "create" ? "New campaign" : "Editing"}</p>
            <EditTree campaignId={campaignId} selectedId={current} onSelect={select} validation={validation} />
          </aside>
        )}
        <main className="min-w-0 flex-1 px-4 py-4 lg:px-6">
          <div className="mx-auto max-w-[720px] space-y-3">
            <div className="lg:hidden">{!multi && campaignId && <Breadcrumbs nodes={nodes} current={current} onSelect={select} validation={validation} />}</div>
            {levelErrorsBanner}
            {warningsBanner}
            {form}
          </div>
        </main>
        {rightColumn && <aside className="sticky top-0 hidden max-h-[calc(100dvh-3rem)] w-[400px] shrink-0 space-y-3 overflow-y-auto p-4 xl:block">{rightColumn}</aside>}
      </div>
      {rightColumn && <div className="space-y-3 px-4 pb-4 xl:hidden">{rightColumn}</div>}
      {footer}
      {publishDialog}
    </div>
    </ValidationErrorsCtx.Provider>
  );
}

function SaveStatus({ errCount }: { errCount: number }) {
  const { saving, pending, lastError } = useEditorStore();
  const dirty = Object.keys(pending).length > 0;
  return (
    <span className="flex items-center gap-3 text-[12px] text-(--m-ink-3)" aria-live="polite">
      {lastError ? (
        <span className="flex items-center gap-1 text-(--m-red)">
          <X className="size-3.5" /> {lastError}
        </span>
      ) : saving || dirty ? (
        <span className="flex items-center gap-1">
          <Loader2 className="size-3.5 animate-spin" /> Saving draft…
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <Check className="size-3.5 text-(--m-green)" /> All edits saved
        </span>
      )}
      {errCount > 0 && (
        <span className="flex items-center gap-1 text-(--m-red)">
          <AlertCircle className="size-3.5" /> {errCount} error{errCount === 1 ? "" : "s"}
        </span>
      )}
    </span>
  );
}

const LEVEL_ICON = { campaign: FolderClosed, adset: LayoutGrid, ad: RectangleHorizontal } as const;

function Breadcrumbs({ nodes, current, onSelect, validation }: { nodes: ReturnType<typeof useTreeNodes>; current: string; onSelect: (l: MetaLevel, id: string) => void; validation: ValidationItem[] }) {
  const cur = nodes.find((n) => n.id === current);
  const chain = [] as typeof nodes;
  let n = cur;
  while (n) {
    chain.unshift(n);
    const pid: string | null = n.parentId;
    n = pid ? nodes.find((x) => x.id === pid) : undefined;
  }
  const siblings = cur ? nodes.filter((x) => x.parentId === cur.parentId && x.level === cur.level) : [];
  return (
    <div className="sticky top-0 z-10 border-b border-(--m-rule) bg-(--m-card) px-4 py-2">
      <div className="flex flex-wrap items-center gap-1 text-[13px]">
        {chain.map((c, i) => {
          const Icon = LEVEL_ICON[c.level];
          const errs = validation.find((v) => v.id === c.id)?.errors.length ?? 0;
          return (
            <span key={c.id} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 text-(--m-ink-3)" />}
              <button type="button" onClick={() => onSelect(c.level, c.id)} className={cn("flex max-w-[200px] items-center gap-1 rounded px-1.5 py-1 hover:bg-(--m-hover)", c.id === current && "font-semibold text-(--m-sel-ink)")}>
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{c.name || "Untitled"}</span>
                {errs > 0 && <AlertCircle className="size-3.5 shrink-0 text-(--m-red)" />}
              </button>
            </span>
          );
        })}
      </div>
      {nodes.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {nodes
            .filter((x) => x.level !== cur?.level || siblings.length > 1)
            .filter((x) => x.parentId === cur?.id || (siblings.length > 1 && siblings.includes(x)))
            .slice(0, 8)
            .map((x) => (
              <button key={x.id} type="button" onClick={() => onSelect(x.level, x.id)} className={cn("rounded-full border px-2 py-0.5 text-[12px]", x.id === current ? "border-(--m-blue) bg-(--m-sel) text-(--m-sel-ink)" : "border-(--m-rule) text-(--m-ink-2) hover:bg-(--m-hover)")}>
                {x.name || "Untitled"}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function RightColumn({ level, id, accountId }: { level: MetaLevel; id: string; accountId: string }) {
  if (level === "campaign") return <CampaignSummary id={id} />;
  if (level === "adset") return <AdSetSide id={id} accountId={accountId} />;
  return <AdSide id={id} accountId={accountId} />;
}

function useParentCampaign(campaignId: string | null): MetaCampaign | null {
  const state = useSimState();
  const { pending } = useEditorStore();
  return useMemo(() => {
    const raw = campaignId ? state?.meta.campaigns[campaignId] : undefined;
    return raw ? ({ ...withDraft(raw), ...(pending[raw.id]?.changes ?? {}) } as MetaCampaign) : null;
  }, [state, campaignId, pending]);
}

function CampaignSummary({ id }: { id: string }) {
  const state = useSimState();
  const { entity: c } = useEntity("campaign", id);
  const { pending } = useEditorStore();
  if (!c || !state) return null;
  const sets = adSetsOf(state, id).map((s) => ({ ...withDraft(s), ...(pending[s.id]?.changes ?? {}) })) as MetaAdSet[];
  const ads = adsOfCampaign(state, id);
  const adv = computeAdvantageState(c, sets);
  return (
    <section className="space-y-3 rounded-lg border border-(--m-rule) bg-(--m-card) p-4 text-[13px]">
      <h3 className="text-[15px] font-bold">Campaign summary</h3>
      <dl className="space-y-1.5">
        <div className="flex justify-between gap-3">
          <dt className="text-(--m-ink-3)">Objective</dt>
          <dd className="font-medium">{OBJECTIVES[c.objective].label}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-(--m-ink-3)">Setup</dt>
          <dd className="flex items-center gap-1 font-medium">{adv.state !== "DISABLED" ? <><Sparkles className="size-3.5 text-(--m-blue)" /> Advantage+ on</> : c.advantagePlusSetup ? "Advantage+ (incomplete)" : "Manual"}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-(--m-ink-3)">Budget</dt>
          <dd className="font-medium">{c.advantageCampaignBudget && c.budget ? `${money(c.budget.amount)} ${c.budget.type === "DAILY" ? "daily" : "lifetime"}` : `Set on ${sets.length} ad set${sets.length === 1 ? "" : "s"}`}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-(--m-ink-3)">Ad sets / ads</dt>
          <dd className="font-medium">
            {sets.length} / {ads.length}
          </dd>
        </div>
        {c.specialAdCategories.length > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-(--m-ink-3)">Special ad categories</dt>
            <dd className="text-right font-medium">{c.specialAdCategories.map((s) => SPECIAL_AD_CATEGORIES[s].label).join(", ")}</dd>
          </div>
        )}
      </dl>
      <p className="border-t border-(--m-rule-2) pt-2 text-[12px] leading-4 text-(--m-ink-3)">
        {c.publishedAt ? "Edits are saved as drafts. They don't affect delivery until you publish." : "This campaign is a draft. Nothing runs or spends until you publish."}
      </p>
    </section>
  );
}

function AdSetSide({ id, accountId }: { id: string; accountId: string }) {
  const { entity: s } = useEntity("adset", id);
  const c = useParentCampaign(s?.campaignId ?? null);
  if (!s || !c) return null;
  return (
    <>
      <AudienceDefinitionCard accountId={accountId} campaign={c} adSet={s} />
      <DailyResultsCard accountId={accountId} campaign={c} adSet={s} adSetId={id} />
    </>
  );
}

function AdSide({ id, accountId }: { id: string; accountId: string }) {
  const state = useSimState();
  const { entity: ad } = useEntity("ad", id);
  const { pending } = useEditorStore();
  const set = ad ? state?.meta.adSets[ad.adSetId] : undefined;
  const placements = useMemo(() => {
    if (!set) return null;
    const s = { ...withDraft(set), ...(pending[set.id]?.changes ?? {}) } as MetaAdSet;
    return s.placements.mode === "manual" ? (s.placements.positions as MetaPlacementPosition[]) : null;
  }, [set, pending]);
  if (!ad) return null;
  return (
    <section className="rounded-lg border border-(--m-rule) bg-(--m-card) p-4">
      <AdPreviewPanel accountId={accountId} creative={ad.creative} identity={ad.identity} placements={placements} />
    </section>
  );
}

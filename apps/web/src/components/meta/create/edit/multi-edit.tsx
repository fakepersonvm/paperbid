"use client";
// OWNER: meta ui-create. Multi-edit (several campaigns, ad sets or ads selected in the table): like
// Ads Manager, only settings the items share are editable, values that differ show "Mixed", and
// changing a field applies it to every selected item as a draft.

import { useMemo } from "react";
import type { ReactNode } from "react";
import { useSimState } from "@/lib/sim/provider";
import {
  ATTRIBUTION_MODEL_INFO,
  CTAS_BY_DESTINATION,
  CTA_LABELS,
  PERFORMANCE_GOALS,
  bidStrategyLabel,
  withDraft,
  type MetaAd,
  type MetaAdSet,
  type MetaBidStrategy,
  type MetaCampaign,
  type MetaCtaType,
  type MetaLevel,
} from "@/lib/meta/create/engine";
import { fromLocalInput, toLocalInput } from "@/lib/meta/create/format";
import { useEditorStore } from "./store";
import { MBanner, MField, MInput, MNumberInput, MSection, MSelect, MTextInput, MToggle, MBadge } from "../ui/primitives";

const MIXED = "__mixed";

function same<T>(vals: T[]): T | typeof MIXED {
  if (vals.length === 0) return MIXED;
  const first = JSON.stringify(vals[0]);
  return vals.every((v) => JSON.stringify(v) === first) ? vals[0]! : MIXED;
}

function Row({ label, mixed, children }: { label: string; mixed: boolean; children: ReactNode }) {
  return (
    <MField label={<span className="flex items-center gap-2">{label}{mixed && <MBadge>Mixed</MBadge>}</span> as unknown as string}>
      {children}
    </MField>
  );
}

export function MultiEdit({ level, ids }: { level: MetaLevel; ids: string[] }) {
  const state = useSimState();
  const store = useEditorStore();
  const items = useMemo(() => {
    if (!state) return [];
    const src = level === "campaign" ? state.meta.campaigns : level === "adset" ? state.meta.adSets : state.meta.ads;
    return ids.map((id) => src[id]).filter(Boolean).map((e) => ({ ...withDraft(e as MetaCampaign), ...(store.pending[e!.id]?.changes ?? {}) })) as (MetaCampaign | MetaAdSet | MetaAd)[];
  }, [state, level, ids, store.pending]);
  const apply = (changes: (e: MetaCampaign | MetaAdSet | MetaAd) => Record<string, unknown> | null) => {
    for (const e of items) {
      const ch = changes(e);
      if (ch) store.update(level, e.id, ch);
    }
  };
  const archived = items.filter((e) => e.status === "ARCHIVED" || e.status === "DELETED").length;
  const statusVal = same(items.map((e) => e.status));

  return (
    <div className="space-y-4">
      <MBanner tone="info" title={`Editing ${items.length} ${level === "adset" ? "ad sets" : `${level}s`}`}>
        Settings that are different across the selected items show as Mixed. Changing a setting applies it to all of them as a draft.
      </MBanner>
      {archived > 0 && <MBanner tone="warning">{archived} archived or deleted item(s) can&apos;t be edited and will be skipped when publishing.</MBanner>}
      <MSection title="Status">
        <div className="flex items-center gap-3">
          <MToggle checked={statusVal === "ACTIVE"} label="Status" onChange={(v) => apply(() => ({ status: v ? "ACTIVE" : "PAUSED" }))} />
          <span className="text-[13px]">{statusVal === MIXED ? "Mixed: some on, some off" : statusVal === "ACTIVE" ? "On" : "Off"}</span>
        </div>
      </MSection>
      {level === "campaign" && <CampaignMulti items={items as MetaCampaign[]} apply={apply} />}
      {level === "adset" && <AdSetMulti items={items as MetaAdSet[]} apply={apply} campaigns={state?.meta.campaigns ?? {}} />}
      {level === "ad" && <AdMulti items={items as MetaAd[]} apply={apply} />}
    </div>
  );
}

type Apply = (f: (e: MetaCampaign | MetaAdSet | MetaAd) => Record<string, unknown> | null) => void;

function CampaignMulti({ items, apply }: { items: MetaCampaign[]; apply: Apply }) {
  const cbo = items.filter((c) => c.advantageCampaignBudget);
  const budget = same(cbo.map((c) => c.budget?.amount ?? null));
  const btype = same(cbo.map((c) => c.budget?.type ?? null));
  const cap = same(items.map((c) => c.spendCap));
  return (
    <>
      <MSection title="Budget" subtitle={cbo.length === items.length ? "Advantage+ campaign budget" : `${cbo.length} of ${items.length} campaigns use Advantage+ campaign budget. Budget changes apply to those campaigns only.`}>
        {cbo.length > 0 && btype !== MIXED ? (
          <Row label={btype === "LIFETIME" ? "Lifetime budget" : "Daily budget"} mixed={budget === MIXED}>
            <MNumberInput value={budget === MIXED ? null : budget} placeholder={budget === MIXED ? "Mixed" : undefined} prefix="$" min={0} onCommit={(v) => v !== null && apply((c) => ((c as MetaCampaign).advantageCampaignBudget && (c as MetaCampaign).budget ? { budget: { ...(c as MetaCampaign).budget!, amount: v } } : null))} />
          </Row>
        ) : (
          <p className="text-[13px] text-(--m-ink-3)">{cbo.length === 0 ? "Budgets are set on the ad sets of these campaigns." : "These campaigns use different budget types."}</p>
        )}
      </MSection>
      <MSection title="Campaign spending limit">
        <Row label="Spending limit" mixed={cap === MIXED}>
          <MNumberInput value={cap === MIXED ? null : cap} placeholder={cap === MIXED ? "Mixed" : "No limit"} prefix="$" min={0} onCommit={(v) => apply(() => ({ spendCap: v }))} />
        </Row>
      </MSection>
    </>
  );
}

function AdSetMulti({ items, apply, campaigns }: { items: MetaAdSet[]; apply: Apply; campaigns: Record<string, MetaCampaign> }) {
  const own = items.filter((s) => s.budget && !campaigns[s.campaignId]?.advantageCampaignBudget);
  const budget = same(own.map((s) => s.budget!.amount));
  const btype = same(own.map((s) => s.budget!.type));
  const end = same(items.map((s) => s.schedule.endTime));
  const attr = same(items.map((s) => s.attribution));
  const pl = same(items.map((s) => s.placements.mode));
  const aa = same(items.map((s) => s.audience.advantageAudience));
  const goals = Array.from(new Set(items.map((s) => s.performanceGoal)));
  const bidOptions = (["LOWEST_COST_WITHOUT_CAP", "COST_CAP", "LOWEST_COST_WITH_BID_CAP", "LOWEST_COST_WITH_MIN_ROAS"] as MetaBidStrategy[]).filter((b) => goals.every((g) => PERFORMANCE_GOALS[g].bidStrategies.includes(b)));
  const bid = same(own.map((s) => s.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP"));
  const bidAmt = same(own.map((s) => s.bidAmount));
  return (
    <>
      <MSection title="Budget & schedule">
        <div className="space-y-3">
          {own.length > 0 && btype !== MIXED ? (
            <Row label={btype === "LIFETIME" ? "Lifetime budget" : "Daily budget"} mixed={budget === MIXED}>
              <MNumberInput value={budget === MIXED ? null : budget} placeholder={budget === MIXED ? "Mixed" : undefined} prefix="$" min={0} onCommit={(v) => v !== null && apply((s) => ((s as MetaAdSet).budget && !campaigns[(s as MetaAdSet).campaignId]?.advantageCampaignBudget ? { budget: { ...(s as MetaAdSet).budget!, amount: v } } : null))} />
            </Row>
          ) : (
            <p className="text-[13px] text-(--m-ink-3)">{own.length === 0 ? "These ad sets use Advantage+ campaign budget." : "These ad sets use different budget types."}</p>
          )}
          <Row label="End date" mixed={end === MIXED}>
            <MInput type="datetime-local" step={3600} value={end === MIXED ? "" : toLocalInput(end)} onChange={(e) => apply((s) => ({ schedule: { ...(s as MetaAdSet).schedule, endTime: fromLocalInput(e.target.value) } }))} />
          </Row>
          {own.length > 0 && (
            <Row label="Bid strategy" mixed={bid === MIXED}>
              <MSelect value={bid === MIXED ? "" : bid} placeholder="Mixed" options={bidOptions.map((b) => ({ value: b, label: bidStrategyLabel(b, goals.length === 1 ? goals[0]! : null) }))} onChange={(e) => apply((s) => (campaigns[(s as MetaAdSet).campaignId]?.advantageCampaignBudget ? null : { bidStrategy: e.target.value, bidAmount: e.target.value === "COST_CAP" || e.target.value === "LOWEST_COST_WITH_BID_CAP" ? (s as MetaAdSet).bidAmount : null }))} />
            </Row>
          )}
          {own.length > 0 && bid !== MIXED && (bid === "COST_CAP" || bid === "LOWEST_COST_WITH_BID_CAP") && (
            <Row label={bid === "COST_CAP" ? "Cost per result goal" : "Bid control"} mixed={bidAmt === MIXED}>
              <MNumberInput value={bidAmt === MIXED ? null : bidAmt} placeholder={bidAmt === MIXED ? "Mixed" : undefined} prefix="$" min={0} onCommit={(v) => apply(() => ({ bidAmount: v }))} />
            </Row>
          )}
        </div>
      </MSection>
      <MSection title="Audience & placements">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[13px] font-semibold">Advantage+ audience {aa === MIXED && <MBadge>Mixed</MBadge>}</span>
            <MToggle checked={aa === true} label="Advantage+ audience" onChange={(v) => apply((s) => ({ audience: { ...(s as MetaAdSet).audience, advantageAudience: v } }))} />
          </div>
          <Row label="Placements" mixed={pl === MIXED}>
            <MSelect value={pl === MIXED ? "" : pl} placeholder="Mixed" options={[{ value: "advantage", label: "Advantage+ placements" }, { value: "manual", label: "Manual placements (keep each ad set's selections)" }]} onChange={(e) => apply((s) => (e.target.value === "advantage" ? { placements: { ...(s as MetaAdSet).placements, mode: "advantage", positions: [], platforms: [] } } : (s as MetaAdSet).placements.mode === "manual" ? null : null))} />
          </Row>
          <p className="text-[12px] text-(--m-ink-3)">To change locations, age or detailed targeting, edit ad sets one at a time.</p>
        </div>
      </MSection>
      <MSection title="Attribution setting">
        <Row label="Attribution model" mixed={attr === MIXED}>
          <MSelect value={attr === MIXED ? "" : attr.model} placeholder="Mixed" options={(["STANDARD", "INCREMENTAL"] as const).map((m) => ({ value: m, label: ATTRIBUTION_MODEL_INFO[m].label }))} onChange={(e) => apply((s) => ({ attribution: { ...(s as MetaAdSet).attribution, model: e.target.value } }))} />
        </Row>
      </MSection>
    </>
  );
}

function AdMulti({ items, apply }: { items: MetaAd[]; apply: Apply }) {
  const primary = same(items.map((a) => a.creative.primaryTexts[0] ?? ""));
  const headline = same(items.map((a) => a.creative.headlines[0] ?? ""));
  const url = same(items.map((a) => a.creative.destination.url));
  const cta = same(items.map((a) => a.creative.callToAction));
  const params = same(items.map((a) => a.tracking.urlParameters));
  const destTypes = Array.from(new Set(items.map((a) => a.creative.destination.type)));
  const ctaOptions = (CTAS_BY_DESTINATION[destTypes[0] ?? "WEBSITE"] ?? []).filter((c) => destTypes.every((d) => (CTAS_BY_DESTINATION[d] ?? []).includes(c)));
  const setCr = (f: (a: MetaAd) => Partial<MetaAd["creative"]>) => apply((a) => ({ creative: { ...(a as MetaAd).creative, ...f(a as MetaAd) } }));
  return (
    <>
      <MSection title="Ad creative" subtitle="Text changes replace the first text option on each ad. Editing creative sends ads to review again.">
        <div className="space-y-3">
          <Row label="Primary text" mixed={primary === MIXED}>
            <MTextInput multiline value={primary === MIXED ? "" : primary} placeholder={primary === MIXED ? "Mixed" : "Tell people what your ad is about"} onCommit={(t) => setCr((a) => ({ primaryTexts: [t, ...a.creative.primaryTexts.slice(1)] }))} />
          </Row>
          <Row label="Headline" mixed={headline === MIXED}>
            <MTextInput value={headline === MIXED ? "" : headline} placeholder={headline === MIXED ? "Mixed" : "Write a short headline"} onCommit={(t) => setCr((a) => ({ headlines: [t, ...a.creative.headlines.slice(1)] }))} />
          </Row>
          <Row label="Call to action" mixed={cta === MIXED}>
            <MSelect value={cta === MIXED ? "" : cta} placeholder="Mixed" options={ctaOptions.map((c) => ({ value: c, label: CTA_LABELS[c] }))} onChange={(e) => setCr(() => ({ callToAction: e.target.value as MetaCtaType }))} />
          </Row>
        </div>
      </MSection>
      <MSection title="Destination & tracking">
        <div className="space-y-3">
          {destTypes.length === 1 && destTypes[0] === "WEBSITE" ? (
            <Row label="Website URL" mixed={url === MIXED}>
              <MTextInput value={url === MIXED ? "" : url ?? ""} placeholder={url === MIXED ? "Mixed" : "https://www.example.com"} onCommit={(t) => setCr((a) => ({ destination: { ...a.creative.destination, url: t || null } }))} />
            </Row>
          ) : (
            <p className="text-[13px] text-(--m-ink-3)">The selected ads use different destinations.</p>
          )}
          <Row label="URL parameters" mixed={params === MIXED}>
            <MTextInput value={params === MIXED ? "" : params} placeholder={params === MIXED ? "Mixed" : "utm_source=facebook&utm_medium=paid"} onCommit={(t) => apply((a) => ({ tracking: { ...(a as MetaAd).tracking, urlParameters: t } }))} />
          </Row>
        </div>
      </MSection>
    </>
  );
}

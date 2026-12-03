"use client";
// Recommendations with optimization score: score ring (account or campaign), category tabs, recommendation cards
// grouped by type with score uplift and estimated weekly impact, Apply / Dismiss (both raise the score), "View" for
// recommendations that need edits, an Auto-apply tab and a History tab.
// Sources: https://support.google.com/google-ads/answer/9061546 (optimization score),
// https://developers.google.com/google-ads/api/reference/rpc/v26/RecommendationTypeEnum.RecommendationType (verified 2026-11).
// OWNER: google ui-manage.

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { spec, type GoogleRecommendation, type GoogleRecommendationType } from "@/components/google/shell/engine";
import { Card, CoachTip, GButton, GLinkButton, Notice, UnderlineTabs, gFocus } from "@/components/google/shell/ui";
import { useGoogleCommand } from "@/components/google/shell/use-command";
import { ManageFrame, type ReadyScope } from "../frame";
import { PageHeader } from "../page-header";
import { fmtDateTime, fmtInt, fmtMoney } from "../lib/format";

export function RecommendationsPage() {
  return <ManageFrame>{(s) => <RecommendationsView s={s} />}</ManageFrame>;
}

type Tab = "ALL" | (typeof spec.RECOMMENDATION_CATEGORIES)[number]["id"] | "AUTO_APPLY" | "HISTORY";

export function scopedRecommendations(s: ReadyScope, status: GoogleRecommendation["status"][] = ["ACTIVE"]): GoogleRecommendation[] {
  return Object.values(s.state.google.recommendations).filter(
    (r) => r.customerId === s.customerId && status.includes(r.status) && (!s.campaignId || r.campaignId === s.campaignId) && (!s.adGroupId || !r.adGroupId || r.adGroupId === s.adGroupId),
  );
}

/** Account (or campaign) optimization score, 0..1 or null when not shown. */
export function optimizationScoreOf(s: ReadyScope): number | null {
  if (s.campaignId) return s.state.google.campaigns[s.campaignId]?.serving.optimizationScore ?? null;
  return s.state.google.customers[s.customerId]?.optimizationScore ?? null;
}

export function ScoreRing({ value, size = 96 }: { value: number | null; size?: number }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={value == null ? "Optimization score not available" : `Optimization score ${(v * 100).toFixed(1)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--g-surface-3)" strokeWidth={7} />
      {value != null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--g-primary)" strokeWidth={7} strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fill="var(--g-text)" fontSize={size / 4.6}>
        {value == null ? "—" : `${(v * 100).toFixed(1)}%`}
      </text>
    </svg>
  );
}

/** Where "View" sends the learner for recommendations that need an editor (ui-create routes). */
export function viewHref(s: ReadyScope, r: GoogleRecommendation): string | null {
  const q = { campaignId: r.campaignId ?? undefined, adGroupId: r.adGroupId ?? undefined };
  switch (r.type) {
    case "RESPONSIVE_SEARCH_AD":
    case "RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH":
      return r.payload.kind === "RSA" && r.payload.adId ? s.href("/google/aw/ads/edit", { adId: r.payload.adId, ...q }) : s.href("/google/aw/ads/new", q);
    case "IMPROVE_PERFORMANCE_MAX_AD_STRENGTH":
      return s.href("/google/aw/assetgroups", q);
    case "IMPROVE_DEMAND_GEN_AD_STRENGTH":
      return s.href("/google/aw/ads", q);
    case "LEAD_FORM_ASSET":
    case "CALL_ASSET":
      return s.href("/google/aw/assets/new", q);
    case "PERFORMANCE_MAX_OPT_IN":
    case "SHOPPING_MIGRATE_REGULAR_SHOPPING_CAMPAIGN_OFFERS_TO_PERFORMANCE_MAX":
      return s.href("/google/aw/campaigns/new");
    case "IMPROVE_GOOGLE_TAG_COVERAGE":
      return s.href("/google/aw/googletag");
    case "ENHANCED_CONVERSIONS_OPT_IN":
    case "CONSENT_MODE_SETUP":
      return s.href("/google/aw/conversions/settings");
    case "FIX_CONVERSION_TRACKING":
      return s.href("/google/aw/conversions");
    case "REFRESH_CUSTOMER_MATCH_LIST":
    case "CUSTOM_AUDIENCE_OPT_IN":
      return s.href("/google/aw/audiencemanager");
    case "SHOPPING_ADD_GTIN":
    case "SHOPPING_FIX_DISAPPROVED_PRODUCTS":
      return "/google/merchant/products/needs-attention";
    case "SHOPPING_FIX_SUSPENDED_MERCHANT_CENTER_ACCOUNT":
      return "/google/merchant/overview";
    case "SHOPPING_ADD_PRODUCTS_TO_CAMPAIGN":
      return s.href("/google/aw/productgroups", q);
    default:
      return null;
  }
}

function describe(r: GoogleRecommendation, specDesc: string): string {
  const p = r.payload;
  let d = specDesc;
  if (p.kind === "TARGET") d = d.replace("{target}", p.field === "targetCpa" ? fmtMoney(p.recommended) : `${Math.round(p.recommended * 100)}%`);
  return d.replace("{target}", "the recommended target");
}

function detailLine(s: ReadyScope, r: GoogleRecommendation): string {
  const g = s.state.google;
  const p = r.payload;
  switch (p.kind) {
    case "BUDGET":
      return `${fmtMoney(p.currentAmount)}/day → ${fmtMoney(p.recommendedAmount)}/day`;
    case "MOVE_BUDGET":
      return `Move ${fmtMoney(p.amount)}/day from "${g.budgets[p.fromBudgetId]?.name ?? "budget"}" to "${g.budgets[p.toBudgetId]?.name ?? "budget"}"`;
    case "KEYWORDS":
      return p.keywords.slice(0, 6).map((k) => (k.matchType === "EXACT" ? `[${k.text}]` : k.matchType === "PHRASE" ? `"${k.text}"` : k.text)).join(", ") + (p.keywords.length > 6 ? ` +${p.keywords.length - 6} more` : "");
    case "NEGATIVE_KEYWORDS":
      return `Add negatives: ${p.keywords.slice(0, 6).map((k) => k.text).join(", ")}`;
    case "MATCH_TYPE":
      return `${p.criterionIds.length} keyword${p.criterionIds.length === 1 ? "" : "s"} → ${spec.MATCH_TYPES[p.to].label}`;
    case "REMOVE_CRITERIA":
      return `${p.criterionIds.length} keyword${p.criterionIds.length === 1 ? "" : "s"}`;
    case "BID_STRATEGY":
      return `${spec.BID_STRATEGIES[p.to].label}${p.targetCpa != null ? ` with target CPA ${fmtMoney(p.targetCpa)}` : p.targetRoas != null ? ` with target ROAS ${Math.round(p.targetRoas * 100)}%` : ""}`;
    case "TARGET":
      return p.field === "targetCpa" ? `Target CPA ${p.current != null ? `${fmtMoney(p.current)} → ` : ""}${fmtMoney(p.recommended)}` : `Target ROAS ${p.current != null ? `${Math.round(p.current * 100)}% → ` : ""}${Math.round(p.recommended * 100)}%`;
    case "RSA":
      return p.headlines.length ? `Suggested headlines: ${p.headlines.slice(0, 3).join(" | ")}` : "";
    case "ASSETS":
      return `${p.suggestions.length} suggested ${spec.ASSET_TYPES[p.assetType]?.label.toLowerCase() ?? "asset"}${p.suggestions.length === 1 ? "" : "s"}`;
    case "SETTING":
      return `${p.setting}: ${String(p.value)}`;
    case "PRODUCTS":
      return `${p.offerIds.length} product${p.offerIds.length === 1 ? "" : "s"}: ${p.issue}`;
    case "NONE":
      return "";
  }
}

function RecommendationsView({ s }: { s: ReadyScope }) {
  const g = s.state.google;
  const [tab, setTab] = useState<Tab>("ALL");
  const active = useMemo(() => scopedRecommendations(s), [s]);
  const score = optimizationScoreOf(s);
  const { run } = useGoogleCommand("google.recommendation.action");
  const byType = useMemo(() => {
    const m = new Map<GoogleRecommendationType, GoogleRecommendation[]>();
    for (const r of active) {
      const sp = spec.RECOMMENDATION_TYPES[r.type];
      if (tab !== "ALL" && sp?.category !== tab) continue;
      m.set(r.type, [...(m.get(r.type) ?? []), r]);
    }
    return [...m.entries()].sort((a, b) => sumUplift(b[1]) - sumUplift(a[1]));
  }, [active, tab]);
  const catCount = (id: string) => active.filter((r) => spec.RECOMMENDATION_TYPES[r.type]?.category === id).length;
  const apply = (ids: string[]) => run({ type: "google.recommendation.apply", payload: { ids } }, { success: `Applied ${ids.length} recommendation${ids.length === 1 ? "" : "s"}` });
  const dismiss = (ids: string[]) => run({ type: "google.recommendation.dismiss", payload: { ids } }, { success: `Dismissed ${ids.length} recommendation${ids.length === 1 ? "" : "s"}` });

  return (
    <>
      <PageHeader scope={s} title="Recommendations" showDate={false} />
      <div className="space-y-4 px-4 pb-8 sm:px-6">
        <section className="flex flex-wrap items-center gap-6 rounded-lg border border-(--g-border) bg-(--g-surface) p-5">
          <ScoreRing value={score} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-medium">Optimization score</h2>
            <p className="mt-1 max-w-2xl text-[13px] text-(--g-text-2)">
              {score == null
                ? "Optimization score appears once you have active Search, Display, Video, App, Performance Max, Demand Gen or Shopping campaigns. It's updated daily."
                : "Your optimization score is an estimate of how well your account is set to perform. Applying or dismissing recommendations raises it. A higher score doesn't guarantee better results: check each recommendation against your goals."}
            </p>
            <p className="mt-2 text-xs text-(--g-text-2)">
              {active.length} recommendation{active.length === 1 ? "" : "s"} · Uplifts can add up to more than 100% because applying one can make others unnecessary.
            </p>
          </div>
        </section>
        <CoachTip title="Recommendations" learnMore="https://support.google.com/google-ads/answer/9061546">
          Recommendations are generated from your account&apos;s data and Google&apos;s goals. Some (like raising budgets or broad match) increase spend. Dismissing one you don&apos;t want raises the score just like applying it.
        </CoachTip>
        <UnderlineTabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "ALL", label: `All recommendations${active.length ? ` (${active.length})` : ""}` },
            ...spec.RECOMMENDATION_CATEGORIES.map((c) => ({ id: c.id, label: `${c.label}${catCount(c.id) ? ` (${catCount(c.id)})` : ""}` })),
            { id: "AUTO_APPLY", label: "Auto-apply" },
            { id: "HISTORY", label: "History" },
          ]}
        />
        {tab === "AUTO_APPLY" ? (
          <AutoApply s={s} />
        ) : tab === "HISTORY" ? (
          <History s={s} />
        ) : byType.length === 0 ? (
          <Notice tone="success">
            <span className="font-medium">You&apos;re all caught up.</span> There are no recommendations for {s.campaignId ? "this campaign" : "your account"} right now. New ones appear as your campaigns run.
          </Notice>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {byType.map(([type, recs]) => (
              <RecommendationCard key={type} s={s} type={type} recs={recs} onApply={apply} onDismiss={dismiss} campaignName={(id) => (id ? (g.campaigns[id]?.name ?? "") : "Account")} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

const sumUplift = (rs: GoogleRecommendation[]) => rs.reduce((n, r) => n + r.scoreUplift, 0);

function RecommendationCard({
  s,
  type,
  recs,
  onApply,
  onDismiss,
  campaignName,
}: {
  s: ReadyScope;
  type: GoogleRecommendationType;
  recs: GoogleRecommendation[];
  onApply: (ids: string[]) => Promise<unknown>;
  onDismiss: (ids: string[]) => Promise<unknown>;
  campaignName: (id: string | null) => string;
}) {
  const sp = spec.RECOMMENDATION_TYPES[type];
  const [open, setOpen] = useState(false);
  const uplift = sumUplift(recs);
  const view = viewHref(s, recs[0]!);
  const needsView = sp.applyLabel === "View" && !!view;
  const impact = recs.reduce(
    (acc, r) => {
      if (!r.impact) return acc;
      acc.clicks += r.impact.potential.clicks - r.impact.base.clicks;
      acc.conversions += r.impact.potential.conversions - r.impact.base.conversions;
      acc.cost += r.impact.potential.cost - r.impact.base.cost;
      acc.any = true;
      return acc;
    },
    { clicks: 0, conversions: 0, cost: 0, any: false },
  );
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="size-4 text-(--g-primary)" aria-hidden="true" />
          {sp.title}
        </span>
      }
      action={<span className="shrink-0 rounded-full bg-(--g-primary-soft) px-2 py-0.5 text-xs font-medium tabular-nums text-(--g-nav-active-text)">+{uplift.toFixed(1)}%</span>}
    >
      <p className="text-[13px] text-(--g-text-2)">{describe(recs[0]!, sp.description)}</p>
      {impact.any && (
        <p className="mt-2 text-[13px]">
          <span className="font-medium">Estimated weekly impact:</span>{" "}
          {[impact.conversions > 0.05 && `+${impact.conversions.toFixed(1)} conversions`, impact.clicks >= 1 && `+${fmtInt(impact.clicks)} clicks`, Math.abs(impact.cost) >= 0.5 && `${impact.cost >= 0 ? "+" : "-"}${fmtMoney(Math.abs(impact.cost))} cost`].filter(Boolean).join(" · ") || "Similar performance"}
        </p>
      )}
      <button type="button" onClick={() => setOpen(!open)} className={cn("mt-2 inline-flex items-center gap-1 rounded text-[13px] text-(--g-primary) hover:underline", gFocus)}>
        {open ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
        {recs.length} recommendation{recs.length === 1 ? "" : "s"}
      </button>
      {open && (
        <ul className="mt-2 divide-y divide-(--g-border) rounded border border-(--g-border)">
          {recs.map((r) => {
            const v = viewHref(s, r);
            return (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {campaignName(r.campaignId)}
                    {r.adGroupId && <span className="font-normal text-(--g-text-2)"> › {s.state.google.adGroups[r.adGroupId]?.name ?? s.state.google.assetGroups[r.adGroupId]?.name}</span>}
                  </span>
                  <span className="block text-xs text-(--g-text-2)">{detailLine(s, r)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="text-xs tabular-nums text-(--g-text-2)">+{r.scoreUplift.toFixed(1)}%</span>
                  <GButton size="sm" variant="text" onClick={() => void onDismiss([r.id])}>
                    Dismiss
                  </GButton>
                  {sp.applyLabel === "View" && v ? (
                    <GLinkButton href={v} variant="text">
                      View
                    </GLinkButton>
                  ) : (
                    <GButton size="sm" variant="text" onClick={() => void onApply([r.id])}>
                      Apply
                    </GButton>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <GButton variant="text" onClick={() => void onDismiss(recs.map((r) => r.id))}>
          {recs.length > 1 ? "Dismiss all" : "Dismiss"}
        </GButton>
        {needsView ? (
          <GLinkButton href={view!} variant="outline">
            View
          </GLinkButton>
        ) : (
          <GButton variant="outline" onClick={() => void onApply(recs.map((r) => r.id))}>
            {recs.length > 1 ? "Apply all" : "Apply"}
          </GButton>
        )}
      </div>
    </Card>
  );
}

function AutoApply({ s }: { s: ReadyScope }) {
  const c = s.state.google.customers[s.customerId];
  const current = c?.autoApplyRecommendationTypes ?? [];
  const [draft, setDraft] = useState<string[]>(current);
  const { run, hang } = useGoogleCommand("google.recommendation.save");
  const eligible = Object.values(spec.RECOMMENDATION_TYPES).filter((r) => r.autoApplyEligible);
  const cats = spec.RECOMMENDATION_CATEGORIES.filter((cat) => eligible.some((e) => e.category === cat.id));
  const dirty = draft.length !== current.length || draft.some((x) => !current.includes(x as GoogleRecommendationType));
  return (
    <section className="rounded-lg border border-(--g-border) bg-(--g-surface) p-5">
      <h2 className="text-[15px] font-medium">Auto-apply recommendations</h2>
      <p className="mt-1 max-w-3xl text-[13px] text-(--g-text-2)">
        Choose recommendation types Google Ads applies for you as they appear. Auto-applied changes show in Change history as &quot;Recommendations auto-apply&quot;. Some types, like broad match or new keywords, can increase spend and change who sees your ads.
      </p>
      {!c && <Notice className="mt-3">Your account settings are still being set up. Create a campaign first.</Notice>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {cats.map((cat) => (
          <fieldset key={cat.id}>
            <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-(--g-text-2)">{cat.label}</legend>
            {eligible
              .filter((e) => e.category === cat.id)
              .map((e) => (
                <label key={e.type} className="flex items-start gap-2 rounded px-1 py-1 text-[13px] hover:bg-(--g-hover)">
                  <input type="checkbox" className="mt-0.5 accent-(--g-primary)" checked={draft.includes(e.type)} onChange={(ev) => setDraft(ev.target.checked ? [...draft, e.type] : draft.filter((x) => x !== e.type))} />
                  <span>
                    {e.title}
                    <span className="block text-xs text-(--g-text-2)">{e.description}</span>
                  </span>
                </label>
              ))}
          </fieldset>
        ))}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <GButton variant="text" disabled={!dirty} onClick={() => setDraft(current)}>
          Cancel
        </GButton>
        <GButton variant="primary" disabled={!dirty || !c || hang.pending} onClick={() => void run({ type: "google.recommendation.setAutoApply", payload: { customerId: s.customerId, types: draft } }, { success: "Auto-apply settings saved" })}>
          Save
        </GButton>
      </div>
    </section>
  );
}

function History({ s }: { s: ReadyScope }) {
  const done = scopedRecommendations(s, ["APPLIED", "DISMISSED", "EXPIRED"]).sort((a, b) => ((b.resolvedAt ?? b.createdAt) < (a.resolvedAt ?? a.createdAt) ? -1 : 1));
  if (!done.length) return <Notice>No recommendation history yet.</Notice>;
  return (
    <div className="overflow-x-auto rounded-lg border border-(--g-border) bg-(--g-surface)">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-(--g-border) text-left text-(--g-text-2)">
            <th className="px-3 py-2 font-medium">Date</th>
            <th className="px-3 py-2 font-medium">Recommendation</th>
            <th className="px-3 py-2 font-medium">Campaign</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {done.slice(0, 200).map((r) => (
            <tr key={r.id} className="border-b border-(--g-border)">
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtDateTime(r.resolvedAt ?? r.createdAt)}</td>
              <td className="px-3 py-2">
                {spec.RECOMMENDATION_TYPES[r.type]?.title}
                <span className="block text-xs text-(--g-text-2)">{detailLine(s, r)}</span>
              </td>
              <td className="px-3 py-2">
                {r.campaignId ? (
                  <Link className="text-(--g-primary) hover:underline" href={s.href("/google/aw/campaigns", { campaignId: r.campaignId })}>
                    {s.state.google.campaigns[r.campaignId]?.name}
                  </Link>
                ) : (
                  "Account"
                )}
              </td>
              <td className="px-3 py-2">{r.status === "APPLIED" ? (r.autoApplied ? "Auto-applied" : "Applied") : spec.RECOMMENDATION_STATUS[r.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

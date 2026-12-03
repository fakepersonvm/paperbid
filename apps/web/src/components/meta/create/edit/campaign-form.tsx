"use client";
// OWNER: meta ui-create. Campaign level of the edit view: name, special ad categories, campaign
// details (buying type, objective), Advantage+ campaign setup, catalog, Advantage+ campaign budget
// (budget, bid strategy, budget scheduling, campaign schedule), campaign spending limit, A/B test.
// Rules: spec/objectives.ts, spec/bidding.ts, spec/special-ad-categories.ts (verified 2026-11).

import { useMemo } from "react";
import { Check, Sparkles, X } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { errorFor } from "@/lib/meta/create/errors";
import {
  ADVANTAGE_CAMPAIGN_BUDGET,
  COUNTRIES,
  META_OBJECTIVES,
  META_SPECIAL_AD_CATEGORIES,
  OBJECTIVES,
  PERFORMANCE_GOALS,
  SPECIAL_AD_CATEGORIES,
  SPECIAL_AD_CATEGORY_MESSAGES,
  adSetsOf,
  computeAdvantageState,
  minDailyBudget,
  withDraft,
  type MetaBidStrategy,
  type MetaObjective,
  type MetaSpecialAdCategory,
} from "@/lib/meta/create/engine";
import { useEditorStore, useEntity } from "./store";
import { BidStrategyControls, BudgetControls, BudgetScheduling, ScheduleControls } from "./budget-controls";
import { InfoTip, MBadge, MBanner, MCheckbox, MField, MNumberInput, MSection, MSelect, MTextInput, MToggle } from "../ui/primitives";

export function CampaignForm({ id, accountId }: { id: string; accountId: string }) {
  const state = useSimState();
  const { entity: c, set, errors } = useEntity("campaign", id);
  const store = useEditorStore();
  const adSets = useMemo(() => (state && c ? adSetsOf(state, c.id).map((s) => ({ ...withDraft(s), ...(store.pending[s.id]?.changes ?? {}) })) : []), [state, c, store.pending]);
  if (!c) return null;
  const published = c.publishedAt !== null;
  const obj = OBJECTIVES[c.objective];
  const adv = computeAdvantageState(c, adSets);
  const goals = adSets.map((s) => s.performanceGoal);
  const allowedBids = (["LOWEST_COST_WITHOUT_CAP", "COST_CAP", "LOWEST_COST_WITH_MIN_ROAS", "LOWEST_COST_WITH_BID_CAP"] as MetaBidStrategy[]).filter((b) => (goals.length ? goals.every((g) => PERFORMANCE_GOALS[g].bidStrategies.includes(b)) : b !== "LOWEST_COST_WITH_MIN_ROAS"));
  const minDaily = Math.max(1, ...adSets.map((s) => minDailyBudget(s.performanceGoal, s.billingEvent)));
  const catalogs = Object.values(state?.meta.catalogs ?? {}).filter((k) => k.accountIds.includes(accountId) || state?.meta.accounts[accountId]?.businessId === k.businessId);
  const sacCountries = c.specialAdCategoryCountries;
  const toggleSac = (cat: MetaSpecialAdCategory, on: boolean) => {
    const next = on ? [...c.specialAdCategories, cat] : c.specialAdCategories.filter((x) => x !== cat);
    const countries = next.length && sacCountries.length === 0 ? ["US"] : next.length ? sacCountries : [];
    set({ specialAdCategories: next, specialAdCategoryCountries: countries });
  };

  return (
    <div className="space-y-4">
      <MSection id={`sec-campaign-setup`} title="Campaign name">
        <MField error={errorFor(errors, "name")}>
          <MTextInput aria-label="Campaign name" value={c.name} maxLength={400} error={!!errorFor(errors, "name")} onCommit={(name) => set({ name })} />
        </MField>
      </MSection>

      <MSection id="sec-campaign-special" title="Special Ad Categories" info="Declare if your ads are related to credit, employment or housing opportunities or related to social issues, elections or politics. Requirements differ by country.">
        <p className="mb-3 text-[13px] leading-5 text-(--m-ink-2)">Declare if your ads are related to financial products and services, employment, housing, or social issues, elections or politics. Requirements differ by country.</p>
        {published && <MBanner tone="info" className="mb-3">Special ad categories can&apos;t be changed after a campaign is published.</MBanner>}
        <div className="space-y-2.5">
          {META_SPECIAL_AD_CATEGORIES.map((cat) => (
            <MCheckbox key={cat} checked={c.specialAdCategories.includes(cat)} disabled={published} onChange={(v) => toggleSac(cat, v)} label={SPECIAL_AD_CATEGORIES[cat].label} description={SPECIAL_AD_CATEGORIES[cat].description} />
          ))}
        </div>
        {c.specialAdCategories.length > 0 && (
          <div className="mt-4 space-y-2">
            <MField label="Countries" error={errorFor(errors, "specialAdCategoryCountries")} hint={SPECIAL_AD_CATEGORY_MESSAGES.countryRequired}>
              <div className="flex flex-wrap gap-1.5">
                {sacCountries.map((cc) => (
                  <span key={cc} className="inline-flex items-center gap-1 rounded-full bg-(--m-rule-2) py-0.5 pr-1 pl-2.5 text-[12px]">
                    {COUNTRIES.find((x) => x.key === cc)?.name ?? cc}
                    {!published && (
                      <button type="button" aria-label="Remove country" onClick={() => set({ specialAdCategoryCountries: sacCountries.filter((x) => x !== cc) })} className="rounded-full p-0.5 hover:bg-(--m-card)">
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {!published && <MSelect aria-label="Add country" value="" placeholder="Add a country" onChange={(e) => e.target.value && set({ specialAdCategoryCountries: [...sacCountries, e.target.value] })} options={COUNTRIES.filter((x) => !sacCountries.includes(x.key)).map((x) => ({ value: x.key, label: x.name }))} />}
            </MField>
            {c.specialAdCategories.some((x) => x !== "ISSUES_ELECTIONS_POLITICS") && (
              <MBanner tone="info" title="Some audience options are limited">
                Age is set to 18-65+, gender can&apos;t be changed, locations need a radius of at least 15 miles, and lookalike audiences, saved audiences and ZIP codes aren&apos;t available. You also can&apos;t exclude locations or custom and lookalike audiences.
              </MBanner>
            )}
            {c.specialAdCategories.includes("ISSUES_ELECTIONS_POLITICS") && (
              <MBanner tone="warning" title="Authorization required">
                {SPECIAL_AD_CATEGORY_MESSAGES.authorizationRequired} {SPECIAL_AD_CATEGORY_MESSAGES.countryBlocked}
              </MBanner>
            )}
          </div>
        )}
      </MSection>

      <MSection id="sec-campaign-details" title="Campaign details">
        <div className="grid gap-4 sm:grid-cols-2">
          <MField label="Buying type">
            <p className="text-sm">{c.buyingType === "RESERVED" ? "Reservation" : "Auction"}</p>
          </MField>
          <MField label="Campaign objective" error={errorFor(errors, "objective")} hint={published ? "You can't change the objective of a published campaign." : undefined}>
            <MSelect aria-label="Campaign objective" value={c.objective} disabled={published} onChange={(e) => set({ objective: e.target.value as MetaObjective, advantagePlusSetup: OBJECTIVES[e.target.value as MetaObjective].advantagePlusEligible ? c.advantagePlusSetup : false })} options={META_OBJECTIVES.map((o) => ({ value: o, label: OBJECTIVES[o].label }))} />
          </MField>
        </div>
      </MSection>

      {obj.advantagePlusEligible && (
        <MSection
          id="sec-campaign-advantage"
          tone={c.advantagePlusSetup ? "advantage" : "default"}
          title={
            <span className="flex items-center gap-2">
              <Sparkles className="size-4 text-(--m-blue)" /> Advantage+ campaign setup
            </span>
          }
          right={<MToggle checked={c.advantagePlusSetup} label="Advantage+ campaign setup" onChange={(v) => set(v ? { advantagePlusSetup: true, advantageCampaignBudget: true, budget: c.budget ?? { type: "DAILY", amount: Math.max(20, adSets.reduce((n, s) => n + (s.budget?.amount ?? 0), 0)) } } : { advantagePlusSetup: false })} />}
        >
          <div className="flex flex-wrap items-center gap-2">
            {adv.state !== "DISABLED" ? <MBadge tone="green">Advantage+ on</MBadge> : <MBadge tone="gray">Advantage+ off</MBadge>}
            <span className="text-[13px] text-(--m-ink-2)">Use automation to improve performance. All three of these settings must stay on for the Advantage+ on status:</span>
          </div>
          <ul className="mt-2 space-y-1 text-[13px]">
            {(
              [
                ["Advantage+ campaign budget", adv.budget],
                ["Advantage+ audience", adv.audience],
                ["Advantage+ placements", adv.placement],
              ] as const
            ).map(([label, st]) => (
              <li key={label} className="flex items-center gap-2">
                {st === "ENABLED" ? <Check className="size-4 text-(--m-green)" /> : <X className="size-4 text-(--m-ink-3)" />}
                {label}
                <span className="text-[12px] text-(--m-ink-3)">{st === "ENABLED" ? "On" : "Off"}</span>
              </li>
            ))}
          </ul>
        </MSection>
      )}

      {c.objective === "OUTCOME_SALES" && (
        <MSection id="sec-campaign-catalog" title="Catalog" info="Use a catalog to automatically show people items they're likely to be interested in (Advantage+ catalog ads)." right={<MToggle checked={c.catalogId !== null} disabled={published} label="Catalog" onChange={(v) => set({ catalogId: v ? catalogs[0]?.id ?? "" : null })} />}>
          {c.catalogId !== null ? (
            catalogs.length === 0 ? (
              <MBanner tone="warning" title="No catalogs">
                Create a catalog in Commerce Manager first.
              </MBanner>
            ) : (
              <MField label="Catalog" error={errorFor(errors, "catalogId")}>
                <MSelect value={c.catalogId} disabled={published} onChange={(e) => set({ catalogId: e.target.value })} options={catalogs.map((k) => ({ value: k.id, label: k.name }))} />
              </MField>
            )
          ) : (
            <p className="text-[13px] text-(--m-ink-3)">Turn on to promote products from your catalog.</p>
          )}
        </MSection>
      )}

      <MSection id="sec-campaign-budget" title="Budget" info={`${ADVANTAGE_CAMPAIGN_BUDGET.label} (formerly ${ADVANTAGE_CAMPAIGN_BUDGET.formerName.toLowerCase()}) distributes your budget across ad sets to get more results.`}>
        <div className="mb-4 flex items-start justify-between gap-3 rounded-md bg-(--m-card-2) p-3">
          <div>
            <p className="text-[13px] font-semibold">{ADVANTAGE_CAMPAIGN_BUDGET.label}</p>
            <p className="text-[12px] leading-4 text-(--m-ink-3)">Distribute your budget across currently delivering ad sets to get more results depending on your performance goal choices and bid strategy.</p>
          </div>
          <MToggle checked={c.advantageCampaignBudget} disabled={c.advantagePlusSetup} label={ADVANTAGE_CAMPAIGN_BUDGET.label} onChange={(v) => set(v ? { advantageCampaignBudget: true, budget: c.budget ?? { type: adSets[0]?.budget?.type ?? "DAILY", amount: Math.max(1, adSets.reduce((n, s) => n + (s.budget?.amount ?? 0), 0)) || 20 }, bidStrategy: c.bidStrategy ?? "LOWEST_COST_WITHOUT_CAP" } : { advantageCampaignBudget: false })} />
        </div>
        {c.advantageCampaignBudget ? (
          <div className="space-y-4">
            <BudgetControls budget={c.budget} onChange={(budget) => set({ budget, ...(budget.type === "LIFETIME" && !c.schedule ? { schedule: { startTime: state?.now ?? new Date().toISOString(), endTime: null } } : {}) })} errors={errors} published={published && c.budget !== null && c.publishedAt !== null} minDaily={minDaily} level="campaign" spent={c.delivery.lifetimeSpend} />
            {c.budget?.type === "LIFETIME" && <ScheduleControls schedule={c.schedule ?? { startTime: state?.now ?? "", endTime: null }} onChange={(schedule) => set({ schedule })} errors={errors} lifetime now={state?.now ?? ""} />}
            <BudgetScheduling schedules={c.budgetSchedules} onChange={(budgetSchedules) => set({ budgetSchedules })} budget={c.budget} now={state?.now ?? ""} errors={errors} />
            <BidStrategyControls goal={goals[0] ?? "OFFSITE_CONVERSIONS"} strategy={c.bidStrategy} bidAmount={c.bidAmount} roasGoal={c.roasGoal} allowed={allowedBids.length ? allowedBids : ["LOWEST_COST_WITHOUT_CAP"]} onChange={(ch) => set(ch)} errors={errors} />
            {adSets.length > 1 && <p className="text-[12px] text-(--m-ink-3)">Budget is shared by {adSets.length} ad sets. Set ad set spend limits on each ad set if needed.</p>}
          </div>
        ) : (
          <p className="text-[13px] text-(--m-ink-2)">Your budget and bid strategy are set on each ad set.</p>
        )}
      </MSection>

      <MSection id="sec-campaign-limit" title="Campaign spending limit" info="Set an overall spending limit for your campaign. Your ads will stop running when you reach this limit. Minimum $100.">
        <MCheckbox checked={c.spendCap !== null} onChange={(v) => set({ spendCap: v ? Math.max(100, Math.ceil((c.delivery.lifetimeSpend + 100) / 10) * 10) : null })} label="Set a campaign spending limit" />
        {c.spendCap !== null && (
          <MField className="mt-2 max-w-xs" error={errorFor(errors, "spendCap")} hint="Spending limits don't affect how your budget is paced.">
            <MNumberInput value={c.spendCap} prefix="$" suffix="USD" min={0} onCommit={(v) => set({ spendCap: v })} error={!!errorFor(errors, "spendCap")} />
          </MField>
        )}
      </MSection>

      <MSection id="sec-campaign-abtest" title="A/B test" info="Test different versions of your ads to see which performs best. You can also create tests in Experiments.">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[13px] leading-5 text-(--m-ink-2)">Create a test to compare versions of your ads, audiences or placements. After you publish, you&apos;ll pick what to test and Meta splits your audience so the versions don&apos;t overlap.</p>
          <MToggle checked={c.abTestEnabled} disabled={published} label="A/B test" onChange={(v) => set({ abTestEnabled: v })} />
        </div>
        {c.abTestEnabled && <p className="mt-2 text-[12px] text-(--m-ink-3)">After publishing, finish setting up the test in Experiments. Tests run for 1 to 30 days.</p>}
      </MSection>
      <p className="flex items-center gap-1.5 px-1 text-[12px] text-(--m-ink-3)">
        Campaign ID: {c.id} <InfoTip text="Ids look like real Marketing API ids so tools connected through the Paperbid API, CLI or MCP server can reference them." />
      </p>
    </div>
  );
}

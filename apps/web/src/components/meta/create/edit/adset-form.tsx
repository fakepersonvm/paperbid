"use client";
// OWNER: meta ui-create. Ad set level of the edit view: name, Conversion (conversion location,
// performance goal, dataset + conversion event / app / Page / message destinations, cost per result
// goal), attribution setting, budget & schedule (or spend limits with Advantage+ campaign budget), ad
// scheduling, audience, placements, EU beneficiary/payer, product set.
// Sources: spec/objectives.ts, spec/attribution.ts, spec/bidding.ts (verified 2026-11).

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData } from "@/lib/meta/create/hooks";
import { errorFor } from "@/lib/meta/create/errors";
import {
  actParam,
  ATTRIBUTION_MODEL_INFO,
  BILLING_EVENT_LABELS,
  CONVERSION_LOCATION_LABELS,
  COUNTRIES,
  LEARNING_MESSAGES,
  LEARNING_PHASE,
  LOCATIONS_REQUIRING_APP,
  LOCATIONS_REQUIRING_PAGE,
  META_APP_EVENTS,
  META_STANDARD_EVENTS,
  OBJECTIVES,
  PERFORMANCE_GOALS,
  STANDARD_EVENTS,
  attributionSettingLabel,
  defaultGoalFor,
  goalsFor,
  minDailyBudget,
  significantEdits,
  withDraft,
  type MetaAttributionSetting,
  type MetaConversionLocation,
  type MetaPerformanceGoal,
} from "@/lib/meta/create/engine";
import { useEditorStore, useEntity } from "./store";
import { AudienceEditor } from "./audience-editor";
import { PlacementsEditor } from "./placements-editor";
import { accountExclusionsFor } from "@/lib/meta/create/placements";
import { BidStrategyControls, BudgetControls, BudgetScheduling, Dayparting, ScheduleControls, SpendLimits } from "./budget-controls";
import { InfoTip, MBanner, MCheckbox, MField, MNumberInput, MRadio, MSection, MSelect, MTextInput, MBadge } from "../ui/primitives";

const LOCATION_DESCRIPTIONS: Partial<Record<MetaConversionLocation, string>> = {
  WEBSITE: "Send traffic to your website.",
  APP: "Send traffic to your app.",
  WEBSITE_AND_APP: "Drive conversions on your website and app.",
  MESSAGING_APPS: "Send traffic to Messenger, Instagram and WhatsApp.",
  INSTANT_FORMS: "Generate leads by asking people to fill out a form.",
  INSTANT_FORMS_AND_MESSENGER: "Generate leads by using instant forms and Messenger.",
  WEBSITE_AND_INSTANT_FORMS: "Get leads on your website and with instant forms.",
  CALLS: "Get people to call your business.",
  WEBSITE_AND_IN_STORE: "Drive sales on your website and in your physical stores.",
  ON_YOUR_AD: "Get people to engage with your video, post or event on your ad.",
  FACEBOOK_PAGE: "Get people to like or follow your Facebook Page.",
  INSTAGRAM_OR_FACEBOOK: "Send traffic to your Instagram profile or Facebook Page.",
};

const EU = new Set(COUNTRIES.filter((c) => c.eu).map((c) => c.key));

function AttributionEditor({ value, onChange, conversionGoal }: { value: MetaAttributionSetting; onChange: (v: MetaAttributionSetting) => void; conversionGoal: boolean }) {
  const inc = value.model === "INCREMENTAL";
  return (
    <div className="space-y-3 rounded-md bg-(--m-card-2) p-3">
      <MField label="Attribution model" info="Standard attribution credits conversions within your attribution windows. Incremental attribution optimizes for conversions that wouldn't have happened without your ads.">
        <div className="space-y-2">
          {(["STANDARD", "INCREMENTAL"] as const).map((m) => (
            <MRadio key={m} name="attr-model" checked={value.model === m} disabled={m === "INCREMENTAL" && !conversionGoal} onChange={() => onChange({ ...value, model: m })} label={ATTRIBUTION_MODEL_INFO[m].label} description={ATTRIBUTION_MODEL_INFO[m].description} />
          ))}
        </div>
      </MField>
      <div className="grid gap-3 sm:grid-cols-3">
        <MField label="Click-through" info="Count conversions that happen within this many days after someone clicks a link in your ad.">
          <MSelect disabled={inc} value={String(value.clickThroughDays)} onChange={(e) => onChange({ ...value, clickThroughDays: Number(e.target.value) as 1 | 7 })} options={[{ value: "1", label: "1 day" }, { value: "7", label: "7 days" }]} />
        </MField>
        <MField label="Engage-through" info="Count conversions within 1 day after someone engages with your ad (likes, shares, saves, or watches 5+ seconds of a video) without clicking a link.">
          <MSelect disabled={inc} value={String(value.engageThroughDays)} onChange={(e) => onChange({ ...value, engageThroughDays: Number(e.target.value) as 0 | 1 })} options={[{ value: "1", label: "1 day" }, { value: "0", label: "None" }]} />
        </MField>
        <MField label="View-through" info="Count conversions within 1 day after someone views your ad without engaging.">
          <MSelect disabled={inc} value={String(value.viewThroughDays)} onChange={(e) => onChange({ ...value, viewThroughDays: Number(e.target.value) as 0 | 1 })} options={[{ value: "1", label: "1 day" }, { value: "0", label: "None" }]} />
        </MField>
      </div>
      {inc && <p className="text-[12px] text-(--m-ink-3)">Attribution windows can&apos;t be edited with incremental attribution.</p>}
      <p className="text-[12px] leading-4 text-(--m-ink-3)">Since March 2026, click-through counts only link clicks for website and in-store conversions. Other interactions count as engage-through. 28-day click is available only in Compare attribution settings.</p>
    </div>
  );
}

export function AdSetForm({ id, accountId }: { id: string; accountId: string }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const store = useEditorStore();
  const { entity: s, set, errors } = useEntity("adset", id);
  const campaignRaw = s ? state?.meta.campaigns[s.campaignId] : undefined;
  const c = useMemo(() => (campaignRaw ? { ...withDraft(campaignRaw), ...(store.pending[campaignRaw.id]?.changes ?? {}) } : null), [campaignRaw, store.pending]);
  const [moreAttr, setMoreAttr] = useState(false);
  if (!s || !c) return null;
  const published = s.publishedAt !== null;
  const obj = OBJECTIVES[c.objective];
  const goals = goalsFor(c.objective, s.conversionLocation);
  const goal = PERFORMANCE_GOALS[s.performanceGoal];
  const cbo = c.advantageCampaignBudget;
  const minDaily = minDailyBudget(s.performanceGoal, s.billingEvent);
  const datasets = data?.datasets ?? [];
  const pages = data?.pages ?? [];
  const apps = data?.apps ?? [];
  const isAppLoc = s.conversionLocation === "APP" || s.conversionLocation === "WEBSITE_AND_APP";
  const needsDataset = goal.requiresConversionEvent && !(s.conversionLocation === "APP");
  const dataset = s.conversionEvent?.datasetId ? state?.meta.datasets[s.conversionEvent.datasetId] : undefined;
  const customConversions = Object.values(state?.meta.customConversions ?? {}).filter((cc) => cc.accountId === accountId && cc.status !== "archived" && (!dataset || cc.datasetId === dataset.id));
  const conversionGoal = goal.requiresConversionEvent;
  const rawSet = state?.meta.adSets[id];
  const sig = published && rawSet ? significantEdits("adset", rawSet, { ...(rawSet.draft?.changes ?? {}), ...(store.pending[id]?.changes ?? {}) }) : [];
  const targetsEu = s.audience.locations.include.some((l) => EU.has(l.countryCode));
  const productSets = c.catalogId ? Object.values(state?.meta.productSets ?? {}).filter((p) => p.catalogId === c.catalogId) : [];
  const { accountWide: accountExclusions, byObjective: objectiveExclusions } = accountExclusionsFor(data?.settings, c.objective);

  // Ads Manager tracks the ad set's dataset in each ad's Tracking section by default.
  const syncTracking = (datasetId: string | null) => {
    if (!datasetId || !state) return;
    for (const a of Object.values(state.meta.ads)) {
      if (a.adSetId !== id || a.status === "DELETED") continue;
      const eff = { ...withDraft(a), ...(store.pending[a.id]?.changes ?? {}) } as typeof a;
      if (!eff.tracking.websiteEvents || !eff.tracking.datasetId) store.update("ad", a.id, { tracking: { ...eff.tracking, websiteEvents: true, datasetId: eff.tracking.datasetId ?? datasetId } });
    }
  };
  const setLocation = (loc: MetaConversionLocation) => {
    const g = defaultGoalFor(c.objective, loc) ?? s.performanceGoal;
    const ginfo = PERFORMANCE_GOALS[g];
    set({
      conversionLocation: loc,
      performanceGoal: g,
      billingEvent: ginfo.billingEvents.includes(s.billingEvent) ? s.billingEvent : "IMPRESSIONS",
      bidStrategy: s.bidStrategy && ginfo.bidStrategies.includes(s.bidStrategy) ? s.bidStrategy : cbo ? null : "LOWEST_COST_WITHOUT_CAP",
      pageId: LOCATIONS_REQUIRING_PAGE.includes(loc) ? s.pageId ?? data?.settings?.defaultPageId ?? pages[0]?.id ?? null : s.pageId,
      appId: LOCATIONS_REQUIRING_APP.includes(loc) ? s.appId ?? apps[0]?.id ?? null : s.appId,
      conversionEvent: ginfo.requiresConversionEvent ? s.conversionEvent ?? { datasetId: loc === "APP" ? null : data?.settings?.defaultDatasetId ?? datasets[0]?.id ?? null, appId: loc === "APP" ? apps[0]?.id ?? null : null, eventName: loc === "APP" ? "fb_mobile_purchase" : "Purchase", customConversionId: null } : null,
      messagingApps: loc === "MESSAGING_APPS" && s.messagingApps.length === 0 ? ["messenger", "instagram", "whatsapp"] : s.messagingApps,
    });
    if (ginfo.requiresConversionEvent && loc !== "APP") syncTracking(s.conversionEvent?.datasetId ?? data?.settings?.defaultDatasetId ?? datasets[0]?.id ?? null);
  };
  const setGoal = (g: MetaPerformanceGoal) => {
    const ginfo = PERFORMANCE_GOALS[g];
    set({
      performanceGoal: g,
      billingEvent: ginfo.billingEvents.includes(s.billingEvent) ? s.billingEvent : "IMPRESSIONS",
      bidStrategy: s.bidStrategy && ginfo.bidStrategies.includes(s.bidStrategy) ? s.bidStrategy : cbo ? null : "LOWEST_COST_WITHOUT_CAP",
      roasGoal: g === "VALUE" ? s.roasGoal : null,
      conversionEvent: ginfo.requiresConversionEvent ? s.conversionEvent ?? { datasetId: isAppLoc && s.conversionLocation === "APP" ? null : data?.settings?.defaultDatasetId ?? datasets[0]?.id ?? null, appId: s.conversionLocation === "APP" ? s.appId ?? apps[0]?.id ?? null : null, eventName: s.conversionLocation === "APP" ? "fb_mobile_purchase" : "Purchase", customConversionId: null } : null,
      frequencyCap: ginfo.frequencyCap ? s.frequencyCap ?? { impressions: 2, days: 7 } : null,
      audience: ginfo.requiresConversionEvent && !s.audience.advantageAudience ? { ...s.audience, advantageDetailedTargeting: true } : s.audience,
    });
    if (ginfo.requiresConversionEvent && s.conversionLocation !== "APP") syncTracking(s.conversionEvent?.datasetId ?? data?.settings?.defaultDatasetId ?? datasets[0]?.id ?? null);
  };

  return (
    <div className="space-y-4">
      {sig.length > 0 && (
        <MBanner tone="warning" title="Learning phase">
          {LEARNING_MESSAGES.willReenter} Changed: {sig.join(", ")}.
        </MBanner>
      )}
      {published && s.learning.phase === "learning" && sig.length === 0 && (
        <MBanner tone="info" title={`Learning · ${s.learning.eventsSinceStart} of ${LEARNING_PHASE.exitEvents} optimization events`}>
          {LEARNING_MESSAGES.learning}
        </MBanner>
      )}
      <MSection id="sec-adset-setup" title="Ad set name">
        <MField error={errorFor(errors, "name")}>
          <MTextInput aria-label="Ad set name" value={s.name} maxLength={400} error={!!errorFor(errors, "name")} onCommit={(name) => set({ name })} />
        </MField>
      </MSection>

      <MSection id="sec-adset-conversion" title={obj.conversionLocations.length ? "Conversion" : "Performance goal"}>
        <div className="space-y-4">
          {obj.conversionLocations.length > 0 && (
            <MField label="Conversion location" info="Choose where you want to drive results. You'll pick the specific result in Performance goal." error={errorFor(errors, "conversionLocation")}>
              <div className="space-y-2.5">
                {obj.conversionLocations.map((loc) => (
                  <MRadio key={loc} name={`loc-${id}`} checked={s.conversionLocation === loc} onChange={() => setLocation(loc)} label={CONVERSION_LOCATION_LABELS[loc]} description={s.conversionLocation === loc ? LOCATION_DESCRIPTIONS[loc] : undefined} />
                ))}
              </div>
            </MField>
          )}
          <MField label="Performance goal" info="How success is measured for your ad set. Delivery optimizes for this result." error={errorFor(errors, "performanceGoal")}>
            <MSelect aria-label="Performance goal" value={s.performanceGoal} error={!!errorFor(errors, "performanceGoal")} onChange={(e) => setGoal(e.target.value as MetaPerformanceGoal)} options={goals.map((g) => ({ value: g, label: PERFORMANCE_GOALS[g].label }))} />
          </MField>
          {goal.learningPhase === false && <p className="-mt-2 text-[12px] text-(--m-ink-3)">This performance goal doesn&apos;t have a learning phase.</p>}

          {needsDataset && (
            <div className="grid gap-3 sm:grid-cols-2">
              <MField label="Dataset" info="Your dataset (Meta Pixel and Conversions API) tracks the events that happen on your website." error={errorFor(errors, "conversionEvent.datasetId")}>
                {datasets.length === 0 ? (
                  <MBanner tone="warning" title="No dataset">
                    Set up a dataset in Events Manager to track conversions.{" "}
                    <a href={`/meta/events_manager?act=${actParam(s.accountId)}`} className="font-semibold text-(--m-blue) underline-offset-2 hover:underline">
                      Set up in Events Manager
                    </a>
                  </MBanner>
                ) : (
                  <MSelect value={s.conversionEvent?.datasetId ?? ""} placeholder="Select a dataset" error={!!errorFor(errors, "conversionEvent.datasetId")} onChange={(e) => { set({ conversionEvent: { datasetId: e.target.value, appId: null, eventName: s.conversionEvent?.eventName ?? "Purchase", customConversionId: null } }); syncTracking(e.target.value); }} options={datasets.map((d) => ({ value: d.id, label: `${d.name} (${d.id})` }))} />
                )}
              </MField>
              <MField label="Conversion event" error={errorFor(errors, "conversionEvent.eventName")}>
                <MSelect
                  value={s.conversionEvent?.eventName === "custom_conversion" ? `cc:${s.conversionEvent.customConversionId}` : s.conversionEvent?.eventName ?? ""}
                  placeholder="Select an event"
                  error={!!errorFor(errors, "conversionEvent.eventName")}
                  onChange={(e) => {
                    const v = e.target.value;
                    const base = { datasetId: s.conversionEvent?.datasetId ?? datasets[0]?.id ?? null, appId: null };
                    set({ conversionEvent: v.startsWith("cc:") ? { ...base, eventName: "custom_conversion", customConversionId: v.slice(3) } : { ...base, eventName: v as (typeof META_STANDARD_EVENTS)[number], customConversionId: null } });
                  }}
                  options={[
                    ...META_STANDARD_EVENTS.map((ev) => {
                      const tracked = dataset?.trackedEvents.some((t) => t.eventName === ev);
                      return { value: ev, label: `${STANDARD_EVENTS[ev].label}${dataset && !tracked ? " · No recent activity" : ""}` };
                    }),
                    ...customConversions.map((cc) => ({ value: `cc:${cc.id}`, label: `${cc.name} (custom conversion)` })),
                  ]}
                />
              </MField>
            </div>
          )}

          {isAppLoc && (
            <div className="grid gap-3 sm:grid-cols-2">
              <MField label="App" error={errorFor(errors, "appId")}>
                {apps.length === 0 ? (
                  <MBanner tone="warning" title="No apps">
                    Add an app in Business settings &gt; Apps.
                  </MBanner>
                ) : (
                  <MSelect value={s.appId ?? ""} placeholder="Select an app" onChange={(e) => set({ appId: e.target.value })} options={apps.map((a) => ({ value: a.id, label: `${a.name} (${a.stores.map((st) => (st.store === "google_play" ? "Google Play" : "App Store")).join(", ")})` }))} />
                )}
              </MField>
              {goal.requiresConversionEvent && s.conversionLocation === "APP" && (
                <MField label="App event" error={errorFor(errors, "conversionEvent.eventName")}>
                  <MSelect value={s.conversionEvent?.eventName ?? ""} placeholder="Select an app event" onChange={(e) => set({ conversionEvent: { datasetId: null, appId: s.appId, eventName: e.target.value as (typeof META_APP_EVENTS)[number], customConversionId: null } })} options={META_APP_EVENTS.map((ev) => ({ value: ev, label: ev }))} />
                </MField>
              )}
            </div>
          )}

          {LOCATIONS_REQUIRING_PAGE.includes(s.conversionLocation) && (
            <MField label="Facebook Page" error={errorFor(errors, "pageId")}>
              <MSelect value={s.pageId ?? ""} placeholder="Select a Page" error={!!errorFor(errors, "pageId")} onChange={(e) => set({ pageId: e.target.value })} options={pages.map((p) => ({ value: p.id, label: p.name }))} />
            </MField>
          )}

          {s.conversionLocation === "MESSAGING_APPS" && (
            <MField label="Message destinations" info="Choose the apps where people can start a conversation with your business. We'll send people to the one they're most likely to use.">
              <div className="space-y-2">
                {(["messenger", "instagram", "whatsapp"] as const).map((m) => (
                  <MCheckbox
                    key={m}
                    checked={s.messagingApps.includes(m)}
                    onChange={(v) => set({ messagingApps: v ? [...s.messagingApps, m] : s.messagingApps.filter((x) => x !== m) })}
                    label={m === "messenger" ? "Messenger" : m === "instagram" ? "Instagram" : "WhatsApp"}
                    description={m === "whatsapp" && !pages.find((p) => p.id === s.pageId)?.whatsappNumber ? "Connect a WhatsApp business number to your Page in Business settings." : undefined}
                  />
                ))}
              </div>
            </MField>
          )}

          {goal.frequencyCap && (
            <MField label="Frequency cap" info="Set the maximum number of times people may see your ad over a period of time.">
              <div className="flex items-center gap-2 text-[13px]">
                <MNumberInput className="w-20" value={s.frequencyCap?.impressions ?? 2} min={1} max={90} onCommit={(v) => set({ frequencyCap: { impressions: Math.round(v ?? 2), days: s.frequencyCap?.days ?? 7 } })} />
                impressions every
                <MNumberInput className="w-20" value={s.frequencyCap?.days ?? 7} min={1} max={90} onCommit={(v) => set({ frequencyCap: { impressions: s.frequencyCap?.impressions ?? 2, days: Math.round(v ?? 7) } })} />
                days
              </div>
            </MField>
          )}

          {!cbo && (
            <BidStrategyControls
              goal={s.performanceGoal}
              strategy={s.bidStrategy}
              bidAmount={s.bidAmount}
              roasGoal={s.roasGoal}
              allowed={goal.bidStrategies}
              onChange={(ch) => set(ch)}
              errors={errors}
            />
          )}
          {goal.billingEvents.length > 1 ? (
            <MField label="When you are charged">
              <MSelect value={s.billingEvent} onChange={(e) => set({ billingEvent: e.target.value as typeof s.billingEvent })} options={goal.billingEvents.map((b) => ({ value: b, label: BILLING_EVENT_LABELS[b] }))} />
            </MField>
          ) : (
            <p className="text-[12px] text-(--m-ink-3)">When you are charged: {BILLING_EVENT_LABELS[s.billingEvent]}</p>
          )}

          <div>
            <button type="button" className="flex items-center gap-1 text-[13px] font-semibold text-(--m-blue)" onClick={() => setMoreAttr((o) => !o)}>
              {moreAttr ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} Attribution setting: <span className="font-normal text-(--m-ink)">{attributionSettingLabel(s.attribution)}</span>
            </button>
            {moreAttr && (
              <div className="mt-2">
                <AttributionEditor value={s.attribution} onChange={(attribution) => set({ attribution })} conversionGoal={conversionGoal} />
                {errorFor(errors, "attribution") && <p className="mt-1 text-[13px] text-(--m-red)">{errorFor(errors, "attribution")}</p>}
              </div>
            )}
          </div>
        </div>
      </MSection>

      {c.catalogId && (
        <MSection id="sec-adset-catalog" title="Catalog products" info="Choose the products from your catalog to promote in this ad set.">
          <MField label="Product set" error={errorFor(errors, "productSetId")}>
            <MSelect value={s.productSetId ?? ""} placeholder="Select a product set" onChange={(e) => set({ productSetId: e.target.value })} options={productSets.map((p) => ({ value: p.id, label: p.name }))} />
          </MField>
          {productSets.length === 0 && <p className="mt-1 text-[12px] text-(--m-ink-3)">Create a product set in Commerce Manager.</p>}
        </MSection>
      )}

      <MSection id="sec-adset-budget" title={cbo ? "Schedule" : "Budget & schedule"}>
        <div className="space-y-4">
          {!cbo && <BudgetControls budget={s.budget} onChange={(budget) => set({ budget, ...(budget.type === "LIFETIME" && !s.schedule.endTime ? { schedule: { ...s.schedule, endTime: new Date(new Date(s.schedule.startTime).getTime() + 7 * 86_400_000).toISOString() } } : {}), ...(budget.type === "DAILY" ? { dayparting: [] } : { budgetSchedules: [] }) })} errors={errors} published={published} minDaily={minDaily} level="ad set" spent={s.delivery.lifetimeSpend} />}
          {cbo && (
            <p className="flex items-center gap-1.5 text-[13px] text-(--m-ink-2)">
              <Sparkles className="size-4 text-(--m-blue)" /> Your campaign uses Advantage+ campaign budget ({c.budget ? `${c.budget.type === "DAILY" ? "daily" : "lifetime"} $${c.budget.amount.toFixed(2)}` : "no budget set"}).
            </p>
          )}
          <ScheduleControls schedule={s.schedule} onChange={(schedule) => set({ schedule })} errors={errors} lifetime={(cbo ? c.budget?.type : s.budget?.type) === "LIFETIME"} now={state?.now ?? ""} />
          {!cbo && <BudgetScheduling schedules={s.budgetSchedules} onChange={(budgetSchedules) => set({ budgetSchedules })} budget={s.budget} now={state?.now ?? ""} errors={errors} />}
          {cbo && <SpendLimits value={s.spendLimits} onChange={(spendLimits) => set({ spendLimits })} budget={c.budget} error={errorFor(errors, "spendLimits")} />}
          <Dayparting value={s.dayparting} onChange={(dayparting) => set({ dayparting })} lifetime={(cbo ? c.budget?.type : s.budget?.type) === "LIFETIME"} error={errorFor(errors, "dayparting")} />
        </div>
      </MSection>

      <MSection id="sec-adset-audience" title="Audience" info="Define who you want to see your ads.">
        <AudienceEditor accountId={accountId} audience={s.audience} onChange={(audience) => set({ audience })} errors={errors} specialAdCategories={c.specialAdCategories} conversionGoal={conversionGoal} advantagePlusSetup={c.advantagePlusSetup} />
        {targetsEu && (
          <div className="mt-4 space-y-3 rounded-md border border-(--m-rule) p-3">
            <p className="flex items-center gap-1.5 text-[13px] font-bold">
              Beneficiary and payer <MBadge tone="blue">European Union</MBadge>
              <InfoTip text="The EU Digital Services Act requires you to name who benefits from and who pays for ads that reach people in the EU. This information appears in the Ad Library." />
            </p>
            <MField label="Beneficiary" error={errorFor(errors, "dsaBeneficiary")}>
              <MTextInput value={s.dsaBeneficiary ?? ""} placeholder={pages[0]?.name ?? "Business name"} onCommit={(v) => set({ dsaBeneficiary: v || null })} error={!!errorFor(errors, "dsaBeneficiary")} />
            </MField>
            <MField label="Payer" error={errorFor(errors, "dsaPayor")}>
              <MTextInput value={s.dsaPayor ?? ""} placeholder={pages[0]?.name ?? "Business name"} onCommit={(v) => set({ dsaPayor: v || null })} error={!!errorFor(errors, "dsaPayor")} />
            </MField>
          </div>
        )}
      </MSection>

      <MSection id="sec-adset-placements" title="Placements" info="Choose where your ads appear across Meta technologies.">
        <PlacementsEditor value={s.placements} onChange={(placements) => set({ placements })} objective={c.objective} locked={c.advantagePlusSetup} error={errorFor(errors, "placements")} accountExclusions={accountExclusions} objectiveExclusions={objectiveExclusions} accountId={accountId} />
      </MSection>
      <p className="px-1 text-[12px] text-(--m-ink-3)">Ad set ID: {s.id}</p>
    </div>
  );
}

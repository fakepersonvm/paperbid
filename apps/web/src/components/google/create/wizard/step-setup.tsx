"use client";
// New campaign: first page ("What's your objective for this campaign?", conversion goals, campaign type,
// type-specific choices, campaign name), then the Bidding and Budget steps.
// Sources: https://support.google.com/google-ads/answer/7450050 (objectives), /10995103 (goals), /2979071 (bidding),
// /16913225 (budgets), /10486938 (total budgets). Verified 2026-11. OWNER: google ui-create.

import Link from "next/link";
import { Filter, Image as ImageIcon, LayoutGrid, MousePointerClick, PlayCircle, Search, Settings2, ShoppingBag, ShoppingCart, Smartphone, Sparkles, Store, Video, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { GBanner, GCard, GCheckbox, GChoiceCard, GField, GInput, GRadio, GSelect, GTextField, InfoTip } from "../ui";
import {
  BID_STRATEGIES,
  CAMPAIGN_TYPES,
  CONVERSION_CATEGORIES,
  CONVERSION_ORIGINS,
  NEW_CUSTOMER_ACQUISITION,
  OBJECTIVES,
  SHARED_BUDGETS,
  TARGET_IMPRESSION_SHARE_LOCATIONS,
  TOTAL_BUDGET,
  allowedBidStrategies,
  type GoogleBidStrategyType,
  type GoogleCampaignType,
  type GoogleConversionCategory,
  type GoogleConversionOrigin,
  type GoogleObjective,
} from "../lib/engine";
import { applyType, campaignTypesFor, biddingFields, budgetOptions, monthlyMax, resolvedBidType, suggestedName, type BiddingFocus, type WizardDraft } from "../lib/wizard";
import { money, parseMoney } from "../lib/format";
import type { StepProps } from "./types";

const OBJ_ICON: Record<GoogleObjective, ReactNode> = {
  SALES: <ShoppingCart className="size-6" />,
  LEADS: <Filter className="size-6" />,
  WEBSITE_TRAFFIC: <MousePointerClick className="size-6" />,
  APP_PROMOTION: <Smartphone className="size-6" />,
  YOUTUBE_REACH_VIEWS_ENGAGEMENTS: <PlayCircle className="size-6" />,
  LOCAL_STORE_VISITS: <Store className="size-6" />,
  NONE: <Settings2 className="size-6" />,
};
const TYPE_ICON: Record<GoogleCampaignType, ReactNode> = {
  PERFORMANCE_MAX: <Sparkles className="size-6" />,
  SEARCH: <Search className="size-6" />,
  DEMAND_GEN: <LayoutGrid className="size-6" />,
  VIDEO: <Video className="size-6" />,
  SHOPPING: <ShoppingBag className="size-6" />,
  DISPLAY: <ImageIcon className="size-6" />,
  APP: <Smartphone className="size-6" />,
  LOCAL_SERVICES: <Wrench className="size-6" />,
};

export interface GoalRow {
  category: GoogleConversionCategory;
  origin: GoogleConversionOrigin;
  actions: number;
  accountDefault: boolean;
}

/** Goals available in the account: account-default goals + any goal that has enabled conversion actions. */
export function accountGoalRows(ctx: StepProps["ctx"]): GoalRow[] {
  const rows = new Map<string, GoalRow>();
  for (const g of ctx.customer?.conversionGoals ?? []) rows.set(`${g.category}:${g.origin}`, { category: g.category, origin: g.origin, actions: 0, accountDefault: g.biddable });
  for (const a of Object.values(ctx.g.conversionActions)) {
    if (a.customerId !== ctx.accountId || a.status !== "ENABLED") continue;
    const k = `${a.category}:${a.origin}`;
    const r = rows.get(k) ?? { category: a.category, origin: a.origin, actions: 0, accountDefault: false };
    r.actions++;
    rows.set(k, r);
  }
  return [...rows.values()];
}

export function SetupStep({ d, set, ctx, issues, existingNames }: StepProps & { existingNames: string[] }) {
  const objective = OBJECTIVES.find((o) => o.id === d.objective);
  const types = objective ? campaignTypesFor(objective.id) : [];
  const err = (f: string) => issues.find((i) => i.field === f && i.severity === "error")?.message ?? null;
  const goals = accountGoalRows(ctx);
  const merchants = (ctx.customer?.links.merchantCenterIds ?? []).map((id) => ctx.g.merchant.accounts[id]).filter(Boolean);
  const spec = d.type ? CAMPAIGN_TYPES[d.type] : null;
  return (
    <div className="space-y-5">
      <GCard title="Choose your objective" description="Select an objective to tailor your experience to the goals and settings that will work best for your campaign">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {OBJECTIVES.map((o) => (
            <GChoiceCard
              key={o.id}
              selected={d.objective === o.id}
              icon={OBJ_ICON[o.id]}
              title={o.label}
              description={o.description}
              onSelect={() => {
                const keep = d.type && o.campaignTypes.includes(d.type);
                set({ objective: o.id, ...(keep ? {} : { type: null }) });
              }}
            />
          ))}
        </div>
      </GCard>

      {objective && objective.id !== "NONE" && objective.id !== "YOUTUBE_REACH_VIEWS_ENGAGEMENTS" && d.type !== "LOCAL_SERVICES" && (
        <GCard title={`Use these conversion goals to improve ${objective.label}`} description="Conversion goals labeled as account default will use data from all of your campaigns to improve your bid strategy and campaign performance">
          {goals.length === 0 ? (
            <GBanner tone="warning" title="You don't have any conversion goals yet">
              Smart Bidding needs conversion tracking. You can continue, but bid strategies that optimize for conversions will be Misconfigured until you set up a conversion action.{" "}
              <Link className="font-medium text-(--g-primary) underline" href={`/google/aw/conversions/new${ctx.accountId ? `?ocid=${ctx.accountId.replace(/-/g, "")}` : ""}`}>
                Create a conversion action
              </Link>
            </GBanner>
          ) : (
            <div className="divide-y divide-(--g-surface-3) rounded border border-(--g-border)">
              <div className="grid grid-cols-[2rem_1fr_10rem_8rem] gap-2 bg-(--g-surface-2) px-3 py-2 text-xs font-medium text-(--g-text-2)">
                <span />
                <span>Conversion goals</span>
                <span>Conversion source</span>
                <span className="text-right">Conversion actions</span>
              </div>
              {goals.map((g) => {
                const checked = d.goals.useAccountDefault ? g.accountDefault : d.goals.selected.some((s) => s.category === g.category && s.origin === g.origin);
                const suggested = objective.suggestedGoalCategories.includes(g.category);
                return (
                  <label key={`${g.category}:${g.origin}`} className="grid cursor-pointer grid-cols-[2rem_1fr_10rem_8rem] items-center gap-2 px-3 py-2.5 text-sm hover:bg-(--g-hover)">
                    <input
                      type="checkbox"
                      className="accent-(--g-primary)"
                      checked={checked}
                      onChange={(e) => {
                        const base = d.goals.useAccountDefault ? goals.filter((x) => x.accountDefault).map((x) => ({ category: x.category, origin: x.origin })) : d.goals.selected;
                        const next = e.target.checked ? [...base, { category: g.category, origin: g.origin }] : base.filter((s) => !(s.category === g.category && s.origin === g.origin));
                        set({ goals: { useAccountDefault: false, selected: next } });
                      }}
                    />
                    <span>
                      {CONVERSION_CATEGORIES[g.category].goal}
                      {g.accountDefault && <span className="ml-2 rounded bg-(--g-surface-2) px-1.5 py-0.5 text-[11px] text-(--g-text-2)">Account default</span>}
                      {suggested && <span className="ml-2 text-[11px] text-(--g-green)">Recommended for {objective.label}</span>}
                    </span>
                    <span className="text-(--g-text-2)">{CONVERSION_ORIGINS[g.origin]}</span>
                    <span className="text-right text-(--g-text-2)">{g.actions}</span>
                  </label>
                );
              })}
            </div>
          )}
          {!d.goals.useAccountDefault && (
            <button type="button" className="mt-2 text-sm font-medium text-(--g-primary)" onClick={() => set({ goals: { useAccountDefault: true, selected: [] } })}>
              Use account-default goals
            </button>
          )}
        </GCard>
      )}

      {objective && (
        <GCard title="Select a campaign type">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {types.map((t) => (
              <GChoiceCard
                key={t}
                selected={d.type === t}
                icon={TYPE_ICON[t]}
                title={CAMPAIGN_TYPES[t].label}
                description={CAMPAIGN_TYPES[t].description}
                disabled={!CAMPAIGN_TYPES[t].creatable}
                onSelect={() => {
                  const next = applyType(d, t);
                  set({ ...next, name: d.name && !/^[A-Za-z ]+-[A-Za-z ]*-?\d+$/.test(d.name) ? d.name : suggestedName(next, existingNames) });
                }}
              />
            ))}
          </div>
          {err("type") && <p className="mt-2 text-sm text-(--g-red)">{err("type")}</p>}
          {spec?.notice && (
            <div className="mt-4">
              <GBanner tone="info">{spec.notice}</GBanner>
            </div>
          )}
        </GCard>
      )}

      {d.type === "LOCAL_SERVICES" && (
        <GCard title="Conversion goal">
          <p className="text-sm text-(--g-text-2)">Local Services campaigns optimize for leads. A &quot;Local Services leads&quot; conversion action is created for you and counts every charged lead as a conversion; no conversion tracking setup is needed.</p>
        </GCard>
      )}

      {d.type === "SEARCH" && (
        <GCard title="Select the ways you'd like to reach your goal">
          <div className="space-y-3">
            <GCheckbox checked={d.reachWays.websiteVisits} onChange={(v) => set({ reachWays: { ...d.reachWays, websiteVisits: v } })} label="Website visits" />
            {d.reachWays.websiteVisits && <GTextField className="pl-7" label="Your business's website" value={d.reachWays.websiteUrl} onChange={(v) => set({ reachWays: { ...d.reachWays, websiteUrl: v } })} error={err("reachWays.websiteUrl")} />}
            <GCheckbox checked={d.reachWays.phoneCalls} onChange={(v) => set({ reachWays: { ...d.reachWays, phoneCalls: v, phone: d.reachWays.phone || ctx.brand?.identity?.phone || "" } })} label="Phone calls" />
            {d.reachWays.phoneCalls && <GTextField className="pl-7" label="Phone number" value={d.reachWays.phone} onChange={(v) => set({ reachWays: { ...d.reachWays, phone: v } })} error={err("reachWays.phone")} double={false} />}
            <GCheckbox checked={d.reachWays.leadForm} onChange={(v) => set({ reachWays: { ...d.reachWays, leadForm: v } })} label="Lead form submissions" description="A lead form asset is added to this campaign. You can edit it later in Assets." />
          </div>
        </GCard>
      )}

      {(d.type === "PERFORMANCE_MAX" || d.type === "SHOPPING" || d.type === "DEMAND_GEN") && (
        <GCard title={d.type === "SHOPPING" ? "Select the products to advertise in this campaign" : "Add products to this campaign"} description={d.type === "SHOPPING" ? "Shopping campaigns need a linked Merchant Center account" : "Optional. Use your Merchant Center product feed to show product ads"}>
          {merchants.length === 0 ? (
            <GBanner tone={d.type === "SHOPPING" ? "error" : "info"} title="No linked Merchant Center account">
              Create and link a Merchant Center (simulated) account to advertise products.{" "}
              <Link className="font-medium text-(--g-primary) underline" href={`/google/merchant${ctx.accountId ? `?ocid=${ctx.accountId.replace(/-/g, "")}` : ""}`}>
                Open Merchant Center
              </Link>
            </GBanner>
          ) : (
            <div className="space-y-3">
              {d.type !== "SHOPPING" && <GCheckbox checked={!!d.merchant.merchantId} onChange={(v) => set({ merchant: { ...d.merchant, merchantId: v ? merchants[0]!.id : null } })} label="Use a Merchant Center account" />}
              {(d.type === "SHOPPING" || d.merchant.merchantId) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <GField label="Merchant Center account" error={err("merchantId")}>
                    <GSelect value={d.merchant.merchantId ?? ""} onChange={(e) => set({ merchant: { ...d.merchant, merchantId: e.target.value || null } })} options={[{ value: "", label: "Select an account" }, ...merchants.map((m) => ({ value: m.id, label: `${m.name} (${m.id})` }))]} />
                  </GField>
                  <GField label="Feed label" hint="Products from this feed label (country of sale)">
                    <GSelect value={d.merchant.feedLabel ?? ""} onChange={(e) => set({ merchant: { ...d.merchant, feedLabel: e.target.value || null } })} options={[{ value: "", label: "All products" }, { value: "US", label: "US" }]} />
                  </GField>
                </div>
              )}
              {d.type !== "DEMAND_GEN" && d.merchant.merchantId && <GCheckbox checked={d.merchant.enableLocal} onChange={(v) => set({ merchant: { ...d.merchant, enableLocal: v } })} label="Enable ads for products sold in local stores" />}
            </div>
          )}
          {d.type === "SHOPPING" && err("merchantId") && merchants.length > 0 && <p className="mt-2 text-sm text-(--g-red)">{err("merchantId")}</p>}
        </GCard>
      )}

      {(d.type === "VIDEO" || d.type === "APP") && spec && (
        <GCard title={d.type === "VIDEO" ? "Select a campaign subtype" : "Select a campaign subtype"}>
          <div className="space-y-1">
            {spec.subtypes
              .filter((s) => !(d.type === "APP" && s.id === "APP_PRE_REGISTRATION" && d.app.appStore === "APPLE_APP_STORE"))
              .map((s) => (
                <GRadio key={s.id} name="subtype" value={s.id} checked={d.subtype === s.id} onChange={() => set(applyType(d, d.type!, s.id))} label={s.label} description={s.description} />
              ))}
          </div>
        </GCard>
      )}

      {d.type === "APP" && (
        <GCard title="Select your mobile app's platform and app">
          <div className="space-y-3">
            <div className="flex gap-6">
              <GRadio name="plat" value="GOOGLE_PLAY" checked={d.app.appStore === "GOOGLE_PLAY"} onChange={() => set({ app: { ...d.app, appStore: "GOOGLE_PLAY", appId: "" } })} label="Android" />
              <GRadio name="plat" value="APPLE_APP_STORE" checked={d.app.appStore === "APPLE_APP_STORE"} onChange={() => set({ app: { ...d.app, appStore: "APPLE_APP_STORE", appId: "" }, ...(d.subtype === "APP_PRE_REGISTRATION" ? { subtype: "APP_INSTALLS" as const } : {}) })} label="iOS" />
            </div>
            <AppLookup d={d} set={set} brandName={ctx.brand?.name ?? "My app"} error={err("appId")} />
          </div>
        </GCard>
      )}

      {d.type && (
        <GCard title="Campaign name">
          <GTextField value={d.name} onChange={(v) => set({ name: v })} max={256} double={false} error={err("name")} />
        </GCard>
      )}
    </div>
  );
}

function AppLookup({ d, set, brandName, error }: { d: WizardDraft; set: StepProps["set"]; brandName: string; error: string | null }) {
  const slug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const results = d.app.appStore === "GOOGLE_PLAY" ? [{ id: `com.${slug}.app`, name: `${brandName}` }, { id: `com.${slug}.lite`, name: `${brandName} Lite` }] : [{ id: `id${(slug.length * 7919 + 100000000).toString().slice(0, 9)}`, name: brandName }];
  return (
    <div className="space-y-2">
      <GField label="Look up your app" hint="Enter the app name, package name or publisher" error={error}>
        <GInput value={d.app.appName} onChange={(e) => set({ app: { ...d.app, appName: e.target.value } })} placeholder="Enter the app name, package name or publisher" />
      </GField>
      {d.app.appName.trim().length > 0 && !d.app.appId && (
        <ul className="divide-y divide-(--g-surface-3) rounded border border-(--g-border)">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-(--g-hover)" onClick={() => set({ app: { ...d.app, appId: r.id, appName: r.name } })}>
                <span className="flex size-8 items-center justify-center rounded-lg bg-(--g-primary-soft) font-bold text-(--g-primary)">{r.name.charAt(0)}</span>
                <span>
                  {r.name}
                  <span className="block text-xs text-(--g-text-2)">{r.id}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {d.app.appId && (
        <p className="text-sm">
          Selected: <strong>{d.app.appName}</strong> ({d.app.appId}){" "}
          <button type="button" className="text-(--g-primary)" onClick={() => set({ app: { ...d.app, appId: "" } })}>
            Change
          </button>
        </p>
      )}
    </div>
  );
}

const FOCUS_LABEL: Record<string, string> = {
  CONVERSIONS: "Conversions",
  CONVERSION_VALUE: "Conversion value",
  CLICKS: "Clicks",
  IMPRESSION_SHARE: "Impression share",
  VIEWS: "Views",
  REACH: "Reach",
  INSTALLS: "Install volume",
  IN_APP_ACTIONS: "In-app actions",
};

export function BiddingStep({ d, set, ctx, issues, withBudget }: StepProps & { withBudget?: boolean }) {
  if (!d.type) return null;
  const spec = CAMPAIGN_TYPES[d.type];
  const bt = resolvedBidType(d);
  const bf = biddingFields(bt);
  const allowed = allowedBidStrategies(d.type, d.subtype);
  const err = (f: string) => issues.find((i) => i.field === f && i.severity === "error")?.message ?? null;
  const warn = issues.filter((i) => i.field === "bidding.type" && i.severity === "warning");
  const usesFocus = d.type === "SEARCH" || d.type === "PERFORMANCE_MAX" || d.type === "DEMAND_GEN";
  const direct = d.type === "SEARCH" && d.bidType === "MANUAL_CPC";
  const portfolios = Object.values(ctx.g.biddingStrategies).filter((p) => p.customerId === ctx.accountId && p.status !== "REMOVED" && allowed.includes(p.settings.type));
  return (
    <div className="space-y-5">
      <GCard title="Bidding">
        <div className="max-w-xl space-y-4">
          {d.type === "APP" ? (
            <GField label="What do you want to focus on?">
              <GSelect value={d.subtype === "APP_PRE_REGISTRATION" ? "PRE" : d.focus === "IN_APP_ACTIONS" ? "IN_APP_ACTIONS" : "INSTALLS"} disabled={d.subtype === "APP_PRE_REGISTRATION"} onChange={(e) => set({ focus: e.target.value as BiddingFocus })} options={d.subtype === "APP_PRE_REGISTRATION" ? [{ value: "PRE", label: "Pre-registrations" }] : [{ value: "INSTALLS", label: "Install volume" }, { value: "IN_APP_ACTIONS", label: "In-app actions" }]} />
            </GField>
          ) : usesFocus && !direct ? (
            <GField label="What do you want to focus on?">
              <GSelect value={d.focus ?? ""} onChange={(e) => set({ focus: e.target.value as BiddingFocus, setTarget: false, bidType: null })} options={spec.biddingFocusOptions.map((f) => ({ value: f, label: FOCUS_LABEL[f] ?? f }))} />
            </GField>
          ) : (
            <GField label="Select your bid strategy" error={err("bidding.type")}>
              <GSelect value={bt ?? ""} onChange={(e) => set({ bidType: e.target.value as GoogleBidStrategyType })} options={allowed.map((s) => ({ value: s, label: BID_STRATEGIES[s].label }))} />
            </GField>
          )}
          {bt && <p className="text-sm text-(--g-text-2)">{BID_STRATEGIES[bt].description}</p>}

          {bf.targetCpa === "optional" && (
            <>
              <GCheckbox checked={d.setTarget} onChange={(v) => set({ setTarget: v })} label="Set a target cost per action (optional)" />
              {d.setTarget && <MoneyField label="Target CPA" value={d.targetCpa} onChange={(v) => set({ targetCpa: v })} error={err("bidding.targetCpa")} />}
            </>
          )}
          {bf.targetCpa === "required" && <MoneyField label={d.type === "APP" ? (d.focus === "IN_APP_ACTIONS" ? "Target cost per action" : "Target cost per install") : "Target CPA"} value={d.targetCpa} onChange={(v) => set({ targetCpa: v })} error={err("bidding.targetCpa")} />}
          {bf.targetRoas !== "none" && (
            <>
              {bf.targetRoas === "optional" && <GCheckbox checked={d.setTarget} onChange={(v) => set({ setTarget: v })} label="Set a target return on ad spend (optional)" />}
              {(bf.targetRoas === "required" || d.setTarget) && (
                <GField label="Target ROAS" error={err("bidding.targetRoas")} hint="Conversion value divided by cost, e.g. 400% = $4 of value per $1 spent">
                  <GInput className="w-40" suffix="%" inputMode="decimal" value={d.targetRoasPct} onChange={(e) => set({ targetRoasPct: e.target.value })} error={err("bidding.targetRoas")} />
                </GField>
              )}
            </>
          )}
          {d.type === "DEMAND_GEN" && d.focus === "CLICKS" && (
            <>
              <GCheckbox checked={d.setTarget} onChange={(v) => set({ setTarget: v })} label="Set a target cost per click (optional)" />
              {d.setTarget && <MoneyField label="Target CPC" value={d.targetCpc} onChange={(v) => set({ targetCpc: v })} error={err("bidding.targetCpc")} />}
            </>
          )}
          {bf.maxCpc && <MoneyField label="Maximum CPC bid limit (optional)" value={d.maxCpcLimit} onChange={(v) => set({ maxCpcLimit: v })} error={err("bidding.maxCpcBidLimit")} />}
          {bf.tis && (
            <div className="space-y-3">
              <GField label="Where do you want your ads to appear">
                <GSelect value={d.tis.location} onChange={(e) => set({ tis: { ...d.tis, location: e.target.value as typeof d.tis.location } })} options={TARGET_IMPRESSION_SHARE_LOCATIONS.map((l) => ({ value: l.id, label: l.label }))} />
              </GField>
              <GField label="Percent (%) impression share to target" error={err("bidding.targetImpressionShare.fraction")}>
                <GInput className="w-32" suffix="%" value={d.tis.percent} onChange={(e) => set({ tis: { ...d.tis, percent: e.target.value } })} />
              </GField>
              <MoneyField label="Maximum CPC bid limit" value={d.tis.maxCpc} onChange={(v) => set({ tis: { ...d.tis, maxCpc: v } })} error={err("bidding.targetImpressionShare.maxCpcBidLimit")} />
            </div>
          )}
          {bf.targetCpm && <MoneyField label="Target CPM" hint="Average amount you want to pay per 1,000 ad impressions" value={d.targetCpm} onChange={(v) => set({ targetCpm: v })} error={err("bidding.targetCpm")} />}
          {bf.targetCpv && <MoneyField label="Target CPV" hint="Average amount you want to pay per view" value={d.targetCpv} onChange={(v) => set({ targetCpv: v })} error={err("bidding.targetCpv")} />}
          {bf.adGroupCpc && <p className="text-xs text-(--g-text-2)">You&apos;ll set your default max. CPC bid when you create your ad group. Enhanced CPC is no longer available.</p>}

          {d.type === "SEARCH" && (
            <button type="button" className="text-sm font-medium text-(--g-primary)" onClick={() => set(direct ? { bidType: null } : { bidType: "MANUAL_CPC", setTarget: false })}>
              {direct ? "Use a recommended bid strategy" : "Or, select a bid strategy directly (not recommended)"}
            </button>
          )}
          {spec.supportsPortfolioStrategies && portfolios.length > 0 && (
            <GField label="Portfolio bid strategy" hint="Use a shared strategy from Tools > Bid strategies" optional>
              <GSelect value={d.portfolioId ?? ""} onChange={(e) => set({ portfolioId: e.target.value || null })} options={[{ value: "", label: "Standard (this campaign only)" }, ...portfolios.map((p) => ({ value: p.id, label: `${p.name} (${BID_STRATEGIES[p.settings.type].label})` }))]} />
            </GField>
          )}
          {warn.map((w) => (
            <GBanner key={w.message} tone="warning">
              {w.message}
            </GBanner>
          ))}
        </div>
      </GCard>
      {(d.type === "PERFORMANCE_MAX" || d.type === "SEARCH" || d.type === "SHOPPING") && (
        <GCard title="Customer acquisition" description="Optimize your campaign to acquire new customers">
          <GCheckbox checked={d.customerAcquisition.enabled} onChange={(v) => set({ customerAcquisition: { ...d.customerAcquisition, enabled: v } })} label="Adjust your bidding to help acquire new customers" />
          {d.customerAcquisition.enabled && (
            <div className="space-y-2 pl-7 pt-2">
              {NEW_CUSTOMER_ACQUISITION.modes
                .filter((m) => m.id !== "BID_EQUALLY")
                .map((m) => (
                  <GRadio key={m.id} name="nca" value={m.id} checked={d.customerAcquisition.mode === m.id} onChange={() => set({ customerAcquisition: { ...d.customerAcquisition, mode: m.id as typeof d.customerAcquisition.mode } })} label={m.label} />
                ))}
              {d.customerAcquisition.mode === "BID_HIGHER_FOR_NEW_CUSTOMERS" && <MoneyField label="New customer value" hint="Added to the conversion value of each new customer" value={d.customerAcquisition.newCustomerValue} onChange={(v) => set({ customerAcquisition: { ...d.customerAcquisition, newCustomerValue: v } })} />}
            </div>
          )}
        </GCard>
      )}
      {withBudget && <BudgetStep d={d} set={set} ctx={ctx} issues={issues} />}
    </div>
  );
}

export function MoneyField({ label, value, onChange, error, hint }: { label: string; value: string; onChange(v: string): void; error?: string | null; hint?: string }) {
  return (
    <GField label={label} error={error} hint={hint}>
      <GInput className="w-44" prefix="$" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} error={error} />
    </GField>
  );
}

export function BudgetStep({ d, set, ctx, issues, withDates }: StepProps & { withDates?: boolean }) {
  if (!d.type) return null;
  const err = (f: string) => issues.find((i) => i.field === f && i.severity === "error")?.message ?? null;
  const warns = issues.filter((i) => (i.field === "budget.amount" || i.field === "bidding.type") && i.severity === "warning" && i.step.startsWith("budget"));
  const opts = budgetOptions(d, ctx.brand);
  const canTotal = TOTAL_BUDGET.campaignTypes.includes(d.type);
  const shared = SHARED_BUDGETS.campaignTypes.includes(d.type) ? Object.values(ctx.g.budgets).filter((b) => b.customerId === ctx.accountId && b.explicitlyShared && b.status !== "REMOVED") : [];
  const daily = parseMoney(d.dailyBudget);
  const custom = d.dailyBudget !== "" && !opts.some((o) => o.amount === daily);
  return (
    <div className="space-y-5">
      <GCard title="Budget" description="Set your average daily budget for this campaign">
        <div className="max-w-2xl space-y-4">
          <div className="space-y-0.5">
            <GRadio name="btype" value="DAILY" checked={d.budgetMode === "DAILY"} onChange={() => set({ budgetMode: "DAILY" })} label="Average daily budget" />
            {canTotal && <GRadio name="btype" value="TOTAL" checked={d.budgetMode === "TOTAL"} onChange={() => set({ budgetMode: "TOTAL", endDate: d.endDate ?? addDaysIso(d.startDate, 13) })} label="Campaign total budget" description="Spend a set amount over a fixed date range (3 to 90 days). You can't change the budget type after the campaign is created." />}
            {shared.length > 0 && <GRadio name="btype" value="SHARED" checked={d.budgetMode === "SHARED"} onChange={() => set({ budgetMode: "SHARED", sharedBudgetId: d.sharedBudgetId ?? shared[0]!.id })} label="Use a shared budget" />}
          </div>
          {d.budgetMode === "DAILY" && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {opts.map((o) => (
                  <button key={o.amount} type="button" onClick={() => set({ dailyBudget: String(o.amount) })} className={`rounded-lg border p-3 text-left ${daily === o.amount ? "border-(--g-primary) ring-2 ring-(--g-primary)" : "border-(--g-border)"}`}>
                    <p className="text-lg font-medium">{money(o.amount)}</p>
                    <p className="text-xs text-(--g-text-2)">{o.recommended ? "Recommended" : o.label}</p>
                    <p className="mt-2 text-xs text-(--g-text-2)">
                      {o.weeklyVideo ? (
                        <>
                          ~{o.weeklyVideo.value.toLocaleString()} weekly {o.weeklyVideo.metric}
                        </>
                      ) : (
                        <>
                          ~{o.weeklyClicks.toLocaleString()} weekly clicks · ~{o.weeklyConversions} conversions
                        </>
                      )}
                    </p>
                  </button>
                ))}
              </div>
              <GField label="Set custom budget" error={err("budget.amount")}>
                <GInput className="w-44" prefix="$" inputMode="decimal" value={custom || opts.every((o) => o.amount !== daily) ? d.dailyBudget : ""} onChange={(e) => set({ dailyBudget: e.target.value })} placeholder="0.00" error={err("budget.amount")} />
              </GField>
              <p className="text-sm text-(--g-text-2)">
                For the month, you won&apos;t pay more than your daily budget times the average number of days in a month (30.4){daily ? ` (${money(monthlyMax(daily))})` : ""}. Some days you might spend less than your daily budget, and on others you might spend up to twice as much.
                <InfoTip text="Since June 1, 2026, if your ad schedule runs on 15 or fewer days in a month, the monthly maximum is 2x your daily budget for each active day." />
              </p>
            </>
          )}
          {d.budgetMode === "TOTAL" && (
            <>
              <MoneyField label="Campaign total budget" value={d.totalBudget} onChange={(v) => set({ totalBudget: v })} error={err("budget.totalAmount")} />
              <p className="text-sm text-(--g-text-2)">Google paces spend across your campaign&apos;s dates and won&apos;t spend more than your total budget.</p>
              <DatesFields d={d} set={set} issues={issues} />
            </>
          )}
          {d.budgetMode === "SHARED" && (
            <GField label="Shared budget" error={err("budget.budgetId")}>
              <GSelect value={d.sharedBudgetId ?? ""} onChange={(e) => set({ sharedBudgetId: e.target.value })} options={shared.map((b) => ({ value: b.id, label: `${b.name} (${money(b.amount)}/day)` }))} />
            </GField>
          )}
          {warns.map((w) => (
            <GBanner key={w.message} tone="warning">
              {w.message}
            </GBanner>
          ))}
        </div>
      </GCard>
      {withDates && d.budgetMode !== "TOTAL" && (
        <GCard title="Start and end dates">
          <DatesFields d={d} set={set} issues={issues} />
        </GCard>
      )}
    </div>
  );
}

function addDaysIso(date: string, n: number): string {
  return new Date(new Date(date + "T00:00:00Z").getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

export function DatesFields({ d, set, issues }: Pick<StepProps, "d" | "set" | "issues">) {
  const err = (f: string) => issues.find((i) => i.field === f && i.severity === "error")?.message ?? null;
  return (
    <div className="flex flex-wrap gap-4">
      <GField label="Start date" error={err("startDate")}>
        <GInput type="date" className="w-44" value={d.startDate} onChange={(e) => set({ startDate: e.target.value })} error={err("startDate")} />
      </GField>
      <GField label="End date" error={err("endDate")}>
        <div className="flex items-center gap-3">
          <GSelect className="w-32" value={d.endDate ? "DATE" : "NONE"} onChange={(e) => set({ endDate: e.target.value === "NONE" ? null : addDaysIso(d.startDate, 30) })} options={[{ value: "NONE", label: "None" }, { value: "DATE", label: "Date" }]} disabled={d.budgetMode === "TOTAL"} />
          {d.endDate && <GInput type="date" className="w-44" value={d.endDate} onChange={(e) => set({ endDate: e.target.value || null })} error={err("endDate")} />}
        </div>
      </GField>
    </div>
  );
}

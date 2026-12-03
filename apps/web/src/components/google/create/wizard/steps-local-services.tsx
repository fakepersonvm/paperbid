"use client";
// New campaign steps for Local Services (pay per lead), the 2026 successor of the Local Services Ads dashboard inside
// Google Ads: Business Profile, Service area, Job types, Budget and bidding. Keywordless, no ad groups; you pay for
// valid leads (calls, messages, bookings), weekly budgets are divided by 7, and the only bid control is an optional
// campaign Target CPA ("manual bidding, such as setting a maximum cost per lead, is discontinued").
// Rules come from the engine spec (LOCAL_SERVICES, CAMPAIGN_TYPES.LOCAL_SERVICES; SOURCES.lsaToPmax, verified 2026-11-30).
// OWNER: google ui-create.

import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GField, GInput, GPanel } from "../ui";
import { useGRun } from "../hooks";
import { CAMPAIGN_TYPES, LOCAL_SERVICES } from "../lib/engine";
import { localServicesCategory, lsaDailyFromWeekly, lsaOf, simBusinessProfileId, type LocalServicesDraft } from "../lib/wizard";
import { money, parseMoney } from "../lib/format";
import { LocationEditor, ScheduleEditor, locationSummary } from "@/components/google/editors/targeting";
import type { StepProps } from "./types";

const err = (issues: StepProps["issues"], f: string) => issues.find((i) => (i.field === f || i.field.startsWith(f + ".")) && i.severity === "error")?.message ?? null;
const warn = (issues: StepProps["issues"], f: string) => issues.find((i) => i.field === f && i.severity === "warning")?.message ?? null;

function useLsa({ d, set }: Pick<StepProps, "d" | "set">) {
  const ls = lsaOf(d);
  return { ls, setLs: (patch: Partial<LocalServicesDraft>) => set({ localServices: { ...ls, ...patch } }) };
}

export function BusinessProfileStep({ ctx, issues }: StepProps) {
  const run = useGRun();
  const [busy, setBusy] = useState(false);
  const linked = ctx.customer?.links.businessProfileId ?? null;
  const category = localServicesCategory(ctx.brand);
  const name = ctx.brand?.identity?.businessName ?? ctx.brand?.name ?? "Your business";
  return (
    <div className="space-y-5">
      <GBanner tone="info">{CAMPAIGN_TYPES.LOCAL_SERVICES.notice}</GBanner>
      {category === null && (
        <GBanner tone="error" title="This business can't run Local Services campaigns">
          Local Services campaigns are for local service businesses in eligible categories, such as plumbers, HVAC technicians, electricians, cleaners and movers. Go back and choose another campaign type.
        </GBanner>
      )}
      <GCard title="Business Profile" description="Your ad uses the business name, address, phone number, hours and reviews from your linked Business Profile">
        {linked ? (
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 text-(--g-green)" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-medium">{name}</p>
              <p className="text-(--g-text-2)">Business Profile {linked} is linked to this account</p>
              {category && <p className="mt-1 text-(--g-text-2)">Category: {category}</p>}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-(--g-text-2)">No Business Profile is linked to this account. Link one to continue (Admin &gt; Linked accounts).</p>
            {err(issues, "businessProfile") && <p className="text-sm text-(--g-red)">{err(issues, "businessProfile")}</p>}
            <GButton
              variant="primary"
              loading={busy}
              disabled={!ctx.accountId}
              onClick={async () => {
                if (!ctx.accountId) return;
                setBusy(true);
                await run("google.linkedAccount.link", { customerId: ctx.accountId, kind: "BUSINESS_PROFILE", id: simBusinessProfileId(ctx.accountId) }, { success: "Business Profile linked" });
                setBusy(false);
              }}
            >
              Link Business Profile
            </GButton>
          </div>
        )}
      </GCard>
    </div>
  );
}

export function ServiceAreaStep({ d, set, ctx, issues }: StepProps) {
  const tz = accountZoneLabel(ctx.customer?.timeZone ?? ctx.account?.timezone, ctx.now);
  return (
    <div className="space-y-5">
      <GCard padded={false} title="Service area" description="Where your business serves customers. Local Services campaigns are available in the United States first (other countries in 2027).">
        <GPanel title="Locations" summary={locationSummary(d.locationPreset, d.locations)} error={err(issues, "locations")} defaultOpen>
          <LocationEditor preset={d.locationPreset} onPreset={(p) => set({ locationPreset: p })} locations={d.locations} onLocations={(l) => set({ locations: l })} targetType={d.geoTargetType} onTargetType={(x) => set({ geoTargetType: x })} />
        </GPanel>
        <GPanel title="Business hours (ad schedule)" summary={d.schedule.length ? `${d.schedule.length} time period${d.schedule.length > 1 ? "s" : ""}` : "All day"} error={err(issues, "adSchedule")}>
          <p className="mb-2 text-sm text-(--g-text-2)">Leads only come in while your ads run.</p>
          <ScheduleEditor value={d.schedule} onChange={(v) => set({ schedule: v })} timeZone={tz} />
        </GPanel>
      </GCard>
    </div>
  );
}

export function JobTypesStep({ d, set, ctx, issues }: StepProps) {
  const { ls, setLs } = useLsa({ d, set });
  const category = localServicesCategory(ctx.brand);
  const all = category ? (LOCAL_SERVICES.jobTypes[category] ?? []) : [];
  const toggle = (j: string, on: boolean) => setLs({ jobTypes: on ? [...ls.jobTypes, j] : ls.jobTypes.filter((x) => x !== j) });
  return (
    <div className="space-y-5">
      <GCard title="Job types" description={category ? `Choose the ${category.toLowerCase()} jobs you want leads for. Leave all unchecked to get leads for every job type.` : "Job types depend on your business category"}>
        {err(issues, "localServices.jobTypes") && <p className="mb-2 text-sm text-(--g-red)">{err(issues, "localServices.jobTypes")}</p>}
        <div className="grid gap-1 sm:grid-cols-2">
          {all.map((j) => (
            <GCheckbox key={j} checked={ls.jobTypes.includes(j)} onChange={(v) => toggle(j, v)} label={j} />
          ))}
        </div>
        {!ls.jobTypes.length && all.length > 0 && <p className="mt-2 text-xs text-(--g-text-2)">All job types</p>}
      </GCard>
      <GCard title="Lead types" description="How customers can contact you from your ad">
        <GCheckbox checked onChange={() => {}} disabled label="Phone calls" description="Always on" />
        <GCheckbox checked={ls.messageLeads} onChange={(v) => setLs({ messageLeads: v })} label="Messages" description="Customers send a message with job details" />
        <GCheckbox checked={ls.bookingLeads} onChange={(v) => setLs({ bookingLeads: v })} label="Bookings" description="Customers request an appointment" />
      </GCard>
    </div>
  );
}

export function LocalServicesBudgetStep({ d, set, ctx, issues }: StepProps) {
  const { ls, setLs } = useLsa({ d, set });
  const weekly = parseMoney(ls.weeklyBudget);
  const category = localServicesCategory(ctx.brand);
  const base = category ? LOCAL_SERVICES.baseCostPerLead[category] : null;
  return (
    <div className="space-y-5">
      <GCard title="Budget" description="Set a weekly budget. Google divides it by 7 to set your average daily budget.">
        <GField label="Weekly budget" error={err(issues, "localServices.weeklyBudget")} hint={warn(issues, "localServices.weeklyBudget") ?? undefined}>
          <GInput prefix="$" inputMode="decimal" value={ls.weeklyBudget} onChange={(e) => setLs({ weeklyBudget: e.target.value })} error={err(issues, "localServices.weeklyBudget")} aria-label="Weekly budget" className="w-44" />
        </GField>
        {weekly !== null && weekly > 0 && (
          <p className="mt-2 text-sm text-(--g-text-2)">
            Average daily budget {money(lsaDailyFromWeekly(weekly))}. Daily spend can be up to {LOCAL_SERVICES.dailyOverdeliveryCap}x that on busy days, and a month never costs more than {money(Math.round(lsaDailyFromWeekly(weekly) * LOCAL_SERVICES.monthlyMultiplier * 100) / 100)}.
          </p>
        )}
        {base !== null && <p className="mt-2 text-xs text-(--g-text-2)">Typical {category?.toLowerCase()} leads cost about {money(base * 0.8)} to {money(base * 1.3)} each in the sim; the more leads you buy, the more each extra lead costs.</p>}
      </GCard>
      <GCard title="Bidding" description="You're charged for valid leads only. Leads Google identifies as invalid (spam, out of area, repeat callers) aren't charged.">
        <p className="mb-3 text-sm">Bid strategy: Maximize leads</p>
        <GCheckbox checked={d.setTarget} onChange={(v) => set({ setTarget: v })} label="Set a target cost per lead (optional)" description="Google tries to get leads at or below this average cost. A target far below the going rate gets very few leads." />
        {d.setTarget && (
          <GField label="Target cost per lead" error={err(issues, "bidding.targetCpa")} className="mt-2">
            <GInput prefix="$" inputMode="decimal" value={d.targetCpa} onChange={(e) => set({ targetCpa: e.target.value })} error={err(issues, "bidding.targetCpa")} aria-label="Target cost per lead" className="w-44" />
          </GField>
        )}
        <p className="mt-3 text-xs text-(--g-text-2)">{LOCAL_SERVICES.disputeMessage}</p>
      </GCard>
    </div>
  );
}

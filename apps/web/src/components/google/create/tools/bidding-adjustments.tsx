"use client";
// Tools > Bid strategies > Advanced controls: seasonality adjustments (tell Smart Bidding to expect a conversion rate
// change during a short future event) and data exclusions (tell it to ignore a period with broken conversion
// tracking). Engine: google.biddingAdjustments.list, google.seasonalityAdjustment.*, google.dataExclusion.*; the
// warnings the engine returns (long periods, removing an applied exclusion) are shown after saving.
// Sources: https://support.google.com/google-ads/answer/10369906 , /10370710 (verified 2026-11-30). OWNER: google ui-create.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { GBanner, GButton, GCard, GCheckbox, GDialog, GEmpty, GField, GInput, GPage, GRadio, GSpinner, GTable, GTabs, GTextField, StatusDot } from "../ui";
import { safeQuery, useGHref, useGRun, useGoogle } from "../hooks";
import { BIDDING_ADJUSTMENTS, CAMPAIGN_TYPES, type Device, type GoogleCampaignType } from "../lib/engine";
import {
  adjustmentCreatePayload,
  adjustmentDays,
  adjustmentErrors,
  adjustmentUpdatePayload,
  commandFor,
  emptyAdjustment,
  formFromRow,
  kindLabel,
  removePayload,
  supportedTypes,
  type AdjustmentForm,
  type AdjustmentKind,
  type AdjustmentRow,
} from "../lib/bidding-adjustments";
import { NoAccount } from "../wizard/campaign-wizard";
import { toZonedInput } from "@/lib/sim/display-zone.ts";

const DEVICE_LABEL: Record<string, string> = { MOBILE: "Mobile phones", DESKTOP: "Computers", TABLET: "Tablets" };
const STATUS_TONE = { Upcoming: "grey", Active: "green", Ended: "grey", Removed: "grey" } as const;
const when = (iso: string) => toZonedInput(iso).replace("T", " "); // account time

/** "Bid strategies | Advanced controls" tabs shared by both pages. */
export function BidStrategyTabs({ active }: { active: "strategies" | "advanced" }) {
  const href = useGHref();
  const tab = (id: "strategies" | "advanced", label: string, path: string) => (
    <Link href={href(path)} aria-current={active === id ? "page" : undefined} className={active === id ? "border-b-2 border-(--g-primary) px-3 py-2 text-sm font-medium text-(--g-primary)" : "px-3 py-2 text-sm text-(--g-text-2) hover:text-(--g-text)"}>
      {label}
    </Link>
  );
  return (
    <nav aria-label="Bid strategies" className="mb-4 flex gap-2 border-b border-(--g-border)">
      {tab("strategies", "Bid strategies", "/google/aw/bidstrategies")}
      {tab("advanced", "Advanced controls", "/google/aw/bidstrategies/advanced")}
    </nav>
  );
}

export function AdvancedControlsPage() {
  const ctx = useGoogle();
  const run = useGRun();
  const [kind, setKind] = useState<AdjustmentKind>("SEASONALITY_ADJUSTMENT");
  const [editing, setEditing] = useState<{ id: string | null; form: AdjustmentForm } | null>(null);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ title: string; warnings: string[] } | null>(null);
  const [removing, setRemoving] = useState<AdjustmentRow | null>(null);
  const rows = useMemo(() => (ctx.accountId ? (safeQuery<AdjustmentRow[]>(ctx.state, "google.biddingAdjustments.list", { customerId: ctx.accountId, kind }) ?? []) : []), [ctx.state, ctx.accountId, kind]);
  const campaigns = useMemo(() => Object.values(ctx.g.campaigns).filter((c) => c.customerId === ctx.accountId && c.status !== "REMOVED" && supportedTypes(kind).includes(c.type)), [ctx.g, ctx.accountId, kind]);
  if (!ctx.ready) return <GSpinner />;
  if (!ctx.account || !ctx.customer) return <NoAccount />;
  const form = editing?.form;
  const errors = form && tried ? adjustmentErrors(form, ctx.now) : {};
  const setForm = (patch: Partial<AdjustmentForm>) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));
  const save = async () => {
    if (!editing || !ctx.accountId) return;
    setTried(true);
    setServerError(null);
    if (Object.keys(adjustmentErrors(editing.form, ctx.now)).length) return;
    const f = editing.form;
    const r = editing.id
      ? await run<{ id: string; warnings: string[] }>(commandFor(f.kind, "update"), adjustmentUpdatePayload(editing.id, f), { quietErrors: true, surface: "save" })
      : await run<{ id: string; warnings: string[] }>(commandFor(f.kind, "create"), adjustmentCreatePayload(ctx.accountId, f), { quietErrors: true, surface: "save" });
    if (!r.ok) return setServerError(r.error?.message ?? "Couldn't save");
    setNotice({ title: `${kindLabel(f.kind)} ${editing.id ? "updated" : "created"}`, warnings: r.data?.warnings ?? [] });
    setEditing(null);
    setTried(false);
  };
  const remove = async (a: AdjustmentRow) => {
    const r = await run<{ id: string; warnings: string[] }>(commandFor(a.kind, "remove"), removePayload(a), { quietErrors: true });
    setRemoving(null);
    if (!r.ok) return setNotice({ title: "Couldn't remove", warnings: [r.error?.message ?? "Try again."] });
    setNotice({ title: `${kindLabel(a.kind)} removed`, warnings: r.data?.warnings ?? [] });
  };
  const days = form ? adjustmentDays(form) : 0;
  const longWarn = form && days > (form.kind === "SEASONALITY_ADJUSTMENT" ? BIDDING_ADJUSTMENTS.seasonality.warnDays : BIDDING_ADJUSTMENTS.exclusions.warnDays) ? (form.kind === "SEASONALITY_ADJUSTMENT" ? BIDDING_ADJUSTMENTS.seasonality.longWarning : BIDDING_ADJUSTMENTS.exclusions.longWarning) : null;
  return (
    <GPage
      title="Bid strategies"
      subtitle="Advanced controls tell Smart Bidding about events it can't predict"
      actions={
        <GButton variant="primary" onClick={() => { setTried(false); setServerError(null); setEditing({ id: null, form: emptyAdjustment(kind, ctx.today) }); }}>
          <Plus className="size-4" /> {kindLabel(kind)}
        </GButton>
      }
    >
      <BidStrategyTabs active="advanced" />
      {notice && (
        <div className="mb-4">
          <GBanner tone={notice.warnings.length ? "warning" : "success"} title={notice.title} onDismiss={() => setNotice(null)}>
            {notice.warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </GBanner>
        </div>
      )}
      <GTabs<AdjustmentKind>
        tabs={[
          { id: "SEASONALITY_ADJUSTMENT", label: "Seasonality adjustments" },
          { id: "DATA_EXCLUSION", label: "Data exclusions" },
        ]}
        value={kind}
        onChange={setKind}
      />
      <p className="my-3 text-sm text-(--g-text-2)">
        {kind === "SEASONALITY_ADJUSTMENT"
          ? "Use a seasonality adjustment for a short future event (1 to 7 days works best), like a flash sale, when you expect conversion rates to change a lot. Search, Shopping, Demand Gen and Display campaigns use it with Target CPA or Target ROAS; Performance Max and App campaigns with every bid strategy."
          : "Use a data exclusion when conversion tracking was broken (or will be), so Smart Bidding ignores that period's conversion data. Reports still show the conversions. Available for Search, Display, Shopping and Performance Max."}
      </p>
      <GCard padded={false}>
        <GTable
          rows={rows}
          rowKey={(a) => a.id}
          empty={<GEmpty title={kind === "SEASONALITY_ADJUSTMENT" ? "No seasonality adjustments" : "No data exclusions"} />}
          columns={[
            { id: "n", header: "Name", cell: (a) => <span className="font-medium">{a.name}</span> },
            { id: "s", header: "Status", cell: (a) => <StatusDot tone={STATUS_TONE[a.uiStatus]} label={a.uiStatus} /> },
            { id: "d", header: "Dates", cell: (a) => <span className="text-xs">{when(a.start)} to {when(a.end)}</span> },
            { id: "sc", header: "Scope", cell: (a) => <span className="text-xs text-(--g-text-2)">{a.scope === "CAMPAIGN" ? a.campaigns.map((c) => c.name).join(", ") : `Campaign types: ${a.channelTypeLabels.join(", ")}`}</span> },
            { id: "dev", header: "Devices", cell: (a) => (a.devices.length ? a.devices.map((d) => DEVICE_LABEL[d] ?? d).join(", ") : "All") },
            ...(kind === "SEASONALITY_ADJUSTMENT" ? [{ id: "cr", header: "Conversion rate", align: "right" as const, cell: (a: AdjustmentRow) => (a.conversionRateChangePercent === null ? "—" : `${a.conversionRateChangePercent > 0 ? "+" : ""}${a.conversionRateChangePercent}%`) }] : []),
            {
              id: "a",
              header: "",
              cell: (a) => (
                <div className="flex gap-1">
                  <GButton size="sm" variant="text" onClick={() => { setTried(false); setServerError(null); setEditing({ id: a.id, form: formFromRow(a) }); }}>
                    Edit
                  </GButton>
                  <GButton size="sm" variant="text" onClick={() => setRemoving(a)}>
                    Remove
                  </GButton>
                </div>
              ),
            },
          ]}
        />
      </GCard>

      <GDialog
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={form ? `${editing?.id ? "Edit" : "New"} ${kindLabel(form.kind).toLowerCase()}` : ""}
        footer={
          <div className="flex justify-end gap-2">
            <GButton variant="text" onClick={() => setEditing(null)}>
              Cancel
            </GButton>
            <GButton variant="primary" onClick={() => void save()}>
              Save
            </GButton>
          </div>
        }
      >
        {form && (
          <div className="space-y-4">
            <GTextField label="Name" value={form.name} onChange={(v) => setForm({ name: v })} error={errors.name} double={false} />
            <GTextField label="Description" optional value={form.description} onChange={(v) => setForm({ description: v })} error={errors.description} double={false} />
            <div className="grid gap-3 sm:grid-cols-2">
              <GField label="Start" error={errors.startDate}>
                <div className="flex gap-2">
                  <GInput type="date" aria-label="Start date" value={form.startDate} onChange={(e) => setForm({ startDate: e.target.value })} />
                  <GInput type="time" aria-label="Start time" value={form.startTime} onChange={(e) => setForm({ startTime: e.target.value })} />
                </div>
              </GField>
              <GField label="End" error={errors.endDate}>
                <div className="flex gap-2">
                  <GInput type="date" aria-label="End date" value={form.endDate} onChange={(e) => setForm({ endDate: e.target.value })} />
                  <GInput type="time" aria-label="End time" value={form.endTime} onChange={(e) => setForm({ endTime: e.target.value })} />
                </div>
              </GField>
            </div>
            {longWarn && <GBanner tone="warning">{longWarn}</GBanner>}
            <GField label="Scope" error={errors.campaignIds ?? errors.channelTypes}>
              <GRadio name="scope" value="CAMPAIGN" checked={form.scope === "CAMPAIGN"} onChange={() => setForm({ scope: "CAMPAIGN" })} label="Campaigns" description="Only the campaigns you select" />
              <GRadio name="scope" value="CHANNEL" checked={form.scope === "CHANNEL"} onChange={() => setForm({ scope: "CHANNEL" })} label="Campaign types" description="Every campaign of the selected types, including ones you create later" />
              <div className="mt-2 max-h-48 overflow-y-auto rounded border border-(--g-border) p-2">
                {form.scope === "CAMPAIGN"
                  ? campaigns.length
                    ? campaigns.map((c) => (
                        <GCheckbox key={c.id} checked={form.campaignIds.includes(c.id)} onChange={(on) => setForm({ campaignIds: on ? [...form.campaignIds, c.id] : form.campaignIds.filter((x) => x !== c.id) })} label={c.name} description={CAMPAIGN_TYPES[c.type].label} />
                      ))
                    : <p className="text-sm text-(--g-text-2)">No campaigns of a supported type in this account.</p>
                  : supportedTypes(form.kind).map((t) => (
                      <GCheckbox key={t} checked={form.channelTypes.includes(t)} onChange={(on) => setForm({ channelTypes: on ? [...form.channelTypes, t] : form.channelTypes.filter((x: GoogleCampaignType) => x !== t) })} label={CAMPAIGN_TYPES[t].label} />
                    ))}
              </div>
            </GField>
            <GField label="Devices" hint="Leave all unchecked to apply to every device">
              <div className="flex flex-wrap gap-4">
                {BIDDING_ADJUSTMENTS.devices.map((d: Device) => (
                  <GCheckbox key={d} checked={form.devices.includes(d)} onChange={(on) => setForm({ devices: on ? [...form.devices, d] : form.devices.filter((x) => x !== d) })} label={DEVICE_LABEL[d] ?? d} />
                ))}
              </div>
            </GField>
            {form.kind === "SEASONALITY_ADJUSTMENT" && (
              <GField label="Conversion rate adjustment" error={errors.changePct} hint="How much you expect conversion rates to change during the event, from -90% to +900%">
                <GInput inputMode="decimal" suffix="%" className="w-32" aria-label="Conversion rate adjustment" value={form.changePct} onChange={(e) => setForm({ changePct: e.target.value })} error={errors.changePct} />
              </GField>
            )}
            {serverError && <p className="text-sm text-(--g-red)">{serverError}</p>}
          </div>
        )}
      </GDialog>

      <GDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing ? `Remove ${kindLabel(removing.kind).toLowerCase()}?` : ""}
        footer={
          <div className="flex justify-end gap-2">
            <GButton variant="text" onClick={() => setRemoving(null)}>
              Cancel
            </GButton>
            <GButton variant="primary" onClick={() => removing && void remove(removing)}>
              Remove
            </GButton>
          </div>
        }
      >
        <p className="text-sm">
          {removing?.kind === "DATA_EXCLUSION" && removing.uiStatus !== "Upcoming"
            ? "Smart Bidding has already applied this exclusion. Removing it makes bidding use that period's conversion data again, which can change your bids."
            : "Smart Bidding stops using this control."}
        </p>
      </GDialog>
    </GPage>
  );
}

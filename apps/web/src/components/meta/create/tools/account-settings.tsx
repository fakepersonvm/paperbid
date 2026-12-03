"use client";
// OWNER: meta ui-create. Ad account settings ("Advertising settings"): account info, defaults used by
// the creation flow (Facebook Page, Instagram account, dataset), the default attribution setting for
// new ad sets, placement controls (account-wide exclusions and exclusions by objective; both apply to
// Advantage+ placements too) and brand safety (inventory filter, block lists, content type exclusions).
// Sources (verified 2026-11): https://www.facebook.com/business/help/1520703464905556 (account
// settings), https://www.facebook.com/business/help/1546753450586085 (placement controls by objective,
// read 2026-11-30), spec/placements.ts INVENTORY_FILTERS, spec/attribution.ts.

import { useState } from "react";
import Link from "next/link";
import { useMetaAccountData, useMetaRun, metaHref } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import { ATTRIBUTION_MODEL_INFO, INVENTORY_FILTERS, META_PLACEMENT_POSITIONS, OBJECTIVES, PLACEMENTS, PLACEMENT_GROUP_INFO, attributionSettingLabel, actParam, type MetaAttributionSetting, type MetaObjective, type MetaPlacementPosition } from "@/lib/meta/create/engine";
import { EXCLUSION_OBJECTIVES, exclusionError, manualPlacementsRemoved, objectiveExclusions as readObjectiveExclusions, objectiveExclusionsPayload, toggleObjectiveExclusion, type ObjectiveExclusions } from "@/lib/meta/create/placements";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { useSimState } from "@/lib/sim/provider";
import { accountZoneLabel } from "@/lib/sim/display-zone.ts";
import { KV, MBanner, MButton, MCheckbox, MField, MRadio, MSelect, MTextInput } from "../ui/primitives";

const CONTENT_EXCLUSIONS = [
  { id: "live_videos", label: "Live videos" },
  { id: "embedded_videos", label: "Embedded videos" },
  { id: "mature_content", label: "Mature content" },
  { id: "debatable_social_issues", label: "Debated social issues" },
  { id: "tragedy_and_conflict", label: "Tragedy and conflict" },
] as const;

export function AccountSettingsPage() {
  return (
    <MetaToolPage tool="Ads Manager" title="Advertising settings" subtitle="Manage your ad account's details and the defaults used when you create ads.">
      <AccountGate>{(accountId) => <Body accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function Body({ accountId }: { accountId: string }) {
  const data = useMetaAccountData(accountId);
  const now = useSimState()?.now;
  const run = useMetaRun();
  const [excl, setExcl] = useState<MetaPlacementPosition[] | null>(null);
  const [byObj, setByObj] = useState<ObjectiveExclusions | null>(null);
  const [objective, setObjective] = useState<MetaObjective>(EXCLUSION_OBJECTIVES[0]!);
  if (!data) return null;
  const { account, settings, business } = data;
  const save = (payload: Record<string, unknown>, success = "Settings saved") => run({ type: "meta.adAccount.updateSettings", payload: { accountId, ...payload } }, { success, surface: "meta.settings.save" });
  const attr = settings?.defaultAttribution;
  const setAttr = (a: Partial<MetaAttributionSetting>) => attr && void save({ defaultAttribution: { ...attr, ...a } });
  const exclusions = excl ?? settings?.placementExclusions ?? [];
  const savedByObj = readObjectiveExclusions(settings);
  const objMap = byObj ?? savedByObj;
  const objList = objMap[objective] ?? [];
  const accountErr = exclusionError(exclusions);
  const objErrors = EXCLUSION_OBJECTIVES.map((o) => exclusionError(objMap[o] ?? [], o)).filter((e): e is string => !!e);
  const dirty = excl !== null || byObj !== null;
  const saveControls = async () => {
    const payload: Record<string, unknown> = {};
    if (excl !== null) payload.placementExclusions = exclusions;
    if (byObj !== null) {
      const changed = objectiveExclusionsPayload(savedByObj, byObj);
      if (Object.keys(changed).length) payload.placementExclusionsByObjective = changed;
    }
    const r = await save(payload, "Placement controls saved");
    if (r.ok) {
      setExcl(null);
      setByObj(null);
    }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-4">
        <h2 className="text-[15px] font-bold">Ad account info</h2>
        <div className="mt-3 space-y-3">
          <MField label="Ad account name">
            <MTextInput value={account.name} maxLength={100} onCommit={(name) => name.trim() && name !== account.name && void run({ type: "account.update", payload: { accountId, name: name.trim() } }, { success: "Ad account name updated" })} />
          </MField>
          <div>
            <KV k="Ad account ID" v={<span className="font-mono">{actParam(account.id)}</span>} />
            <KV k="Business portfolio" v={business ? <Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/business_settings/info")}>{business.name}</Link> : "—"} />
            <KV k="Currency" v="USD (US Dollar)" />
            <KV k="Time zone" v={accountZoneLabel(account.timezone, now)} />
            <KV k="Status" v={account.status === "active" ? "Active" : account.status === "unsettled" ? "Unsettled" : account.status} />
            <KV k="Created" v={fmtDate(account.createdAt)} />
          </div>
          <p className="text-[12px] text-(--m-ink-3)">Currency and time zone can&apos;t be changed after an ad account is created.</p>
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-[15px] font-bold">Defaults for new ads</h2>
        <div className="mt-3 space-y-3">
          <MField label="Facebook Page">
            <MSelect value={settings?.defaultPageId ?? ""} placeholder="Select a Page" onChange={(e) => void save({ defaultPageId: e.target.value })} options={data.pages.map((p) => ({ value: p.id, label: p.name }))} />
          </MField>
          <MField label="Instagram account">
            <MSelect value={settings?.defaultInstagramAccountId ?? ""} placeholder="Select an Instagram account" onChange={(e) => void save({ defaultInstagramAccountId: e.target.value || null })} options={data.instagramAccounts.map((i) => ({ value: i.id, label: `@${i.username}` }))} />
          </MField>
          <MField label="Dataset" hint="Used as the default conversion tracking for new ad sets and ads.">
            <MSelect value={settings?.defaultDatasetId ?? ""} placeholder={data.datasets.length ? "Select a dataset" : "No datasets: create one in Events Manager"} onChange={(e) => void save({ defaultDatasetId: e.target.value || null })} options={data.datasets.map((d) => ({ value: d.id, label: `${d.name} (${d.id})` }))} />
          </MField>
        </div>
      </Card>

      {attr && (
        <Card className="p-4">
          <h2 className="text-[15px] font-bold">Default attribution setting</h2>
          <p className="mt-1 text-[13px] text-(--m-ink-2)">New ad sets use this setting. Current: {attributionSettingLabel(attr)}.</p>
          <div className="mt-3 space-y-3">
            {(["STANDARD", "INCREMENTAL"] as const).map((m) => (
              <MRadio key={m} name="def-attr" checked={attr.model === m} onChange={() => setAttr({ model: m })} label={ATTRIBUTION_MODEL_INFO[m].label} description={ATTRIBUTION_MODEL_INFO[m].description} />
            ))}
            <div className="grid grid-cols-3 gap-3">
              <MField label="Click-through">
                <MSelect disabled={attr.model === "INCREMENTAL"} value={String(attr.clickThroughDays)} onChange={(e) => setAttr({ clickThroughDays: Number(e.target.value) as 1 | 7 })} options={[{ value: "1", label: "1 day" }, { value: "7", label: "7 days" }]} />
              </MField>
              <MField label="Engage-through">
                <MSelect disabled={attr.model === "INCREMENTAL"} value={String(attr.engageThroughDays)} onChange={(e) => setAttr({ engageThroughDays: Number(e.target.value) as 0 | 1 })} options={[{ value: "1", label: "1 day" }, { value: "0", label: "None" }]} />
              </MField>
              <MField label="View-through">
                <MSelect disabled={attr.model === "INCREMENTAL"} value={String(attr.viewThroughDays)} onChange={(e) => setAttr({ viewThroughDays: Number(e.target.value) as 0 | 1 })} options={[{ value: "1", label: "1 day" }, { value: "0", label: "None" }]} />
              </MField>
            </div>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h2 className="text-[15px] font-bold">Brand safety and suitability</h2>
        <p className="mt-1 text-[13px] text-(--m-ink-2)">Choose the inventory your ads can appear in on Facebook in-stream videos, Ads on Facebook Reels and Audience Network.</p>
        <div className="mt-3 space-y-2.5">
          {INVENTORY_FILTERS.map((f) => (
            <MRadio key={f.id} name="inv" checked={settings?.brandSafety.inventoryFilter === f.id} onChange={() => void save({ brandSafety: { ...settings!.brandSafety, inventoryFilter: f.id } }, "Inventory filter updated")} label={f.label} description={f.description} />
          ))}
        </div>
        <p className="mt-4 text-[13px] font-semibold">Content type exclusions</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {CONTENT_EXCLUSIONS.map((c) => {
            const list = settings?.brandSafety.contentTypeExclusions ?? [];
            return <MCheckbox key={c.id} checked={list.includes(c.id)} onChange={(v) => void save({ brandSafety: { ...settings!.brandSafety, contentTypeExclusions: v ? [...list, c.id] : list.filter((x) => x !== c.id) } })} label={c.label} />;
          })}
        </div>
        <p className="mt-4 text-[13px] font-semibold">Block lists</p>
        {business && business.blockLists.length > 0 ? (
          <div className="mt-2 space-y-2">
            {business.blockLists.map((b) => {
              const list = settings?.brandSafety.blockListIds ?? [];
              return <MCheckbox key={b.id} checked={list.includes(b.id)} onChange={(v) => void save({ brandSafety: { ...settings!.brandSafety, blockListIds: v ? [...list, b.id] : list.filter((x) => x !== b.id) } })} label={b.name} description={`${b.domains.length} domain${b.domains.length === 1 ? "" : "s"}`} />;
            })}
          </div>
        ) : (
          <p className="mt-1 text-[12px] text-(--m-ink-3)">
            No block lists. Create one in <Link className="text-(--m-blue) hover:underline" href={metaHref(accountId, "/meta/business_settings/brand_safety")}>Business settings &gt; Brand safety</Link>.
          </p>
        )}
      </Card>

      <Card className="p-4 lg:col-span-2" id="placement-controls">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold">Placement controls</h2>
            <p className="mt-1 max-w-2xl text-[13px] text-(--m-ink-2)">Placements you exclude here won&apos;t be used by campaigns in this ad account, including campaigns with Advantage+ placements. Sales, Leads and App promotion ad sets can&apos;t choose placements manually, so this is where you keep their ads out of a placement.</p>
          </div>
          <MButton variant="primary" disabled={!dirty || !!accountErr || objErrors.length > 0} onClick={() => void saveControls()}>
            Save placement controls
          </MButton>
        </div>

        <h3 className="mt-4 text-[13px] font-bold">All campaigns</h3>
        <p className="text-[12px] text-(--m-ink-3)">Excluded for every campaign in the ad account, whatever its objective.</p>
        {accountErr && <div className="mt-2"><MBanner tone="error">{accountErr}</MBanner></div>}
        <ExclusionGrid name="account" selected={exclusions} onToggle={(p, v) => setExcl(v ? [...exclusions, p] : exclusions.filter((x) => x !== p))} />

        <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-(--m-rule-2) pt-4">
          <div>
            <h3 className="text-[13px] font-bold">By objective</h3>
            <p className="text-[12px] text-(--m-ink-3)">Excluded only for campaigns with the objective you choose.</p>
          </div>
          <MField label="Campaign objective">
            <MSelect
              className="w-64"
              value={objective}
              onChange={(e) => setObjective(e.target.value as MetaObjective)}
              options={EXCLUSION_OBJECTIVES.map((o) => {
                const n = objMap[o]?.length ?? 0;
                return { value: o, label: `${OBJECTIVES[o].label}${n ? ` (${n} excluded)` : ""}` };
              })}
            />
          </MField>
        </div>
        <p className="mt-2 text-[12px] text-(--m-ink-2)">
          {manualPlacementsRemoved(objective)
            ? `${OBJECTIVES[objective].label} ad sets use Advantage+ placements. Exclusions here are the only way to keep their ads out of a placement.`
            : `${OBJECTIVES[objective].label} ad sets can also choose placements manually. Exclusions here apply to every ${OBJECTIVES[objective].label} campaign, including ones with Advantage+ placements.`}
        </p>
        {objErrors.length > 0 && <div className="mt-2 space-y-1">{objErrors.map((e) => <MBanner key={e} tone="error">{e}</MBanner>)}</div>}
        <ExclusionGrid name={objective} selected={objList} locked={exclusions} onToggle={(p, v) => setByObj(toggleObjectiveExclusion(objMap, objective, p, v))} />
      </Card>
    </div>
  );
}

function ExclusionGrid({ name, selected, locked = [], onToggle }: { name: string; selected: MetaPlacementPosition[]; locked?: MetaPlacementPosition[]; onToggle: (p: MetaPlacementPosition, excluded: boolean) => void }) {
  return (
    <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(PLACEMENT_GROUP_INFO) as (keyof typeof PLACEMENT_GROUP_INFO)[]).map((g) => (
        <div key={g}>
          <p className="mb-1.5 text-[12px] font-semibold text-(--m-ink-2)">{PLACEMENT_GROUP_INFO[g].label}</p>
          <div className="space-y-1.5">
            {META_PLACEMENT_POSITIONS.filter((p) => PLACEMENTS[p].group === g).map((p) => {
              const all = locked.includes(p);
              return (
                <MCheckbox
                  key={`${name}-${p}`}
                  checked={all || selected.includes(p)}
                  disabled={all}
                  onChange={(v) => onToggle(p, v)}
                  label={PLACEMENTS[p].label}
                  description={all ? "Excluded for all campaigns" : undefined}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

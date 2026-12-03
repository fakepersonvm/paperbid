"use client";
// OWNER: meta ui-create. Ad set "Placements": Advantage+ placements (recommended) vs Manual placements
// grouped like Ads Manager (Feeds; Stories, Status, Reels; In-stream ads for videos and reels; Search
// results; Messages; Apps and sites), platform checkboxes (Facebook, Instagram, Audience Network,
// Messenger, Threads, WhatsApp), devices and OS. Positions unavailable for the objective are greyed out
// (spec PLACEMENTS[].excludedObjectives). Sales, Leads and App promotion ad sets can't choose placements
// manually: placement control there is exclusions only, set by objective in the ad account's placement
// controls (Help Center 1546753450586085). Awareness, Traffic and Engagement keep manual placements.
// "Allow limited spending to excluded placements" (Sales, Leads, Traffic, Engagement, App promotion): up to 5% of
// the budget may still reach excluded placements when it's likely to improve performance. Ads Manager selects it by
// default when you exclude placements (Help Center 754604704121371); "Manage excluded placements" sets it per
// placement.
// Source: spec/placements.ts (verified 2026-11-30).

import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import {
  META_PUBLISHER_PLATFORMS,
  PLACEMENT_GROUPS,
  PLACEMENT_GROUP_INFO,
  PLACEMENT_LABELS,
  PLACEMENTS,
  PUBLISHER_PLATFORM_LABELS,
  ADVANTAGE_PLACEMENTS_DEFAULT,
  LIMITED_SPEND,
  OBJECTIVES,
  type MetaObjective,
  type MetaPlacementPosition,
  type MetaPlacementSettings,
  type MetaPublisherPlatform,
} from "@/lib/meta/create/engine";
import { manualPlacementsRemoved, manualRemovedCopy } from "@/lib/meta/create/placements";
import { metaHref } from "@/lib/meta/create/hooks";
import Link from "next/link";
import { MBanner, MCheckbox, MField, MRadio, MSelect, MBadge } from "../ui/primitives";

const POSITIONS = Object.values(PLACEMENTS);

export function PlacementsEditor({ value, onChange, objective, locked, error, accountExclusions, objectiveExclusions = [], accountId }: { value: MetaPlacementSettings; onChange: (v: MetaPlacementSettings) => void; objective: MetaObjective; locked?: boolean; error?: string | null; accountExclusions: MetaPlacementPosition[]; objectiveExclusions?: MetaPlacementPosition[]; accountId?: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ feeds: true });
  // Sales, Leads and App promotion: no manual placements at the ad set level; exclusions live in the ad
  // account's placement controls by objective. A legacy ad set that still has manual placements keeps them
  // until switched to Advantage+.
  const manualRemoved = manualPlacementsRemoved(objective) && value.mode !== "manual";
  const objectiveLabel = OBJECTIVES[objective].label;
  const allExcluded = Array.from(new Set([...accountExclusions, ...objectiveExclusions]));
  const settingsLink = accountId ? (
    <Link className="font-semibold text-(--m-blue) hover:underline" href={`${metaHref(accountId, "/meta/adsmanager/settings")}#placement-controls`}>
      Go to placement controls
    </Link>
  ) : null;
  const available = (id: MetaPlacementPosition) => !(PLACEMENTS[id].excludedObjectives ?? []).includes(objective);
  const toManual = () => {
    const positions = ADVANTAGE_PLACEMENTS_DEFAULT.filter(available);
    const platforms = Array.from(new Set(positions.map((p) => PLACEMENTS[p].platform)));
    onChange({ ...value, mode: "manual", positions, platforms });
  };
  const limitedEligible = LIMITED_SPEND.objectives.includes(objective);
  const excludedNow = (v: MetaPlacementSettings): MetaPlacementPosition[] =>
    Array.from(new Set([...allExcluded, ...(v.mode === "manual" ? ADVANTAGE_PLACEMENTS_DEFAULT.filter((p) => available(p) && !v.positions.includes(p)) : [])])).filter(available);
  const setPositions = (positions: MetaPlacementPosition[]) => {
    const platforms = META_PUBLISHER_PLATFORMS.filter((pl) => positions.some((p) => PLACEMENTS[p].platform === pl));
    const next: MetaPlacementSettings = { ...value, positions, platforms };
    // Ads Manager turns limited spending on by default for newly excluded placements, unless it was switched off.
    if (limitedEligible && value.limitedSpend === undefined) next.limitedSpend = excludedNow(next);
    else if (limitedEligible && value.limitedSpend && value.limitedSpend.length > 0) next.limitedSpend = Array.from(new Set([...value.limitedSpend, ...excludedNow(next).filter((p) => !excludedNow(value).includes(p))]));
    onChange(next);
  };
  const excluded = excludedNow(value);
  const limited = new Set(value.limitedSpend ?? []);
  const [manageOpen, setManageOpen] = useState(false);
  const togglePlatform = (pl: MetaPublisherPlatform, on: boolean) => {
    const ofPlatform = POSITIONS.filter((p) => p.platform === pl && available(p.id) && p.id !== "messenger:sponsored_messages").map((p) => p.id);
    setPositions(on ? Array.from(new Set([...value.positions, ...ofPlatform])) : value.positions.filter((p) => PLACEMENTS[p].platform !== pl));
  };
  return (
    <div className="space-y-3">
      <MRadio
        name="placements-mode"
        checked={value.mode === "advantage"}
        onChange={() => onChange({ ...value, mode: "advantage", positions: [], platforms: [] })}
        label={
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-(--m-blue)" aria-hidden /> {PLACEMENT_LABELS.advantage}
          </span>
        }
        description={PLACEMENT_LABELS.advantageDescription}
      />
      {manualRemoved ? (
        <p className="pl-6 text-[12px] text-(--m-ink-3)">
          {manualRemovedCopy(objective)} {settingsLink}
        </p>
      ) : (
        <MRadio name="placements-mode" checked={value.mode === "manual"} disabled={locked} onChange={toManual} label={PLACEMENT_LABELS.manual} description={PLACEMENT_LABELS.manualDescription} />
      )}
      {locked && <p className="pl-6 text-[12px] text-(--m-ink-3)">Advantage+ placements stay on while your campaign uses the Advantage+ setup.</p>}
      {allExcluded.length > 0 && (
        <MBanner tone="info">
          {allExcluded.length} placement{allExcluded.length === 1 ? " is" : "s are"} excluded in your ad account&apos;s placement controls
          {objectiveExclusions.length > 0 ? ` (${objectiveExclusions.length} for ${objectiveLabel} campaigns)` : ""}: {allExcluded.map((p) => PLACEMENTS[p].label).join(", ")}. These exclusions apply to Advantage+ placements too. {settingsLink}
        </MBanner>
      )}
      {error && <MBanner tone="error">{error}</MBanner>}
      {limitedEligible && excluded.length > 0 && (
        <div className="space-y-2 rounded-md border border-(--m-rule) p-3" data-testid="limited-spend">
          <MCheckbox
            checked={excluded.every((p) => limited.has(p))}
            indeterminate={excluded.some((p) => limited.has(p)) && !excluded.every((p) => limited.has(p))}
            onChange={(v) => onChange({ ...value, limitedSpend: v ? excluded : [] })}
            label={LIMITED_SPEND.label}
            description={LIMITED_SPEND.help}
          />
          <button type="button" className="pl-6 text-[12px] font-semibold text-(--m-blue) hover:underline" onClick={() => setManageOpen((o) => !o)} aria-expanded={manageOpen}>
            Manage excluded placements
          </button>
          {manageOpen && (
            <ul className="space-y-1 pl-6" aria-label="Excluded placements">
              {excluded.map((p) => (
                <li key={p}>
                  <MCheckbox
                    checked={limited.has(p)}
                    onChange={(v) => onChange({ ...value, limitedSpend: v ? Array.from(new Set([...limited, p])) : [...limited].filter((x) => x !== p) })}
                    label={PLACEMENTS[p].label}
                    description={limited.has(p) ? "Allow limited spending" : "Keep excluded"}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {value.mode === "manual" && (
        <div className="space-y-4 rounded-md border border-(--m-rule) p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <MField label="Devices">
              <MSelect
                value={value.devices}
                onChange={(e) => onChange({ ...value, devices: e.target.value as MetaPlacementSettings["devices"] })}
                options={[
                  { value: "all", label: "All devices" },
                  { value: "mobile", label: "Mobile only" },
                  { value: "desktop", label: "Desktop only" },
                ]}
              />
            </MField>
            <MField label="Specific mobile devices and operating systems">
              <MSelect
                value={value.mobileOs}
                disabled={value.devices === "desktop"}
                onChange={(e) => onChange({ ...value, mobileOs: e.target.value as MetaPlacementSettings["mobileOs"] })}
                options={[
                  { value: "all", label: "All mobile devices" },
                  { value: "ios", label: "iOS devices only" },
                  { value: "android", label: "Android devices only" },
                ]}
              />
            </MField>
          </div>
          {value.devices !== "desktop" && <MCheckbox checked={value.wifiOnly} onChange={(v) => onChange({ ...value, wifiOnly: v })} label="Only when connected to Wi-Fi" />}
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Platforms</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {META_PUBLISHER_PLATFORMS.map((pl) => {
                const of = value.positions.filter((p) => PLACEMENTS[p].platform === pl).length;
                const total = POSITIONS.filter((p) => p.platform === pl && available(p.id)).length;
                return <MCheckbox key={pl} checked={of > 0} indeterminate={of > 0 && of < total} onChange={(v) => togglePlatform(pl, v)} label={PUBLISHER_PLATFORM_LABELS[pl]} />;
              })}
            </div>
          </div>
          <div className="divide-y divide-(--m-rule-2) rounded-md border border-(--m-rule)">
            {PLACEMENT_GROUPS.map((g) => {
              const items = POSITIONS.filter((p) => p.group === g);
              const selected = items.filter((p) => value.positions.includes(p.id)).length;
              const isOpen = open[g];
              return (
                <div key={g}>
                  <div className="flex items-center gap-2 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label={PLACEMENT_GROUP_INFO[g].label}
                      className="size-4 accent-(--m-blue)"
                      checked={selected > 0}
                      ref={(el) => {
                        if (el) el.indeterminate = selected > 0 && selected < items.filter((p) => available(p.id)).length;
                      }}
                      onChange={(e) => setPositions(e.target.checked ? Array.from(new Set([...value.positions, ...items.filter((p) => available(p.id)).map((p) => p.id)])) : value.positions.filter((p) => PLACEMENTS[p].group !== g))}
                    />
                    <button type="button" className="flex flex-1 items-center justify-between text-left" onClick={() => setOpen((o) => ({ ...o, [g]: !o[g] }))}>
                      <span>
                        <span className="text-[13px] font-semibold">{PLACEMENT_GROUP_INFO[g].label}</span>
                        <span className="ml-2 text-[12px] text-(--m-ink-3)">{selected}/{items.length}</span>
                        <span className="block text-[12px] text-(--m-ink-3)">{PLACEMENT_GROUP_INFO[g].description}</span>
                      </span>
                      {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                    </button>
                  </div>
                  {isOpen && (
                    <div className="space-y-2 px-9 pb-3">
                      {items.map((p) => {
                        const ok = available(p.id);
                        const accountExcluded = accountExclusions.includes(p.id);
                        const objectiveExcluded = !accountExcluded && objectiveExclusions.includes(p.id);
                        return (
                          <MCheckbox
                            key={p.id}
                            checked={value.positions.includes(p.id)}
                            disabled={!ok}
                            onChange={(v) => setPositions(v ? [...value.positions, p.id] : value.positions.filter((x) => x !== p.id))}
                            label={
                              <span className="flex flex-wrap items-center gap-1.5">
                                {p.label}
                                <span className="text-[11px] text-(--m-ink-3)">{p.aspectRatio}</span>
                                {p.videoOnly && <MBadge>Video only</MBadge>}
                                {!p.supportsVideo && <MBadge>Image only</MBadge>}
                                {accountExcluded && <MBadge tone="yellow">Excluded at account level</MBadge>}
                                {objectiveExcluded && <MBadge tone="yellow">Excluded for {objectiveLabel}</MBadge>}
                              </span>
                            }
                            description={!ok ? "Not available for your campaign objective." : p.id === "messenger:sponsored_messages" ? "Only reaches people who already have a conversation with your business." : undefined}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[12px] text-(--m-ink-3)">{value.positions.length} placements selected. Choosing fewer placements can increase costs and limit delivery.</p>
        </div>
      )}
    </div>
  );
}

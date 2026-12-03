"use client";
// OWNER: meta ui-create. Ad set "Audience" section, mirroring Ads Manager late 2026:
//  - Advantage+ audience (default on): "Audience controls" are hard limits (locations, minimum age up to
//    25, excluded custom audiences, languages); "Audience suggestion" fields are soft signals
//    (custom audiences, age range, gender, detailed targeting). https://www.facebook.com/business/help/273363992030744
//  - "Switch to original audience options": classic targeting with relaxation toggles (Advantage
//    detailed targeting, forced on for conversion goals; Advantage custom audience; Advantage lookalike).
//  - Detailed targeting exclusions were removed in 2025; "Define further" (narrowing) remains.
//  - Only "People living in or recently in this location" is offered for most advertisers.
//  - Special ad categories lock age/gender and limit locations/targeting, and custom or lookalike audience
//    exclusions aren't available (spec/special-ad-categories.ts; Help Center 2220749868045706).

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, MapPin, Plus, Search, Sparkles, Users, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun } from "@/lib/meta/create/hooks";
import { errorFor, type FieldErrorMap } from "@/lib/meta/create/errors";
import { audienceExclusionsAllowed, restrictsTargeting } from "@/lib/meta/create/special-categories";
import {
  ADVANTAGE_AUDIENCE,
  DETAILED_TARGETING_OPTIONS,
  META_LANGUAGES,
  RADIUS_LIMITS,
  RESTRICTED_CATEGORY_RULES,
  SPECIAL_AD_CATEGORY_MESSAGES,
  formatAudienceRange,
  searchDetailedTargeting,
  searchLocations,
  type DetailedTargetingOption,
  type MetaAudienceTargeting,
  type MetaDetailedTargetingItem,
  type MetaGeoLocation,
  type MetaLocationOption,
  type MetaSpecialAdCategory,
} from "@/lib/meta/create/engine";
import { InfoTip, MBadge, MBanner, MButton, MDialog, MField, MInput, MSelect, MTextInput, MToggle } from "../ui/primitives";

const AGES = Array.from({ length: 48 }, (_, i) => 18 + i);
const ageLabel = (a: number) => (a >= 65 ? "65+" : String(a));

function toGeo(o: MetaLocationOption): MetaGeoLocation {
  const radius = o.type === "city" ? 25 : null;
  return { key: o.key, name: o.name, type: o.type, countryCode: o.countryCode, radius, radiusUnit: radius ? "mile" : null };
}

function LocationPicker({ value, onChange, restricted, error }: { value: MetaAudienceTargeting["locations"]; onChange: (v: MetaAudienceTargeting["locations"]) => void; restricted: boolean; error?: string | null }) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"include" | "exclude">("include");
  const results = useMemo(() => {
    const r: MetaGeoLocation[] = searchLocations(q, 12).map(toGeo);
    const zip = q.trim().match(/^\d{5}$/);
    if (zip) r.unshift({ key: `zip:${zip[0]}`, name: `${zip[0]}, United States`, type: "zip", countryCode: "US", radius: null, radiusUnit: null });
    return r;
  }, [q]);
  const add = (g: MetaGeoLocation) => {
    if (restricted && g.type === "zip") return;
    const list = mode === "include" ? value.include : value.exclude;
    if (list.some((l) => l.key === g.key)) return;
    const geo = restricted && g.type === "city" ? { ...g, radius: Math.max(g.radius ?? 0, RESTRICTED_CATEGORY_RULES.minRadiusMiles) } : g;
    onChange(mode === "include" ? { ...value, include: [...value.include, geo] } : { ...value, exclude: [...value.exclude, geo] });
    setQ("");
  };
  const row = (l: MetaGeoLocation, kind: "include" | "exclude") => (
    <li key={kind + l.key} className="flex flex-wrap items-center gap-2 rounded-md bg-(--m-card-2) px-2.5 py-1.5 text-[13px]">
      <MapPin className={cn("size-3.5", kind === "include" ? "text-(--m-green)" : "text-(--m-red)")} aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {kind === "exclude" && <span className="mr-1 font-semibold text-(--m-red)">Excluded:</span>}
        {l.name}
        <span className="ml-1.5 text-[12px] text-(--m-ink-3) capitalize">{l.type === "region" ? "Region" : l.type}</span>
      </span>
      {(l.type === "city" || l.type === "pin") && (
        <span className="flex items-center gap-1">
          <span className="text-[12px] text-(--m-ink-3)">+</span>
          <select
            aria-label="Radius"
            className="h-7 rounded border border-(--m-rule) bg-(--m-card) px-1 text-[12px]"
            value={l.radius ?? ""}
            onChange={(e) => {
              const radius = Number(e.target.value);
              const upd = (arr: MetaGeoLocation[]) => arr.map((x) => (x.key === l.key ? { ...x, radius, radiusUnit: x.radiusUnit ?? "mile" } : x));
              onChange(kind === "include" ? { ...value, include: upd(value.include) } : { ...value, exclude: upd(value.exclude) });
            }}
          >
            {Array.from({ length: l.radiusUnit === "kilometer" ? RADIUS_LIMITS.maxKm : RADIUS_LIMITS.maxMiles }, (_, i) => i + 1)
              .filter((n) => !restricted || n >= (l.radiusUnit === "kilometer" ? RESTRICTED_CATEGORY_RULES.minRadiusKm : RESTRICTED_CATEGORY_RULES.minRadiusMiles))
              .map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
          </select>
          <select
            aria-label="Radius unit"
            className="h-7 rounded border border-(--m-rule) bg-(--m-card) px-1 text-[12px]"
            value={l.radiusUnit ?? "mile"}
            onChange={(e) => {
              const unit = e.target.value as "mile" | "kilometer";
              const upd = (arr: MetaGeoLocation[]) => arr.map((x) => (x.key === l.key ? { ...x, radiusUnit: unit, radius: Math.min(x.radius ?? 10, unit === "mile" ? RADIUS_LIMITS.maxMiles : RADIUS_LIMITS.maxKm) } : x));
              onChange(kind === "include" ? { ...value, include: upd(value.include) } : { ...value, exclude: upd(value.exclude) });
            }}
          >
            <option value="mile">mi</option>
            <option value="kilometer">km</option>
          </select>
        </span>
      )}
      <button type="button" aria-label={`Remove ${l.name}`} className="rounded p-0.5 text-(--m-ink-3) hover:bg-(--m-card) hover:text-(--m-ink)" onClick={() => onChange(kind === "include" ? { ...value, include: value.include.filter((x) => x.key !== l.key) } : { ...value, exclude: value.exclude.filter((x) => x.key !== l.key) })}>
        <X className="size-3.5" />
      </button>
    </li>
  );
  return (
    <MField label="Locations" error={error} info="Reach people living in or recently in a location. Add countries, regions, cities (with a radius) or ZIP codes.">
      <div className="space-y-2">
        <p className="text-[12px] text-(--m-ink-2)">
          People living in or recently in this location <InfoTip text="People whose current city or home is in this location, and people who were recently there based on their device. Since 2025 Ads Manager offers only this option for most advertisers." />
        </p>
        {(value.include.length > 0 || value.exclude.length > 0) && (
          <ul className="space-y-1">
            {value.include.map((l) => row(l, "include"))}
            {value.exclude.map((l) => row(l, "exclude"))}
          </ul>
        )}
        <div className="relative flex gap-2">
          {!restricted && (
            <MSelect
              aria-label="Include or exclude"
              className="w-28"
              value={mode}
              onChange={(e) => setMode(e.target.value as "include" | "exclude")}
              options={[
                { value: "include", label: "Include" },
                { value: "exclude", label: "Exclude" },
              ]}
            />
          )}
          <div className="relative flex-1">
            <MInput prefix={<Search className="size-4" />} placeholder="Search locations" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search locations" />
            {q && (
              <ul className="absolute inset-x-0 top-10 z-30 max-h-64 overflow-y-auto rounded-md border border-(--m-rule) bg-(--m-card) py-1 shadow-lg">
                {results.length === 0 && <li className="px-3 py-2 text-[13px] text-(--m-ink-3)">No locations found. Try a country, state, city or 5-digit ZIP code.</li>}
                {results.map((r) => (
                  <li key={r.key}>
                    <button type="button" disabled={restricted && r.type === "zip"} onClick={() => add(r)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-(--m-hover) disabled:opacity-40">
                      <span>{r.name}</span>
                      <span className="text-[12px] text-(--m-ink-3) capitalize">{r.type === "region" ? "Region" : r.type === "zip" ? "ZIP code" : r.type}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {restricted && <p className="text-[12px] text-(--m-ink-3)">{SPECIAL_AD_CATEGORY_MESSAGES.radiusTooSmall} {SPECIAL_AD_CATEGORY_MESSAGES.zipNotAllowed}</p>}
      </div>
    </MField>
  );
}

function sizeRange(n: number) {
  return formatAudienceRange(Math.round(n * 0.85), Math.round(n * 1.15));
}

function DetailedTargetingPicker({ groups, onChange, specialAdCategory, label = "Detailed targeting" }: { groups: MetaDetailedTargetingItem[][]; onChange: (g: MetaDetailedTargetingItem[][]) => void; specialAdCategory: boolean; label?: string }) {
  const [q, setQ] = useState("");
  const [browse, setBrowse] = useState(false);
  const [activeGroup, setActiveGroup] = useState(0);
  const g = groups.length ? groups : [[]];
  const results = q ? searchDetailedTargeting(q, { specialAdCategory, limit: 20 }) : [];
  const tree = useMemo(() => {
    const t: Record<string, Record<string, DetailedTargetingOption[]>> = {};
    for (const o of DETAILED_TARGETING_OPTIONS) {
      if (specialAdCategory && !o.allowedInSpecialAdCategories) continue;
      const top = o.path[0] ?? "Other";
      const sub = o.path[1] ?? "";
      ((t[top] ??= {})[sub] ??= []).push(o);
    }
    return t;
  }, [specialAdCategory]);
  const [openTop, setOpenTop] = useState<string | null>(null);
  const add = (o: DetailedTargetingOption) => {
    const idx = Math.min(activeGroup, g.length - 1);
    if (g[idx]!.some((x) => x.id === o.id)) return;
    onChange(g.map((grp, i) => (i === idx ? [...grp, { id: o.id, name: o.name, type: o.type }] : grp)));
  };
  const remove = (gi: number, id: string) => {
    const next = g.map((grp, i) => (i === gi ? grp.filter((x) => x.id !== id) : grp)).filter((grp, i) => grp.length > 0 || i === 0);
    onChange(next.length === 1 && next[0]!.length === 0 ? [] : next);
    setActiveGroup(0);
  };
  const option = (o: DetailedTargetingOption) => (
    <li key={o.id}>
      <button type="button" onClick={() => add(o)} className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-[13px] hover:bg-(--m-hover)">
        <span className="min-w-0">
          <span className="block font-medium">{o.name}</span>
          <span className="block truncate text-[11px] text-(--m-ink-3)">{o.path.join(" > ")}</span>
        </span>
        <span className="shrink-0 text-[11px] text-(--m-ink-3)">Size: {sizeRange(o.sizeUS)}</span>
      </button>
    </li>
  );
  return (
    <MField label={label} info="Include people who match at least one of the interests, demographics or behaviors in a box. Use 'Define further' to require people to also match another box.">
      <div className="space-y-2">
        {g.map((grp, gi) => (
          <div key={gi} className={cn("rounded-md border p-2", activeGroup === gi ? "border-(--m-blue)" : "border-(--m-rule)")} onClick={() => setActiveGroup(gi)}>
            <p className="mb-1.5 text-[12px] font-semibold text-(--m-ink-2)">{gi === 0 ? "Include people who match" : "and must also match"}</p>
            {grp.length === 0 ? (
              <p className="text-[12px] text-(--m-ink-3)">Add demographics, interests or behaviors</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {grp.map((it) => (
                  <span key={it.id} className="inline-flex items-center gap-1 rounded-full bg-(--m-blue-soft) py-0.5 pr-1 pl-2.5 text-[12px] text-(--m-sel-ink)">
                    {it.name}
                    <span className="text-[10px] text-(--m-ink-3) capitalize">{it.type}</span>
                    <button type="button" aria-label={`Remove ${it.name}`} onClick={() => remove(gi, it.id)} className="rounded-full p-0.5 hover:bg-(--m-card)">
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="relative flex gap-2">
          <div className="relative flex-1">
            <MInput prefix={<Search className="size-4" />} placeholder="Add demographics, interests or behaviors" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search detailed targeting" />
            {q && (
              <ul className="absolute inset-x-0 top-10 z-30 max-h-72 overflow-y-auto rounded-md border border-(--m-rule) bg-(--m-card) py-1 shadow-lg">
                {results.length === 0 && <li className="px-3 py-2 text-[13px] text-(--m-ink-3)">No results.{specialAdCategory ? " Some options aren't available for special ad categories." : ""}</li>}
                {results.map(option)}
              </ul>
            )}
          </div>
          <MButton variant="outline" onClick={() => setBrowse((b) => !b)}>
            Browse
          </MButton>
        </div>
        {browse && (
          <div className="max-h-80 overflow-y-auto rounded-md border border-(--m-rule)">
            {Object.entries(tree).map(([top, subs]) => (
              <div key={top} className="border-b border-(--m-rule-2) last:border-0">
                <button type="button" onClick={() => setOpenTop(openTop === top ? null : top)} className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[13px] font-semibold hover:bg-(--m-card-2)">
                  {openTop === top ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  {top}
                </button>
                {openTop === top &&
                  Object.entries(subs).map(([sub, items]) => (
                    <div key={sub} className="pl-4">
                      {sub && <p className="px-3 pt-1 text-[12px] font-semibold text-(--m-ink-2)">{sub}</p>}
                      <ul>{items.map(option)}</ul>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {g[g.length - 1]!.length > 0 && (
            <MButton size="sm" variant="link" icon={<Plus className="size-4" />} onClick={() => { onChange([...g, []]); setActiveGroup(g.length); }}>
              Define further
            </MButton>
          )}
          <span className="text-[12px] text-(--m-ink-3)">Detailed targeting exclusions are no longer available. Use custom audience exclusions instead.</span>
        </div>
      </div>
    </MField>
  );
}

function CustomAudiencePicker({ accountId, ids, onChange, label, restricted, info, exclude, locked, error }: { accountId: string; ids: string[]; onChange: (ids: string[]) => void; label: string; restricted: boolean; info?: string; exclude?: boolean; /** Special ad categories: adding audiences here isn't available (existing ones can only be removed). */ locked?: string | null; error?: string | null }) {
  const state = useSimState();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const all = useMemo(() => Object.values(state?.meta.customAudiences ?? {}).filter((a) => a.accountId === accountId && a.status !== "deleted"), [state, accountId]);
  const list = all.filter((a) => !ids.includes(a.id) && a.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <MField label={label} info={info} error={error}>
      <div className="space-y-1.5">
        {locked && <p className="text-[12px] text-(--m-ink-3)">{locked}</p>}
        {ids.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {ids.map((id) => {
              const a = state?.meta.customAudiences[id];
              return (
                <span key={id} className={cn("inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-[12px]", exclude ? "bg-(--m-red-soft) text-(--m-red)" : "bg-(--m-blue-soft) text-(--m-sel-ink)")}>
                  {a?.name ?? id}
                  {a && a.status !== "ready" && <span className="text-[10px] text-(--m-yellow)">({a.status === "populating" ? "Populating" : a.status === "too_small" ? "Too small" : a.status})</span>}
                  <button type="button" aria-label="Remove" onClick={() => onChange(ids.filter((x) => x !== id))} className="rounded-full p-0.5 hover:bg-(--m-card)">
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
        {!locked && <div className="relative">
          <MInput prefix={<Users className="size-4" />} placeholder="Search existing audiences" value={q} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => setQ(e.target.value)} aria-label={label} />
          {open && (
            <ul className="absolute inset-x-0 top-10 z-30 max-h-60 overflow-y-auto rounded-md border border-(--m-rule) bg-(--m-card) py-1 shadow-lg">
              {list.length === 0 && <li className="px-3 py-2 text-[13px] text-(--m-ink-3)">{all.length === 0 ? "You don't have any custom audiences yet. Create one in Audiences." : "No matching audiences."}</li>}
              {list.map((a) => {
                const blocked = restricted && a.type === "lookalike";
                return (
                  <li key={a.id}>
                    <button type="button" disabled={blocked} onMouseDown={(e) => e.preventDefault()} onClick={() => onChange([...ids, a.id])} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-(--m-hover) disabled:opacity-40">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.name}</span>
                        <span className="text-[11px] text-(--m-ink-3)">{a.type === "lookalike" ? "Lookalike audience" : "Custom audience"} · {a.size ? formatAudienceRange(a.size.lower, a.size.upper) : a.status === "populating" ? "Populating" : "Size unavailable"}</span>
                      </span>
                      {blocked && <span className="text-[11px] text-(--m-yellow)">Not available</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>}
      </div>
    </MField>
  );
}

function LanguagePicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <MField label="Languages" optional info="Only show ads to people who use these languages. Leave empty unless the language you're targeting isn't common in your locations.">
      <div className="space-y-1.5">
        {value.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {value.map((k) => (
              <span key={k} className="inline-flex items-center gap-1 rounded-full bg-(--m-rule-2) py-0.5 pr-1 pl-2.5 text-[12px]">
                {META_LANGUAGES.find((l) => l.key === k)?.name ?? k}
                <button type="button" aria-label="Remove language" onClick={() => onChange(value.filter((x) => x !== k))} className="rounded-full p-0.5 hover:bg-(--m-card)">
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <MSelect
          aria-label="Add a language"
          value=""
          placeholder="All languages"
          onChange={(e) => e.target.value && onChange([...value, Number(e.target.value)])}
          options={META_LANGUAGES.filter((l) => !value.includes(l.key)).map((l) => ({ value: String(l.key), label: l.name }))}
        />
      </div>
    </MField>
  );
}

function AgeRange({ min, max, onChange, disabled, error }: { min: number; max: number; onChange: (min: number, max: number) => void; disabled?: boolean; error?: string | null }) {
  return (
    <MField label="Age" error={error}>
      <div className="flex items-center gap-2">
        <MSelect aria-label="Minimum age" className="w-24" disabled={disabled} value={String(min)} onChange={(e) => onChange(Number(e.target.value), Math.max(Number(e.target.value), max))} options={AGES.map((a) => ({ value: String(a), label: ageLabel(a) }))} />
        <span className="text-(--m-ink-3)">-</span>
        <MSelect aria-label="Maximum age" className="w-24" disabled={disabled} value={String(max)} onChange={(e) => onChange(Math.min(min, Number(e.target.value)), Number(e.target.value))} options={AGES.map((a) => ({ value: String(a), label: ageLabel(a) }))} />
      </div>
    </MField>
  );
}

function GenderPicker({ value, onChange, disabled }: { value: MetaAudienceTargeting["gender"]; onChange: (g: MetaAudienceTargeting["gender"]) => void; disabled?: boolean }) {
  return (
    <MField label="Gender">
      <div className="inline-flex overflow-hidden rounded-md border border-(--m-rule)">
        {(["all", "men", "women"] as const).map((g) => (
          <button key={g} type="button" disabled={disabled} onClick={() => onChange(g)} aria-pressed={value === g} className={cn("h-8 px-4 text-[13px] font-semibold capitalize disabled:cursor-not-allowed disabled:opacity-60", value === g ? "bg-(--m-blue-soft) text-(--m-sel-ink)" : "bg-(--m-card) text-(--m-ink-2) hover:bg-(--m-hover)", g !== "all" && "border-l border-(--m-rule)")}>
            {g === "all" ? "All genders" : g}
          </button>
        ))}
      </div>
    </MField>
  );
}

export function AudienceEditor({
  accountId,
  audience,
  onChange,
  errors,
  specialAdCategories,
  conversionGoal,
  advantagePlusSetup,
  embedded,
}: {
  /** Saved audience dialog: hide saved-audience actions and the Advantage+ switch. */
  embedded?: boolean;
  accountId: string;
  audience: MetaAudienceTargeting;
  onChange: (a: MetaAudienceTargeting) => void;
  errors: FieldErrorMap;
  specialAdCategories: MetaSpecialAdCategory[];
  conversionGoal: boolean;
  advantagePlusSetup: boolean;
}) {
  const state = useSimState();
  const run = useMetaRun();
  const restricted = restrictsTargeting(specialAdCategories);
  const exclusionLock = audienceExclusionsAllowed(specialAdCategories) ? null : SPECIAL_AD_CATEGORY_MESSAGES.audienceExclusionsNotAllowed;
  const exclErr = errorFor(errors, "audience.excludedCustomAudienceIds");
  const a = audience;
  const set = (c: Partial<MetaAudienceTargeting>) => onChange({ ...a, ...c, savedAudienceId: c.savedAudienceId !== undefined ? c.savedAudienceId : a.savedAudienceId });
  const [suggestOpen, setSuggestOpen] = useState(a.customAudienceIds.length > 0 || a.detailedTargeting.length > 0 || a.ageMin !== 18 || a.ageMax !== 65 || a.gender !== "all");
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const saved = useMemo(() => Object.values(state?.meta.savedAudiences ?? {}).filter((s) => s.accountId === accountId), [state, accountId]);
  const locErr = errorFor(errors, "audience.locations");
  const ageErr = errorFor(errors, "audience.ageMin") ?? errorFor(errors, "audience.ageMax");

  const savedPicker = !embedded && !restricted && saved.length > 0 && (
    <MSelect
      aria-label="Use saved audience"
      className="w-56"
      value={a.savedAudienceId ?? ""}
      placeholder="Use saved audience"
      onChange={(e) => {
        const s = state?.meta.savedAudiences[e.target.value];
        if (s) onChange({ ...s.targeting, advantageAudience: false, savedAudienceId: s.id });
      }}
      options={saved.map((s) => ({ value: s.id, label: s.name }))}
    />
  );

  if (a.advantageAudience) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-md bg-(--m-sel) px-3 py-2.5">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-(--m-blue)" aria-hidden />
          <div className="text-[13px] leading-5">
            <p className="font-semibold">{ADVANTAGE_AUDIENCE.label}</p>
            <p className="text-(--m-ink-2)">{ADVANTAGE_AUDIENCE.description}</p>
          </div>
        </div>
        <div className="space-y-4 rounded-md border border-(--m-rule) p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold">
            Audience controls <InfoTip text="Set criteria as limits for your audience. Your ads won't be shown to people outside these controls." />
          </p>
          <LocationPicker value={a.locations} onChange={(locations) => set({ locations })} restricted={restricted} error={locErr} />
          <MField label="Minimum age" error={errorFor(errors, "audience.minAgeControl")} info="With Advantage+ audience you can set a minimum age control of up to 25. If you need a higher minimum age, switch to original audience options.">
            <MSelect aria-label="Minimum age" className="w-28" disabled={restricted} value={String(a.minAgeControl)} onChange={(e) => set({ minAgeControl: Number(e.target.value) })} options={Array.from({ length: 8 }, (_, i) => ({ value: String(18 + i), label: String(18 + i) }))} />
          </MField>
          <CustomAudiencePicker accountId={accountId} ids={a.excludedCustomAudienceIds} onChange={(ids) => set({ excludedCustomAudienceIds: ids })} label="Exclude these custom audiences" restricted={restricted} exclude locked={exclusionLock} error={exclErr} />
          <LanguagePicker value={a.languages} onChange={(languages) => set({ languages })} />
        </div>
        <div className="rounded-md border border-(--m-rule) p-3">
          <button type="button" onClick={() => setSuggestOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
            <span className="flex items-center gap-1.5 text-[13px] font-bold">
              Audience suggestion <span className="font-normal text-(--m-ink-3)">· Optional</span>
              <InfoTip text="We'll prioritize audiences matching this profile before searching more widely. Suggestions guide delivery but aren't limits." />
            </span>
            {suggestOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          {suggestOpen && (
            <div className="mt-3 space-y-4">
              <CustomAudiencePicker accountId={accountId} ids={a.customAudienceIds} onChange={(ids) => set({ customAudienceIds: ids })} label="Custom audiences" restricted={restricted} />
              {restricted ? <MBanner tone="info">{SPECIAL_AD_CATEGORY_MESSAGES.ageLocked}</MBanner> : <AgeRange min={a.ageMin} max={a.ageMax} onChange={(ageMin, ageMax) => set({ ageMin, ageMax })} error={ageErr} />}
              {!restricted && <GenderPicker value={a.gender} onChange={(gender) => set({ gender })} />}
              <DetailedTargetingPicker groups={a.detailedTargeting.slice(0, 1)} onChange={(g) => set({ detailedTargeting: g.slice(0, 1) })} specialAdCategory={restricted} />
            </div>
          )}
        </div>
        {!advantagePlusSetup && (
          <MButton variant="link" onClick={() => setConfirmSwitch(true)}>
            {ADVANTAGE_AUDIENCE.switchToOriginalLabel}
          </MButton>
        )}
        {advantagePlusSetup && <p className="text-[12px] text-(--m-ink-3)">Advantage+ audience stays on while your campaign uses the Advantage+ setup. Turn off Advantage+ campaign setup to use original audience options.</p>}
        <MDialog
          open={confirmSwitch}
          onClose={() => setConfirmSwitch(false)}
          title="Switch to original audience options?"
          width="max-w-md"
          footer={
            <>
              <MButton onClick={() => setConfirmSwitch(false)}>Cancel</MButton>
              <MButton
                variant="primary"
                onClick={() => {
                  set({ advantageAudience: false, advantageDetailedTargeting: conversionGoal || a.advantageDetailedTargeting });
                  setConfirmSwitch(false);
                }}
              >
                Switch
              </MButton>
            </>
          }
        >
          <p className="text-[13px] leading-5 text-(--m-ink-2)">Your audience suggestions become targeting limits. Advantage+ audience usually gets better performance because it can reach people beyond your suggestions. You can switch back at any time.</p>
        </MDialog>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MBadge tone="gray">Original audience options</MBadge>
        <div className="flex items-center gap-2">
          {savedPicker}
          {!restricted && !embedded && (
            <MButton size="sm" variant="outline" onClick={() => setSaveOpen(true)}>
              Save audience
            </MButton>
          )}
        </div>
      </div>
      <CustomAudiencePicker accountId={accountId} ids={a.customAudienceIds} onChange={(ids) => set({ customAudienceIds: ids, savedAudienceId: null })} label="Custom audiences" restricted={restricted} info="Include people from your custom or lookalike audiences." />
      <CustomAudiencePicker accountId={accountId} ids={a.excludedCustomAudienceIds} onChange={(ids) => set({ excludedCustomAudienceIds: ids, savedAudienceId: null })} label="Exclude" restricted={restricted} exclude locked={exclusionLock} error={exclErr} />
      <LocationPicker value={a.locations} onChange={(locations) => set({ locations, savedAudienceId: null })} restricted={restricted} error={locErr} />
      {restricted ? (
        <MBanner tone="info" title="Age and gender are set for you">
          {SPECIAL_AD_CATEGORY_MESSAGES.ageLocked}
        </MBanner>
      ) : (
        <div className="flex flex-wrap gap-6">
          <AgeRange min={a.ageMin} max={a.ageMax} onChange={(ageMin, ageMax) => set({ ageMin, ageMax, savedAudienceId: null })} error={ageErr} />
          <GenderPicker value={a.gender} onChange={(gender) => set({ gender, savedAudienceId: null })} />
        </div>
      )}
      <DetailedTargetingPicker groups={a.detailedTargeting} onChange={(g) => set({ detailedTargeting: g, savedAudienceId: null })} specialAdCategory={restricted} />
      <LanguagePicker value={a.languages} onChange={(languages) => set({ languages, savedAudienceId: null })} />
      <div className="space-y-2 rounded-md bg-(--m-card-2) p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">Advantage detailed targeting</p>
            <p className="text-[12px] leading-4 text-(--m-ink-3)">Reach a broader audience than your detailed targeting selections if it&apos;s likely to improve performance.{conversionGoal ? " Always on for your performance goal." : ""}</p>
          </div>
          <MToggle checked={conversionGoal || a.advantageDetailedTargeting} disabled={conversionGoal} onChange={(v) => set({ advantageDetailedTargeting: v })} label="Advantage detailed targeting" />
        </div>
        {a.customAudienceIds.length > 0 && (
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold">Advantage custom audience</p>
              <p className="text-[12px] leading-4 text-(--m-ink-3)">Reach people beyond your custom audiences if it&apos;s likely to improve performance.</p>
            </div>
            <MToggle checked={a.advantageCustomAudience} onChange={(v) => set({ advantageCustomAudience: v })} label="Advantage custom audience" />
          </div>
        )}
        {!restricted && a.customAudienceIds.some((id) => state?.meta.customAudiences[id]?.type === "lookalike") && (
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold">Advantage lookalike</p>
              <p className="text-[12px] leading-4 text-(--m-ink-3)">Reach people beyond your lookalike audiences if it&apos;s likely to improve performance.</p>
            </div>
            <MToggle checked={a.advantageLookalike} onChange={(v) => set({ advantageLookalike: v })} label="Advantage lookalike" />
          </div>
        )}
      </div>
      {!embedded && (
        <MButton variant="link" onClick={() => set({ advantageAudience: true })} icon={<Sparkles className="size-4" />}>
          Switch to Advantage+ audience
        </MButton>
      )}
      <MDialog
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="Save audience"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setSaveOpen(false)}>Cancel</MButton>
            <MButton
              variant="primary"
              disabled={!saveName.trim()}
              onClick={async () => {
                const r = await run<{ id: string }>({ type: "meta.savedAudience.create", payload: { accountId, name: saveName.trim(), targeting: { ...a, advantageAudience: false, savedAudienceId: null } } }, { success: "Audience saved", surface: "meta.audience.save" });
                if (r.ok) {
                  setSaveOpen(false);
                  setSaveName("");
                  if (r.data?.id) set({ savedAudienceId: r.data.id });
                }
              }}
            >
              Save
            </MButton>
          </>
        }
      >
        <MField label="Audience name">
          <MTextInput value={saveName} onCommit={setSaveName} debounceMs={0} placeholder="Name your audience" />
        </MField>
        <p className="mt-2 text-[12px] text-(--m-ink-3)">Saved audiences store these original audience options so you can reuse them in other ad sets. Edits to this ad set won&apos;t update the saved audience.</p>
      </MDialog>
    </div>
  );
}

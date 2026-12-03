"use client";
// Responsive search ad editor: final URL, display paths, 3–15 headlines (≤30) and 2–4 descriptions (≤90) with pins,
// ideas from the website, editorial warnings, live Ad Strength (sim model in model.ts rsaAdStrength) and a live
// preview that rotates combinations like Google's. Sources: https://support.google.com/google-ads/answer/7684791 ,
// https://support.google.com/google-ads/answer/9921843 (Ad Strength). Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Monitor, Pin, PinOff, Plus, Smartphone, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { AdStrengthMeter, GBanner, GChip, GField, GIconButton, GInput, GTextField, GButton } from "@/components/google/create/ui";
import { RSA_LIMITS, rsaAdStrength, type Brand, type RsaDescriptionPin, type RsaHeadlinePin } from "@/components/google/create/lib/engine";
import { editorialIssues, previewCombination, renderDynamic } from "@/components/google/create/lib/rsa";
import type { RsaDraft } from "@/components/google/create/lib/wizard";
import { displayUrl } from "@/components/google/create/lib/format";
import { SearchAdPreview } from "./previews";

const H_PINS: Array<{ id: RsaHeadlinePin | null; label: string }> = [
  { id: null, label: "Unpinned" },
  { id: "HEADLINE_1", label: "Show only in position 1" },
  { id: "HEADLINE_2", label: "Show only in position 2" },
  { id: "HEADLINE_3", label: "Show only in position 3" },
];
const D_PINS: Array<{ id: RsaDescriptionPin | null; label: string }> = [
  { id: null, label: "Unpinned" },
  { id: "DESCRIPTION_1", label: "Show only in position 1" },
  { id: "DESCRIPTION_2", label: "Show only in position 2" },
];

/** Headline ideas: brand copy + keyword-based ideas (title case, ≤30 chars). */
export function headlineIdeas(brand: Brand | null, keywords: string[]): string[] {
  const out = new Set<string>();
  for (const h of brand?.creatives?.headlines ?? []) if (!h.policyRisk && h.text.length <= 30) out.add(h.text);
  const tc = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
  for (const k of keywords.slice(0, 6)) {
    const t = tc(k);
    if (t.length <= 30) out.add(t);
    if (`${t} | ${brand?.name ?? ""}`.length <= 30 && brand) out.add(`${t} | ${brand.name}`);
  }
  if (brand) {
    if (brand.name.length <= 30) out.add(brand.name);
    if (`${brand.name} Official Site`.length <= 30) out.add(`${brand.name} Official Site`);
    const tag = brand.identity?.tagline;
    if (tag && tag.length <= 30) out.add(tag);
  }
  return [...out];
}

export function descriptionIdeas(brand: Brand | null): string[] {
  const out = new Set<string>();
  for (const d of brand?.creatives?.descriptions ?? []) if (!d.policyRisk && d.text.length <= 90) out.add(d.text);
  for (const p of brand?.creatives?.primaryTexts ?? []) if (!p.policyRisk && p.text.length <= 90) out.add(p.text);
  return [...out];
}

export function RsaEditor({ value, onChange, keywords, brand, errors = {}, businessName, sitelinks, callouts, finalUrlExpansion, compact }: {
  value: RsaDraft;
  onChange(v: RsaDraft): void;
  keywords: string[];
  brand: Brand | null;
  /** Errors keyed by RSA-relative paths ("headlines.3.text", "finalUrl"). */
  errors?: Record<string, string>;
  businessName?: string;
  sitelinks?: Array<{ linkText: string; description1?: string | null }>;
  callouts?: string[];
  /** AI Max Final URL expansion ignores pins. */
  finalUrlExpansion?: boolean;
  compact?: boolean;
}) {
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [seed, setSeed] = useState(0);
  const strength = useMemo(() => rsaAdStrength(value, keywords), [value, keywords]);
  const preview = previewCombination(value.headlines, value.descriptions, seed);
  const pins = value.headlines.filter((h) => h.pinnedField).length + value.descriptions.filter((d) => d.pinnedField).length;
  const hIdeas = headlineIdeas(brand, keywords).filter((i) => !value.headlines.some((h) => h.text.trim().toLowerCase() === i.toLowerCase()));
  const dIdeas = descriptionIdeas(brand).filter((i) => !value.descriptions.some((h) => h.text.trim().toLowerCase() === i.toLowerCase()));
  const set = (patch: Partial<RsaDraft>) => onChange({ ...value, ...patch });
  const addIdea = (kind: "headlines" | "descriptions", text: string) => {
    const list = value[kind] as Array<{ text: string; pinnedField: string | null }>;
    const empty = list.findIndex((x) => !x.text.trim());
    const max = kind === "headlines" ? RSA_LIMITS.headlines.max : RSA_LIMITS.descriptions.max;
    if (empty >= 0) set({ [kind]: list.map((x, i) => (i === empty ? { ...x, text } : x)) } as Partial<RsaDraft>);
    else if (list.length < max) set({ [kind]: [...list, { text, pinnedField: null }] } as Partial<RsaDraft>);
  };
  return (
    <div className={cn("grid gap-6", compact ? "grid-cols-1" : "lg:grid-cols-[minmax(0,1fr)_380px]")}>
      <div className="space-y-5">
        <GTextField label="Final URL" value={value.finalUrl} onChange={(v) => set({ finalUrl: v })} placeholder="https://www.example.com" error={errors.finalUrl} hint="The page people reach when they click your ad" />
        <GField label="Display path" hint="The display path is the part of the URL shown in your ad" error={errors.path1 ?? errors.path2}>
          <div className="flex flex-wrap items-center gap-2 text-sm text-(--g-text-2)">
            <span className="truncate">{value.finalUrl ? displayUrl(value.finalUrl).split("/")[0] : "www.example.com"}</span>/
            <GInput className="w-36" value={value.path1} onChange={(e) => set({ path1: e.target.value })} maxLength={30} error={errors.path1} aria-label="Path 1" />
            <span className="text-xs tabular-nums">{value.path1.length}/15</span>/
            <GInput className="w-36" value={value.path2} onChange={(e) => set({ path2: e.target.value })} maxLength={30} error={errors.path2} aria-label="Path 2" />
            <span className="text-xs tabular-nums">{value.path2.length}/15</span>
          </div>
        </GField>

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <p className="text-sm font-medium text-(--g-text)">Headlines</p>
            <p className="text-xs text-(--g-text-2)">
              {value.headlines.filter((h) => h.text.trim()).length}/{RSA_LIMITS.headlines.max}
            </p>
          </div>
          {errors.headlines && <p className="mb-2 text-xs text-(--g-red)">{errors.headlines}</p>}
          <div className="space-y-2">
            {value.headlines.map((h, i) => (
              <AssetRow
                key={i}
                text={h.text}
                pinned={h.pinnedField}
                pins={H_PINS}
                max={RSA_LIMITS.headlines.maxChars}
                error={errors[`headlines.${i}.text`] ?? editorialIssues(h.text, "headline")[0]?.message ?? null}
                onText={(t) => set({ headlines: value.headlines.map((x, j) => (j === i ? { ...x, text: t } : x)) })}
                onPin={(p) => set({ headlines: value.headlines.map((x, j) => (j === i ? { ...x, pinnedField: p as RsaHeadlinePin | null } : x)) })}
                onRemove={value.headlines.length > RSA_LIMITS.headlines.min ? () => set({ headlines: value.headlines.filter((_, j) => j !== i) }) : undefined}
                placeholder={`Headline ${i + 1}`}
              />
            ))}
          </div>
          {value.headlines.length < RSA_LIMITS.headlines.max && (
            <GButton variant="text" size="sm" className="mt-2" onClick={() => set({ headlines: [...value.headlines, { text: "", pinnedField: null }] })}>
              <Plus className="size-4" /> Headline
            </GButton>
          )}
          {hIdeas.length > 0 && value.headlines.length <= RSA_LIMITS.headlines.max && (
            <Ideas title="Headline ideas" ideas={hIdeas} onPick={(t) => addIdea("headlines", t)} />
          )}
        </div>

        <div>
          <div className="mb-2 flex items-baseline justify-between">
            <p className="text-sm font-medium text-(--g-text)">Descriptions</p>
            <p className="text-xs text-(--g-text-2)">
              {value.descriptions.filter((h) => h.text.trim()).length}/{RSA_LIMITS.descriptions.max}
            </p>
          </div>
          {errors.descriptions && <p className="mb-2 text-xs text-(--g-red)">{errors.descriptions}</p>}
          <div className="space-y-2">
            {value.descriptions.map((h, i) => (
              <AssetRow
                key={i}
                text={h.text}
                pinned={h.pinnedField}
                pins={D_PINS}
                max={RSA_LIMITS.descriptions.maxChars}
                multiline
                error={errors[`descriptions.${i}.text`] ?? editorialIssues(h.text, "description")[0]?.message ?? null}
                onText={(t) => set({ descriptions: value.descriptions.map((x, j) => (j === i ? { ...x, text: t } : x)) })}
                onPin={(p) => set({ descriptions: value.descriptions.map((x, j) => (j === i ? { ...x, pinnedField: p as RsaDescriptionPin | null } : x)) })}
                onRemove={value.descriptions.length > RSA_LIMITS.descriptions.min ? () => set({ descriptions: value.descriptions.filter((_, j) => j !== i) }) : undefined}
                placeholder={`Description ${i + 1}`}
              />
            ))}
          </div>
          {value.descriptions.length < RSA_LIMITS.descriptions.max && (
            <GButton variant="text" size="sm" className="mt-2" onClick={() => set({ descriptions: [...value.descriptions, { text: "", pinnedField: null }] })}>
              <Plus className="size-4" /> Description
            </GButton>
          )}
          {dIdeas.length > 0 && <Ideas title="Description ideas" ideas={dIdeas} onPick={(t) => addIdea("descriptions", t)} />}
        </div>
        {pins > 0 && finalUrlExpansion && <GBanner tone="info">Final URL expansion is on for this campaign, so pins are ignored when Google chooses a different landing page.</GBanner>}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface) p-4">
          <AdStrengthMeter strength={strength.strength} actionItems={strength.actionItems} />
          {pins > 1 && <p className="mt-3 text-xs text-(--g-text-2)">Pinning reduces the number of headline and description combinations Google can show. Consider pinning more than one asset to each position, or fewer pins.</p>}
        </div>
        <div className="rounded-lg border border-(--g-border) bg-(--g-surface-2) p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-medium text-(--g-text)">Preview</p>
            <div className="flex items-center gap-1">
              <GIconButton label="Mobile" onClick={() => setDevice("mobile")} className={device === "mobile" ? "bg-(--g-primary-soft) text-(--g-primary)" : ""}>
                <Smartphone className="size-4" />
              </GIconButton>
              <GIconButton label="Desktop" onClick={() => setDevice("desktop")} className={device === "desktop" ? "bg-(--g-primary-soft) text-(--g-primary)" : ""}>
                <Monitor className="size-4" />
              </GIconButton>
              <GIconButton label="Previous combination" onClick={() => setSeed((s) => Math.max(0, s - 1))}>
                <ChevronLeft className="size-4" />
              </GIconButton>
              <GIconButton label="Next combination" onClick={() => setSeed((s) => s + 1)}>
                <ChevronRight className="size-4" />
              </GIconButton>
            </div>
          </div>
          <SearchAdPreview
            device={device}
            headlines={preview.headlines.map((t) => renderDynamic(t, keywords[0]))}
            descriptions={preview.descriptions.map((t) => renderDynamic(t, keywords[0]))}
            finalUrl={value.finalUrl}
            path1={value.path1}
            path2={value.path2}
            businessName={businessName}
            sitelinks={sitelinks}
            callouts={callouts}
          />
          <p className="mt-3 text-[11px] leading-snug text-(--g-text-2)">This preview shows potential ads assembled using your assets. Not all combinations are shown. Assets can be shown in any order, so make sure that they make sense individually or in combination.</p>
        </div>
      </aside>
    </div>
  );
}

function AssetRow({ text, pinned, pins, max, error, onText, onPin, onRemove, placeholder, multiline }: {
  text: string;
  pinned: string | null;
  pins: Array<{ id: string | null; label: string }>;
  max: number;
  error: string | null;
  onText(t: string): void;
  onPin(p: string | null): void;
  onRemove?: () => void;
  placeholder: string;
  multiline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-start gap-1">
      <GTextField className="flex-1" value={text} onChange={onText} max={max} error={error} placeholder={placeholder} multiline={multiline} rows={2} />
      <div className="relative pt-1">
        <GIconButton label={pinned ? `Pinned: ${pins.find((p) => p.id === pinned)?.label}` : "Pin"} onClick={() => setOpen((o) => !o)} className={pinned ? "text-(--g-primary)" : ""}>
          {pinned ? <Pin className="size-4 fill-current" /> : <Pin className="size-4" />}
        </GIconButton>
        {pinned && <span className="absolute -right-0.5 top-0 text-[10px] font-bold text-(--g-primary)">{pinned.slice(-1)}</span>}
        {open && (
          <div className="absolute right-0 z-20 mt-1 w-56 rounded-lg border border-(--g-border) bg-(--g-surface) py-1 shadow-lg" role="menu">
            {pins.map((p) => (
              <button
                key={p.id ?? "none"}
                type="button"
                role="menuitemradio"
                aria-checked={pinned === p.id}
                onClick={() => {
                  onPin(p.id);
                  setOpen(false);
                }}
                className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-(--g-hover)", pinned === p.id && "text-(--g-primary)")}
              >
                {p.id ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {onRemove && (
        <div className="pt-1">
          <GIconButton label="Remove" onClick={onRemove}>
            <Trash2 className="size-4" />
          </GIconButton>
        </div>
      )}
    </div>
  );
}

function Ideas({ title, ideas, onPick }: { title: string; ideas: string[]; onPick(t: string): void }) {
  return (
    <div className="mt-3 rounded-lg bg-(--g-surface-2) p-3">
      <p className="mb-2 text-xs font-medium text-(--g-text-2)">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {ideas.slice(0, 8).map((s) => (
          <GChip key={s} tone="blue" onClick={() => onPick(s)}>
            + {s}
          </GChip>
        ))}
      </div>
    </div>
  );
}

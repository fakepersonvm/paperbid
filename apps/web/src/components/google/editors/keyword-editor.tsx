"use client";
// Keyword entry like Google's "Keywords" box: one keyword per line with match type notation
// (broad, "phrase", [exact]), live parsing/validation, and "Get keyword suggestions" from the website
// and products/services (market keyword universe via keywordIdeas). Volumes follow Keyword Planner
// rounding (ranges for low-spend accounts). Sources: https://support.google.com/google-ads/answer/7478529 ,
// https://support.google.com/google-ads/answer/7337243 . Verified 2026-11. OWNER: google ui-create.

import { useMemo, useState } from "react";
import { Lightbulb, Plus } from "lucide-react";
import { GButton, GChip, GInput, GTextarea, InfoTip } from "@/components/google/create/ui";
import { parseKeywordBox } from "@/components/google/create/lib/keywords";
import { KEYWORD_PLANNER, MATCH_TYPES, keywordIdeas, roundSearchVolume, searchVolumeRange, type Brand } from "@/components/google/create/lib/engine";
import { money } from "@/components/google/create/lib/format";

export function volumeLabel(v: number, exact: boolean): string {
  return exact ? roundSearchVolume(v).toLocaleString("en-US") : searchVolumeRange(v);
}

export function KeywordEditor({ value, onChange, brand, accountSpend, errors, landingUrl, negative }: {
  value: string;
  onChange(v: string): void;
  brand: Brand | null;
  accountSpend: number;
  errors?: string | null;
  landingUrl?: string;
  negative?: boolean;
}) {
  const parsed = useMemo(() => parseKeywordBox(value), [value]);
  const [seedText, setSeedText] = useState("");
  const [url, setUrl] = useState(landingUrl ?? brand?.website ?? "");
  const [showIdeas, setShowIdeas] = useState(!negative);
  const exact = accountSpend >= KEYWORD_PLANNER.exactVolumeMinSpend;
  const ideas = useMemo(() => {
    if (!brand || negative) return [];
    const seeds = seedText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    try {
      return keywordIdeas(brand, seeds.length ? seeds : [], { limit: 30, includeBrand: true });
    } catch {
      return [];
    }
  }, [brand, seedText, negative]);
  const have = new Set(parsed.map((k) => k.text));
  const add = (t: string) => onChange((value.trim() ? value.replace(/\s*$/, "\n") : "") + t);
  const negSuggestions = negative ? (brand?.google?.suggestedNegatives ?? []).filter((n) => !have.has(n.toLowerCase())) : [];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-2">
        <label className="text-sm font-medium text-(--g-text)">
          {negative ? "Negative keywords" : "Keywords"}
          <InfoTip text={negative ? "Negative keywords don't match close variants. Use broad, \"phrase\" or [exact] notation." : "Match types: broad (keyword), phrase (\"keyword\"), exact ([keyword]). Broad match reaches the most related searches."} />
        </label>
        <p className="text-xs text-(--g-text-2)">Enter one keyword per line. Use &quot;quotes&quot; for phrase match and [brackets] for exact match.</p>
        <GTextarea rows={10} value={value} onChange={(e) => onChange(e.target.value)} placeholder={negative ? "free\njobs\n\"how to\"" : 'running shoes\n"trail running shoes"\n[mens running shoes]'} error={errors} className="font-mono text-[13px]" />
        {errors && <p className="text-xs text-(--g-red)">{errors}</p>}
        {parsed.length > 0 && (
          <div className="rounded-lg border border-(--g-border) bg-(--g-surface)">
            <div className="flex items-center justify-between border-b border-(--g-surface-3) px-3 py-2 text-xs text-(--g-text-2)">
              <span>{parsed.filter((k) => !k.error && !k.duplicate).length} keywords</span>
              <span>
                {(["BROAD", "PHRASE", "EXACT"] as const).map((m) => `${parsed.filter((k) => k.matchType === m && !k.error).length} ${MATCH_TYPES[m].label.split(" ")[0]!.toLowerCase()}`).join(" · ")}
              </span>
            </div>
            <ul className="max-h-48 divide-y divide-(--g-surface-3) overflow-y-auto text-sm">
              {parsed.map((k) => (
                <li key={`${k.line}-${k.raw}`} className="flex items-center justify-between gap-2 px-3 py-1.5">
                  <span className={k.error ? "text-(--g-red)" : k.duplicate ? "text-(--g-text-3) line-through" : "text-(--g-text)"}>{k.raw}</span>
                  <span className="shrink-0 text-xs text-(--g-text-2)">{k.error ?? (k.duplicate ? "Duplicate" : MATCH_TYPES[k.matchType].label)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {negSuggestions.length > 0 && (
          <div className="rounded-lg bg-(--g-surface-2) p-3">
            <p className="mb-2 text-xs font-medium text-(--g-text-2)">Suggested negative keywords</p>
            <div className="flex flex-wrap gap-1.5">
              {negSuggestions.slice(0, 12).map((n) => (
                <GChip key={n} tone="blue" onClick={() => add(n)}>
                  + {n}
                </GChip>
              ))}
            </div>
          </div>
        )}
      </div>
      {!negative && (
        <aside className="rounded-lg border border-(--g-border) bg-(--g-surface)">
          <button type="button" className="flex w-full items-center gap-2 border-b border-(--g-surface-3) px-4 py-3 text-left text-sm font-medium" onClick={() => setShowIdeas((s) => !s)} aria-expanded={showIdeas}>
            <Lightbulb className="size-4 text-(--g-yellow)" aria-hidden="true" /> Get keyword suggestions (optional)
          </button>
          {showIdeas && (
            <div className="space-y-3 p-4">
              <label className="block text-xs text-(--g-text-2)">
                Enter a related webpage
                <GInput className="mt-1" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.example.com" />
              </label>
              <label className="block text-xs text-(--g-text-2)">
                Enter products or services to advertise
                <GInput className="mt-1" value={seedText} onChange={(e) => setSeedText(e.target.value)} placeholder="e.g. deep cleaning, move out cleaning" />
              </label>
              {!exact && <p className="text-[11px] text-(--g-text-2)">Search volumes are shown as ranges until your account has more spend history (as in Keyword Planner).</p>}
              <ul className="max-h-80 divide-y divide-(--g-surface-3) overflow-y-auto">
                {ideas.map((k) => (
                  <li key={k.text} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-(--g-text)">{k.text}</p>
                      <p className="text-[11px] text-(--g-text-2)">
                        {volumeLabel(k.monthlyVolume, exact)} searches/mo · {k.competition.charAt(0) + k.competition.slice(1).toLowerCase()} · {money(k.lowTopBid)}–{money(k.highTopBid)}
                      </p>
                    </div>
                    <GButton size="sm" variant={have.has(k.text.toLowerCase()) ? "text" : "outline"} disabled={have.has(k.text.toLowerCase())} onClick={() => add(k.text)} aria-label={have.has(k.text.toLowerCase()) ? `${k.text} added` : `Add keyword ${k.text}`}>
                      {have.has(k.text.toLowerCase()) ? "Added" : <Plus className="size-4" aria-hidden="true" />}
                    </GButton>
                  </li>
                ))}
                {ideas.length === 0 && <li className="py-6 text-center text-xs text-(--g-text-2)">No suggestions. Try different products or services.</li>}
              </ul>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

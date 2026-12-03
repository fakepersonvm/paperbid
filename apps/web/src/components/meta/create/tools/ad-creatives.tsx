"use client";
// OWNER: meta ui-create. "Ad creatives" tab of the Media library: the ad account's AdCreative objects
// (what the Marketing API lists at GET /act_<id>/adcreatives), including the ones Ads Manager saves
// for every published ad, plus a Create ad creative dialog (meta.creative.create) for a creative that
// exists before any ad uses it. Ads pick one up from the ad editor's "Use saved ad creative".
// Source (checked 2026-11-30): https://developers.facebook.com/docs/marketing-api/reference/ad-creative/

import { useMemo, useState } from "react";
import { Film, Layers, Plus } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaAccountData, useMetaRun } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import { AD_FORMAT_INFO, CTA_LABELS, CTAS_BY_DESTINATION, type MetaCtaType } from "@/lib/meta/create/engine";
import { creativeDraftErrors, creativePayload, creativeSummary, emptyCreativeDraft, type CreativeDraft } from "@/lib/meta/create/creatives";
import { Card } from "../ui/page-shell";
import { MBadge, MBanner, MButton, MDialog, MEmpty, MField, MInput, MSelect, MTextarea, TABLE } from "../ui/primitives";

const formatLabel = (f: string) => (AD_FORMAT_INFO as Record<string, { label: string }>)[f]?.label ?? f;

export function AdCreativesPanel({ accountId, query: q }: { accountId: string; query: string }) {
  const state = useSimState();
  const [open, setOpen] = useState(false);
  const creatives = useMemo(
    () =>
      Object.values(state?.meta.creatives ?? {})
        .filter((c) => c.accountId === accountId && c.name.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    [state, accountId, q],
  );
  const adName = (id: string) => state?.meta.ads[id]?.name ?? id;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--m-rule) px-4 py-3">
        <div>
          <h2 className="text-[15px] font-bold">Ad creatives</h2>
          <p className="text-[12px] text-(--m-ink-3)">Saved creatives you can reuse in new ads. Ads Manager also saves one for every ad you publish.</p>
        </div>
        <MButton variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
          Create ad creative
        </MButton>
      </div>
      {creatives.length === 0 ? (
        <div className="p-4">
          <MEmpty icon={<Layers className="size-6" />} title="No ad creatives yet" body="Create an ad creative from your media library, or publish an ad and its creative appears here." action={<MButton variant="primary" onClick={() => setOpen(true)}>Create ad creative</MButton>} />
        </div>
      ) : (
        <div className={TABLE.wrap + " rounded-none border-0"}>
          <table className={TABLE.table}>
            <thead>
              <tr>
                {["Ad creative", "Creative ID", "Call to action", "Used in", "Created"].map((h) => (
                  <th key={h} className={TABLE.th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {creatives.map((c) => {
                const m = c.spec.media[0];
                const src = m ? (m.kind === "image" ? state?.meta.images[m.id]?.src : (state?.meta.videos[m.id]?.thumbnailSrc ?? state?.meta.videos[m.id]?.src)) : null;
                return (
                  <tr key={c.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <div className="flex items-center gap-2.5">
                        <div className="relative size-10 shrink-0 overflow-hidden rounded border border-(--m-rule) bg-(--m-card-2)">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" />}
                          {m?.kind === "video" && <Film className="absolute bottom-0.5 left-0.5 size-3 text-white drop-shadow" />}
                        </div>
                        <div className="min-w-0">
                          <p className="max-w-72 truncate font-semibold" title={c.name}>
                            {c.name}
                          </p>
                          <p className="max-w-72 truncate text-[12px] text-(--m-ink-3)">{creativeSummary(c.spec, formatLabel)}</p>
                        </div>
                      </div>
                    </td>
                    <td className={TABLE.td + " font-mono text-[12px]"}>{c.id}</td>
                    <td className={TABLE.td}>{CTA_LABELS[c.spec.callToAction] ?? c.spec.callToAction}</td>
                    <td className={TABLE.td}>{c.adIds.length === 0 ? <MBadge>Not used</MBadge> : <span title={c.adIds.map(adName).join(", ")}>{c.adIds.length === 1 ? adName(c.adIds[0]!) : `${c.adIds.length} ads`}</span>}</td>
                    <td className={TABLE.td + " whitespace-nowrap"}>{fmtDate(c.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <CreateCreativeDialog accountId={accountId} open={open} onClose={() => setOpen(false)} />
    </Card>
  );
}

function CreateCreativeDialog({ accountId, open, onClose }: { accountId: string; open: boolean; onClose: () => void }) {
  const state = useSimState();
  const data = useMetaAccountData(accountId);
  const run = useMetaRun();
  const defaults = () => emptyCreativeDraft(data?.settings?.defaultPageId ?? data?.pages[0]?.id ?? null, data?.settings?.defaultInstagramAccountId ?? null);
  const [d, setD] = useState<CreativeDraft>(defaults);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<CreativeDraft>) => setD((x) => ({ ...x, ...p }));
  const errors = tried ? creativeDraftErrors(d) : {};
  const fieldError = (f: "media" | "url" | "pageId") => errors[f] ?? (serverError?.field?.startsWith(f === "url" ? "creative.destination" : f === "media" ? "creative.media" : "identity") ? serverError.message : null);
  const media = [
    ...Object.values(state?.meta.images ?? {}).filter((i) => i.accountId === accountId).map((i) => ({ kind: "image" as const, id: i.hash, name: i.name, src: i.src })),
    ...Object.values(state?.meta.videos ?? {}).filter((v) => v.accountId === accountId && v.status === "ready").map((v) => ({ kind: "video" as const, id: v.id, name: v.title, src: v.thumbnailSrc ?? v.src })),
  ];
  const close = () => {
    setD(defaults());
    setTried(false);
    setServerError(null);
    onClose();
  };
  const submit = async () => {
    setTried(true);
    setServerError(null);
    if (Object.keys(creativeDraftErrors(d)).length > 0) return;
    setBusy(true);
    const r = await run({ type: "meta.creative.create", payload: creativePayload(accountId, d) }, { quiet: true, success: "Ad creative created" });
    setBusy(false);
    if (r.ok) close();
    else setServerError({ field: r.error?.field, message: r.error?.message ?? "Couldn't create the ad creative." });
  };
  return (
    <MDialog
      open={open}
      onClose={close}
      title="Create ad creative"
      subtitle="A single image or video ad that sends people to your website. You can use it in any ad in this ad account."
      width="max-w-2xl"
      footer={
        <>
          <MButton onClick={close}>Cancel</MButton>
          <MButton variant="primary" loading={busy} onClick={() => void submit()}>
            Create
          </MButton>
        </>
      }
    >
      <div className="space-y-4">
        {serverError && !serverError.field?.match(/^(creative\.(media|destination)|identity)/) && <MBanner tone="error">{serverError.message}</MBanner>}
        <MField label="Ad creative name" optional>
          <MInput value={d.name} maxLength={1000} placeholder="Winter jackets, square" onChange={(e) => set({ name: e.target.value })} />
        </MField>
        <div className="grid gap-3 sm:grid-cols-2">
          <MField label="Facebook Page" error={fieldError("pageId")}>
            <MSelect value={d.pageId ?? ""} placeholder="Choose a Page" error={!!fieldError("pageId")} onChange={(e) => set({ pageId: e.target.value || null })} options={(data?.pages ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          </MField>
          <MField label="Instagram account" optional>
            <MSelect value={d.instagramAccountId ?? ""} onChange={(e) => set({ instagramAccountId: e.target.value || null })} options={[{ value: "", label: "Use Facebook Page" }, ...(data?.instagramAccounts ?? []).map((a) => ({ value: a.id, label: `@${a.username}` }))]} />
          </MField>
        </div>
        <MField label="Media" error={fieldError("media")} hint={media.length === 0 ? "Your media library is empty. Upload an image or video, or add brand assets, first." : undefined}>
          <div className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6" role="listbox" aria-label="Media library">
            {media.map((m) => {
              const selected = d.media?.id === m.id;
              return (
                <button key={m.id} type="button" role="option" aria-selected={selected} title={m.name} onClick={() => set({ media: { kind: m.kind, id: m.id } })} className={`relative aspect-square overflow-hidden rounded-md border-2 bg-(--m-card-2) ${selected ? "border-(--m-blue)" : "border-transparent hover:border-(--m-rule)"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {m.src && <img src={m.src} alt={m.name} className="absolute inset-0 size-full object-cover" />}
                  {m.kind === "video" && <Film className="absolute bottom-1 left-1 size-3.5 text-white drop-shadow" />}
                </button>
              );
            })}
          </div>
        </MField>
        <MField label="Primary text" optional>
          <MTextarea rows={3} value={d.primaryText} onChange={(e) => set({ primaryText: e.target.value })} placeholder="Tell people what your ad is about" />
        </MField>
        <div className="grid gap-3 sm:grid-cols-2">
          <MField label="Headline" optional>
            <MInput value={d.headline} onChange={(e) => set({ headline: e.target.value })} placeholder="Write a short headline" />
          </MField>
          <MField label="Description" optional>
            <MInput value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder="Include additional details" />
          </MField>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <MField label="Website URL" error={fieldError("url")}>
            <MInput value={d.url} error={!!fieldError("url")} inputMode="url" placeholder="https://www.example.com/page" onChange={(e) => set({ url: e.target.value })} />
          </MField>
          <MField label="Call to action">
            <MSelect value={d.callToAction} onChange={(e) => set({ callToAction: e.target.value as MetaCtaType })} options={(CTAS_BY_DESTINATION.WEBSITE ?? []).map((c) => ({ value: c, label: CTA_LABELS[c] }))} />
          </MField>
        </div>
      </div>
    </MDialog>
  );
}

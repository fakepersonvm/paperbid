"use client";
// OWNER: meta ui-create. Media library (Ads Manager > Media): images and videos with size, ratio,
// processing status and "Used in N ads", plus upload, rename, delete (blocked while an active ad uses
// the media) and one-click import of the business's bundled brand assets.
// Media specs: spec/creative.ts MEDIA_SPECS (verified 2026-11). The "Ad creatives" tab lists the
// account's saved ad creatives (ad-creatives.tsx).

import { useMemo, useRef, useState } from "react";
import { Film, ImageIcon, MoreHorizontal, Plus, Upload } from "lucide-react";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun } from "@/lib/meta/create/hooks";
import { fmtDate } from "@/lib/meta/create/format";
import { aspectLabel, prepareImage, prepareVideo } from "@/lib/meta/create/media";
import { brandAssets, ensureBrandAssetUploaded } from "../edit/media-picker";
import { AccountGate, Card, MetaToolPage } from "../ui/page-shell";
import { AdCreativesPanel } from "./ad-creatives";
import { MBadge, MBanner, MButton, MDialog, MEmpty, MField, MInput, MMenu, MTabs, MTextInput } from "../ui/primitives";

export function MediaLibraryPage() {
  return (
    <MetaToolPage tool="Media" title="Media library" subtitle="Upload and manage the images, videos and ad creatives you use in ads.">
      <AccountGate>{(accountId) => <Body accountId={accountId} />}</AccountGate>
    </MetaToolPage>
  );
}

function Body({ accountId }: { accountId: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const [tab, setTab] = useState<"images" | "videos" | "creatives">("images");
  const creativeCount = Object.values(state?.meta.creatives ?? {}).filter((c) => c.accountId === accountId).length;
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rename, setRename] = useState<{ kind: "image" | "video"; id: string; name: string } | null>(null);
  const [brandOpen, setBrandOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const ad of Object.values(state?.meta.ads ?? {})) {
      if (ad.accountId !== accountId || ad.status === "DELETED") continue;
      const s = JSON.stringify(ad.draft ? { ...ad.creative, ...(ad.draft.changes.creative ?? {}) } : ad.creative);
      for (const [, id] of s.matchAll(/"id":"([0-9a-f]{32}|\d{15,16})"/g)) m.set(id!, (m.get(id!) ?? 0) + 1);
    }
    return m;
  }, [state, accountId]);
  const images = Object.values(state?.meta.images ?? {}).filter((i) => i.accountId === accountId && i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const videos = Object.values(state?.meta.videos ?? {}).filter((v) => v.accountId === accountId && v.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const assets = brandAssets(state, accountId);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        if (file.type.startsWith("video/") || /\.(mp4|mov|gif)$/i.test(file.name)) {
          const v = await prepareVideo(file);
          const r = await run({ type: "meta.media.uploadVideo", payload: { accountId, ...v } }, { quiet: true });
          if (!r.ok) throw new Error(r.error?.message);
          setTab("videos");
        } else {
          const img = await prepareImage(file);
          const r = await run({ type: "meta.media.uploadImage", payload: { accountId, name: img.name.slice(0, 200), src: img.src, width: img.width, height: img.height, bytes: img.bytes } }, { quiet: true });
          if (!r.ok) throw new Error(r.error?.message);
          setTab("images");
        }
      }
    } catch (e) {
      setError((e as Error).message || "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const del = (kind: "image" | "video", id: string) => void run({ type: "meta.media.delete", payload: { accountId, kind, id } }, { success: "Deleted from media library" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MTabs value={tab} onChange={setTab} tabs={[{ id: "images", label: "Images", count: images.length }, { id: "videos", label: "Videos", count: videos.length }, { id: "creatives", label: "Ad creatives", count: creativeCount }]} />
        <div className="flex flex-wrap gap-2">
          <MInput className="w-56" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" />
          <MButton variant="outline" icon={<Plus className="size-4" />} onClick={() => setBrandOpen(true)}>
            Add brand assets
          </MButton>
          <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,video/mp4,video/quicktime,image/gif" className="hidden" onChange={(e) => void upload(e.target.files)} />
          <MButton variant="primary" icon={<Upload className="size-4" />} loading={busy} onClick={() => fileRef.current?.click()}>
            Upload
          </MButton>
        </div>
      </div>
      {error && <MBanner tone="error" onDismiss={() => setError(null)}>{error}</MBanner>}
      {tab === "creatives" ? (
        <AdCreativesPanel accountId={accountId} query={q} />
      ) : (
      <Card className="p-4" >
        {(tab === "images" ? images.length : videos.length) === 0 ? (
          <MEmpty icon={tab === "images" ? <ImageIcon className="size-6" /> : <Film className="size-6" />} title={`No ${tab} yet`} body="Images: JPG or PNG, at least 600 x 600 pixels. Videos: MP4, MOV or GIF. Recommended ratios: 1:1 or 4:5 for feeds and 9:16 for Stories and Reels." action={<MButton variant="primary" onClick={() => fileRef.current?.click()}>Upload</MButton>} />
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {(tab === "images"
              ? images.map((i) => ({ kind: "image" as const, id: i.hash, name: i.name, src: i.src, w: i.width, h: i.height, created: i.createdAt, badge: i.generated ? <MBadge tone="purple">AI generated</MBadge> : null, extra: `${Math.round(i.bytes / 1024)} KB` }))
              : videos.map((v) => ({ kind: "video" as const, id: v.id, name: v.title, src: v.thumbnailSrc ?? v.src, w: v.width, h: v.height, created: v.createdAt, badge: v.status === "processing" ? <MBadge tone="blue">Processing</MBadge> : v.status === "error" ? <MBadge tone="red">Error</MBadge> : null, extra: `${Math.round(v.durationSec)}s · ${(v.bytes / 1_048_576).toFixed(1)} MB` }))
            ).map((m) => (
              <div key={m.id} className="overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card)">
                <div className="relative aspect-square bg-(--m-card-2)">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {m.src && <img src={m.src} alt="" className="absolute inset-0 size-full object-contain" />}
                  {m.kind === "video" && <Film className="absolute bottom-2 left-2 size-4 text-white drop-shadow" />}
                  {m.badge && <span className="absolute top-2 left-2">{m.badge}</span>}
                  <div className="absolute top-1.5 right-1.5">
                    <MMenu
                      align="right"
                      trigger={({ toggle }) => (
                        <button type="button" aria-label={`Actions for ${m.name}`} onClick={toggle} className="rounded-full bg-(--m-card)/90 p-1 text-(--m-ink-2) shadow hover:bg-(--m-card)">
                          <MoreHorizontal className="size-4" />
                        </button>
                      )}
                      items={[
                        { label: "Rename", onClick: () => setRename({ kind: m.kind, id: m.id, name: m.name }) },
                        { label: "Copy ID", onClick: () => void navigator.clipboard?.writeText(m.id) },
                        "divider",
                        { label: "Delete", danger: true, onClick: () => del(m.kind, m.id) },
                      ]}
                    />
                  </div>
                </div>
                <div className="space-y-0.5 p-2.5 text-[12px]">
                  <p className="truncate font-semibold text-(--m-ink)" title={m.name}>
                    {m.name}
                  </p>
                  <p className="text-(--m-ink-3)">
                    {m.w} x {m.h} · {aspectLabel(m.w, m.h)} · {m.extra}
                  </p>
                  <p className="text-(--m-ink-3)">
                    {usage.get(m.id) ? `Used in ${usage.get(m.id)} ad${usage.get(m.id) === 1 ? "" : "s"}` : "Not used"} · {fmtDate(m.created)}
                  </p>
                  <p className="truncate font-mono text-[10px] text-(--m-ink-3)">{m.id}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      )}
      <MDialog
        open={!!rename}
        onClose={() => setRename(null)}
        title="Rename"
        width="max-w-md"
        footer={
          <>
            <MButton onClick={() => setRename(null)}>Cancel</MButton>
            <MButton
              variant="primary"
              onClick={async () => {
                if (!rename) return;
                const r = await run({ type: "meta.media.rename", payload: { accountId, kind: rename.kind, id: rename.id, name: rename.name } }, { success: "Renamed" });
                if (r.ok) setRename(null);
              }}
            >
              Save
            </MButton>
          </>
        }
      >
        <MField label="Name">
          <MTextInput value={rename?.name ?? ""} debounceMs={0} onCommit={(name) => rename && setRename({ ...rename, name })} />
        </MField>
      </MDialog>
      <MDialog open={brandOpen} onClose={() => setBrandOpen(false)} title="Add brand assets" subtitle="Original images for this business bundled with Paperbid. Click an image to add it to your media library." width="max-w-3xl" footer={<MButton onClick={() => setBrandOpen(false)}>Done</MButton>}>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {assets.map((a) => {
            const added = Object.values(state?.meta.images ?? {}).some((i) => i.accountId === accountId && i.src === a.path);
            return (
              <button key={a.key} type="button" disabled={added} onClick={() => void ensureBrandAssetUploaded(state, accountId, a, run)} className="overflow-hidden rounded-lg border border-(--m-rule) text-left hover:border-(--m-blue) disabled:opacity-60">
                <div className="relative aspect-square bg-(--m-card-2)">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.path} alt="" className="absolute inset-0 size-full object-contain" />
                  {added && <span className="absolute top-1.5 left-1.5"><MBadge tone="green">Added</MBadge></span>}
                </div>
                <p className="truncate px-2 py-1.5 text-[12px]">{a.name}</p>
                <p className="px-2 pb-1.5 text-[11px] text-(--m-ink-3)">{a.aspect}</p>
              </button>
            );
          })}
        </div>
      </MDialog>
    </div>
  );
}

"use client";
// OWNER: meta ui-create. "Add media" dialog for ads: pick from the account's media library, the
// business's bundled brand assets (public/brands/<brandId>, uploaded to the library on select), or
// upload a new image/video (simulated: see lib/meta/create/media.ts). Selection is single for single
// image/video ads and multiple for carousel/flexible (spec CAROUSEL_LIMITS / FLEXIBLE_LIMITS).

import { useMemo, useRef, useState } from "react";
import { Check, Film, ImageIcon, Loader2, Upload } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useSimState } from "@/lib/sim/provider";
import { useMetaRun } from "@/lib/meta/create/hooks";
import { aspectLabel, prepareImage, prepareVideo } from "@/lib/meta/create/media";
import type { MetaMediaRef } from "@/lib/meta/create/engine";
import type { SimState } from "@paperbid/engine";
import { MBadge, MBanner, MButton, MDialog, MInput, MTabs } from "../ui/primitives";

export interface BrandAsset {
  key: string;
  path: string;
  name: string;
  width: number;
  height: number;
  aspect: string;
}

export function brandAssets(state: SimState | null, accountId: string): BrandAsset[] {
  const acct = state?.accounts[accountId];
  const brand = acct ? state?.brands[acct.brandId] : undefined;
  if (!brand) return [];
  const out: BrandAsset[] = (brand.creatives?.images ?? []).map((i) => ({ key: i.id, path: i.path, name: i.alt || i.id, width: i.width, height: i.height, aspect: i.aspect }));
  for (const p of brand.catalog ?? []) if (p.image && !out.some((o) => o.path === p.image)) out.push({ key: p.sku, path: p.image, name: p.title, width: 1080, height: 1080, aspect: "1:1" });
  return out;
}

/** Upload a bundled brand asset into the media library (or reuse the existing upload). */
export async function ensureBrandAssetUploaded(state: SimState | null, accountId: string, asset: BrandAsset, run: ReturnType<typeof useMetaRun>): Promise<string | null> {
  const existing = Object.values(state?.meta.images ?? {}).find((i) => i.accountId === accountId && i.src === asset.path);
  if (existing) return existing.hash;
  const r = await run<{ hash?: string; id?: string }>({ type: "meta.media.uploadImage", payload: { accountId, name: asset.name.slice(0, 200), src: asset.path, width: asset.width, height: asset.height, bytes: 180_000 } });
  return r.ok ? r.data?.hash ?? r.data?.id ?? null : null;
}

type Tab = "images" | "videos" | "brand" | "upload";

export function MediaPicker({ accountId, open, onClose, onSelect, multiple, max = 1, allowVideo = true, title = "Select media", recommend }: { accountId: string; open: boolean; onClose: () => void; onSelect: (refs: MetaMediaRef[]) => void; multiple?: boolean; max?: number; allowVideo?: boolean; title?: string; recommend?: string }) {
  const state = useSimState();
  const run = useMetaRun();
  const [tab, setTab] = useState<Tab>("images");
  const [selected, setSelected] = useState<MetaMediaRef[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const images = useMemo(() => Object.values(state?.meta.images ?? {}).filter((i) => i.accountId === accountId && i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [state, accountId, q]);
  const videos = useMemo(() => Object.values(state?.meta.videos ?? {}).filter((v) => v.accountId === accountId && v.title.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [state, accountId, q]);
  const assets = useMemo(() => brandAssets(state, accountId), [state, accountId]);

  const toggle = (ref: MetaMediaRef) => {
    setSelected((cur) => {
      const has = cur.some((c) => c.id === ref.id);
      if (has) return cur.filter((c) => c.id !== ref.id);
      if (!multiple) return [ref];
      if (cur.length >= max) return cur;
      return [...cur, ref];
    });
  };
  const isSel = (id: string) => selected.findIndex((s) => s.id === id);

  const pickAsset = async (a: BrandAsset) => {
    setBusy(true);
    setError(null);
    const hash = await ensureBrandAssetUploaded(state, accountId, a, run);
    setBusy(false);
    if (hash) toggle({ kind: "image", id: hash });
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, multiple ? max : 1)) {
        if (file.type.startsWith("video/") || /\.(mp4|mov|gif)$/i.test(file.name)) {
          if (!allowVideo) throw new Error("This placement or format doesn't support video.");
          const v = await prepareVideo(file);
          const r = await run<{ id: string }>({ type: "meta.media.uploadVideo", payload: { accountId, ...v } }, { quiet: true });
          if (!r.ok) throw new Error(r.error?.message ?? "Upload failed");
          if (r.data?.id) toggle({ kind: "video", id: r.data.id });
        } else {
          const img = await prepareImage(file);
          const r = await run<{ hash?: string; id?: string }>({ type: "meta.media.uploadImage", payload: { accountId, name: img.name.slice(0, 200), src: img.src, width: img.width, height: img.height, bytes: img.bytes } }, { quiet: true });
          if (!r.ok) throw new Error(r.error?.message ?? "Upload failed");
          const h = r.data?.hash ?? r.data?.id;
          if (h) toggle({ kind: "image", id: h });
        }
      }
      setTab("images");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tile = (key: string, src: string | null, label: string, meta: string, sel: number, onClick: () => void, badge?: React.ReactNode, video?: boolean) => (
    <button key={key} type="button" onClick={onClick} className={cn("group relative overflow-hidden rounded-lg border text-left", sel >= 0 ? "border-(--m-blue) ring-2 ring-(--m-blue)" : "border-(--m-rule) hover:border-(--m-ink-3)")}>
      <div className="relative aspect-square bg-(--m-card-2)">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="absolute inset-0 size-full object-contain" />
        ) : (
          <ImageIcon className="absolute inset-0 m-auto size-6 text-(--m-ink-3)" />
        )}
        {video && <Film className="absolute bottom-1.5 left-1.5 size-4 text-white drop-shadow" />}
        {sel >= 0 && (
          <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-(--m-blue) text-[11px] font-bold text-(--m-on-blue)">{multiple ? sel + 1 : <Check className="size-3.5" />}</span>
        )}
        {badge && <span className="absolute top-1.5 left-1.5">{badge}</span>}
      </div>
      <div className="px-2 py-1.5">
        <p className="truncate text-[12px] font-medium text-(--m-ink)">{label}</p>
        <p className="text-[11px] text-(--m-ink-3)">{meta}</p>
      </div>
    </button>
  );

  return (
    <MDialog
      open={open}
      onClose={() => {
        setSelected([]);
        onClose();
      }}
      title={title}
      subtitle={recommend}
      width="max-w-4xl"
      footer={
        <>
          <span className="mr-auto text-[13px] text-(--m-ink-3)">{multiple ? `${selected.length} of up to ${max} selected` : selected.length ? "1 selected" : "Select an image or video"}</span>
          <MButton
            onClick={() => {
              setSelected([]);
              onClose();
            }}
          >
            Cancel
          </MButton>
          <MButton
            variant="primary"
            disabled={selected.length === 0}
            onClick={() => {
              onSelect(selected);
              setSelected([]);
              onClose();
            }}
          >
            Continue
          </MButton>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MTabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "images", label: "Images", count: images.length },
              ...(allowVideo ? [{ id: "videos" as const, label: "Videos", count: videos.length }] : []),
              { id: "brand", label: "Brand assets", count: assets.length },
              { id: "upload", label: "Upload" },
            ]}
          />
          {(tab === "images" || tab === "videos") && <MInput className="w-56" placeholder="Search media" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search media" />}
        </div>
        {error && <MBanner tone="error">{error}</MBanner>}
        {busy && (
          <p className="flex items-center gap-2 text-[13px] text-(--m-ink-3)">
            <Loader2 className="size-4 animate-spin" /> Uploading…
          </p>
        )}
        {tab === "images" &&
          (images.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-(--m-ink-3)">No images in your media library yet. Add brand assets or upload an image.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">{images.map((i) => tile(i.hash, i.src, i.name, `${i.width} x ${i.height} · ${aspectLabel(i.width, i.height)}`, isSel(i.hash), () => toggle({ kind: "image", id: i.hash }), i.generated ? <MBadge tone="purple">AI</MBadge> : undefined))}</div>
          ))}
        {tab === "videos" &&
          (videos.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-(--m-ink-3)">No videos yet. Upload a video to use it in your ad.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {videos.map((v) =>
                tile(v.id, v.thumbnailSrc ?? v.src, v.title, `${Math.round(v.durationSec)}s · ${aspectLabel(v.width, v.height)}`, isSel(v.id), () => toggle({ kind: "video", id: v.id }), v.status === "processing" ? <MBadge tone="blue">Processing</MBadge> : undefined, true),
              )}
            </div>
          ))}
        {tab === "brand" && (
          <>
            <p className="text-[12px] text-(--m-ink-3)">Original images for this business, bundled with Paperbid. Selecting one adds it to your media library.</p>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {assets.map((a) => {
                const existing = Object.values(state?.meta.images ?? {}).find((i) => i.accountId === accountId && i.src === a.path);
                return tile(a.key, a.path, a.name, `${a.width} x ${a.height} · ${a.aspect}`, existing ? isSel(existing.hash) : -1, () => void pickAsset(a));
              })}
            </div>
          </>
        )}
        {tab === "upload" && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-(--m-rule) px-6 py-12 text-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files); }}>
            <Upload className="size-8 text-(--m-ink-3)" />
            <p className="text-[14px] font-semibold text-(--m-ink)">Drag and drop files, or browse</p>
            <p className="max-w-md text-[12px] leading-4 text-(--m-ink-3)">Images: JPG or PNG, at least 600 x 600 pixels, up to 30 MB. Videos: MP4, MOV or GIF up to 4 GB. Recommended ratios: 1:1 or 4:5 for feeds, 9:16 for Stories and Reels. The simulator stores a compressed copy of images and only a thumbnail of videos.</p>
            <input ref={fileRef} type="file" accept={allowVideo ? "image/jpeg,image/png,video/mp4,video/quicktime,image/gif" : "image/jpeg,image/png"} multiple={multiple} className="hidden" onChange={(e) => void upload(e.target.files)} />
            <MButton variant="primary" onClick={() => fileRef.current?.click()} loading={busy}>
              Upload
            </MButton>
          </div>
        )}
      </div>
    </MDialog>
  );
}

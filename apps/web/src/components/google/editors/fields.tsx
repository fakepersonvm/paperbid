"use client";
// Reusable creative inputs: text asset lists with counters and editorial warnings, image picker
// (brand creatives + uploads, validated against Google's ratio/size rules), YouTube video picker,
// suggestion chips. OWNER: google ui-create.

import { useState, type ReactNode } from "react";
import { Image as ImageIcon, Plus, Trash2, Upload, Video } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { GButton, GChip, GDialog, GIconButton, GInput, GTextField, GTabs } from "@/components/google/create/ui";
import { editorialIssues } from "@/components/google/create/lib/rsa";
import { brandImageChoices, fieldForDimensions, parseYouTubeId, simulatedYouTubeVideos, specForField, validateImage, type ImageChoice, type VideoChoice } from "@/components/google/create/lib/images";
import { IMAGE_FILE_RULES, type Brand, type GoogleAssetFieldType, type GoogleAsset } from "@/components/google/create/lib/engine";
import { SimImg } from "./previews";

/** A list of text assets (headlines, descriptions...) with add/remove, counters and editorial warnings. */
export function TextAssetList({ label, values, onChange, max, maxChars, min = 0, placeholder, kind = "headline", errors = {}, suggestions = [], multiline, addLabel }: {
  label: ReactNode;
  values: string[];
  onChange(v: string[]): void;
  max: number;
  maxChars: number;
  min?: number;
  placeholder?: string;
  kind?: "headline" | "description" | "other";
  errors?: Record<number, string>;
  suggestions?: string[];
  multiline?: boolean;
  addLabel?: string;
}) {
  const filled = values.filter((v) => v.trim()).length;
  const unused = suggestions.filter((s) => !values.some((v) => v.trim().toLowerCase() === s.toLowerCase()) && s.length <= maxChars);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium text-(--g-text)">{label}</p>
        <p className="text-xs text-(--g-text-2)">
          {filled}/{max}
        </p>
      </div>
      {values.map((v, i) => {
        const warn = editorialIssues(v, kind === "other" ? "other" : kind)[0]?.message;
        return (
          <GTextField
            key={i}
            value={v}
            multiline={multiline}
            rows={2}
            onChange={(t) => onChange(values.map((x, j) => (j === i ? t : x)))}
            max={maxChars}
            placeholder={placeholder ?? (typeof label === "string" ? label.replace(/s$/, "") : "")}
            error={errors[i] ?? warn ?? null}
            trailing={
              values.length > Math.max(min, 1) ? (
                <GIconButton label="Remove" onClick={() => onChange(values.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </GIconButton>
              ) : undefined
            }
          />
        );
      })}
      {values.length < max && (
        <GButton variant="text" size="sm" onClick={() => onChange([...values, ""])}>
          <Plus className="size-4" /> {addLabel ?? `${typeof label === "string" ? label.replace(/s$/, "") : "Item"}`}
        </GButton>
      )}
      {unused.length > 0 && values.length < max && (
        <div className="rounded-lg bg-(--g-bg) p-3">
          <p className="mb-2 text-xs font-medium text-(--g-text-2)">Ideas from your website</p>
          <div className="flex flex-wrap gap-1.5">
            {unused.slice(0, 8).map((s) => (
              <GChip
                key={s}
                tone="blue"
                onClick={() => {
                  const empty = values.findIndex((x) => !x.trim());
                  onChange(empty >= 0 ? values.map((x, j) => (j === empty ? s : x)) : [...values, s]);
                }}
              >
                + {s}
              </GChip>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const FIELD_LABEL: Partial<Record<GoogleAssetFieldType, string>> = {
  MARKETING_IMAGE: "Landscape (1.91:1)",
  SQUARE_MARKETING_IMAGE: "Square (1:1)",
  PORTRAIT_MARKETING_IMAGE: "Portrait (4:5)",
  TALL_PORTRAIT_MARKETING_IMAGE: "Vertical (9:16)",
  LOGO: "Logo (1:1)",
  LANDSCAPE_LOGO: "Landscape logo (4:1)",
  BUSINESS_LOGO: "Business logo (1:1)",
  AD_IMAGE: "Image",
};

/** Image picker: choose from the brand's creatives / asset library or "upload" (simulated metadata). */
export function ImagePicker({ label, value, onChange, brand, fields, max, logos, libraryAssets = [], hint }: {
  label: ReactNode;
  value: ImageChoice[];
  onChange(v: ImageChoice[]): void;
  brand: Brand | null;
  /** Allowed field types. */
  fields: GoogleAssetFieldType[];
  max: number;
  logos?: boolean;
  libraryAssets?: GoogleAsset[];
  hint?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium text-(--g-text)">{label}</p>
        <p className="text-xs text-(--g-text-2)">
          {value.length}/{max}
        </p>
      </div>
      {hint && <p className="text-xs text-(--g-text-2)">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {value.map((img) => (
          <div key={`${img.key}:${img.fieldType}`} className="group relative">
            <SimImg image={img.image} className={cn("h-20 border border-(--g-border)", img.fieldType === "MARKETING_IMAGE" ? "w-[153px]" : img.fieldType === "LANDSCAPE_LOGO" ? "w-[160px] object-contain" : img.fieldType === "PORTRAIT_MARKETING_IMAGE" ? "w-16" : img.fieldType === "TALL_PORTRAIT_MARKETING_IMAGE" ? "w-[45px]" : "w-20")} />
            <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{FIELD_LABEL[img.fieldType]?.split(" ")[0]}</span>
            <button type="button" aria-label="Remove image" onClick={() => onChange(value.filter((x) => x !== img))} className="absolute -right-1.5 -top-1.5 hidden rounded-full bg-(--g-surface) p-0.5 shadow group-hover:block">
              <Trash2 className="size-3.5 text-(--g-text-2)" />
            </button>
          </div>
        ))}
        {value.length < max && (
          <button type="button" onClick={() => setOpen(true)} className="flex h-20 w-28 flex-col items-center justify-center gap-1 rounded border border-dashed border-(--g-primary) text-xs text-(--g-primary) hover:bg-(--g-hover)">
            {logos ? <ImageIcon className="size-5" /> : <Plus className="size-5" />}
            {logos ? "Logos" : "Images"}
          </button>
        )}
      </div>
      {open && <ImageDialog open={open} onClose={() => setOpen(false)} brand={brand} fields={fields} selected={value} max={max} logos={logos} libraryAssets={libraryAssets} onDone={(v) => onChange(v)} />}
    </div>
  );
}

function ImageDialog({ open, onClose, brand, fields, selected, max, logos, libraryAssets, onDone }: { open: boolean; onClose(): void; brand: Brand | null; fields: GoogleAssetFieldType[]; selected: ImageChoice[]; max: number; logos?: boolean; libraryAssets: GoogleAsset[]; onDone(v: ImageChoice[]): void }) {
  const [tab, setTab] = useState<"brand" | "library" | "upload">("brand");
  const [picked, setPicked] = useState<ImageChoice[]>(selected);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploads, setUploads] = useState<ImageChoice[]>([]);
  const sameKey = (a: ImageChoice, b: ImageChoice) => a.key === b.key && a.fieldType === b.fieldType;
  const candidates = brandImageChoices(brand).filter((c) => fields.includes(c.fieldType) || (fields.includes("BUSINESS_LOGO") && c.fieldType === "LOGO"));
  const mapped = candidates.map((c) => (fields.includes(c.fieldType) ? c : { ...c, fieldType: "BUSINESS_LOGO" as GoogleAssetFieldType }));
  const library: ImageChoice[] = libraryAssets
    .filter((a) => a.data.type === "IMAGE")
    .map((a) => {
      const im = (a.data as { type: "IMAGE"; image: ImageChoice["image"] }).image;
      return { key: `asset:${a.id}`, assetId: a.id, image: im, fieldType: fieldForDimensions(im.width, im.height, logos) };
    })
    .filter((c) => fields.includes(c.fieldType));
  const toggle = (c: ImageChoice) => setPicked((p) => (p.some((x) => sameKey(x, c)) ? p.filter((x) => !sameKey(x, c)) : p.length >= max ? p : [...p, c]));
  const onFile = async (file: File | undefined) => {
    setUploadErr(null);
    if (!file) return;
    if (!(IMAGE_FILE_RULES.formats as readonly string[]).includes(file.type) && file.type !== "image/gif") return setUploadErr("Use a JPG or PNG image");
    if (file.size > IMAGE_FILE_RULES.maxFileSizeBytes) return setUploadErr("Image file must be 5,120 KB or smaller");
    const url = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(file);
    });
    const dims = await new Promise<[number, number]>((res) => {
      const im = new window.Image();
      im.onload = () => res([im.naturalWidth, im.naturalHeight]);
      im.onerror = () => res([0, 0]);
      im.src = url;
    });
    const fieldType = fieldForDimensions(dims[0], dims[1], logos);
    const choice: ImageChoice = {
      key: `upload:${file.name}:${file.size}`,
      fieldType: fields.includes(fieldType) ? fieldType : fields[0]!,
      // Keep state small: only embed small files; larger ones keep metadata and a placeholder.
      image: { width: dims[0], height: dims[1], fileSizeBytes: file.size, mimeType: file.type as "image/png", alt: file.name, placeholder: { background: "#eceefb", foreground: "#3b49b8", glyph: file.name.charAt(0).toUpperCase() }, ...(file.size <= 150_000 ? { dataUrl: url } : {}) },
    };
    const err = validateImage(choice.image, choice.fieldType);
    if (err) return setUploadErr(`${file.name}: ${err}`);
    if (!fields.includes(fieldType)) return setUploadErr(`${file.name}: this size can't be used here. Use ${fields.map((f) => FIELD_LABEL[f]).join(", ")}.`);
    setUploads((u) => [...u, choice]);
    toggle(choice);
  };
  const grid = (list: ImageChoice[]) =>
    list.length ? (
      <div className="grid grid-cols-3 gap-3">
        {list.map((c) => {
          const on = picked.some((x) => sameKey(x, c));
          const err = validateImage(c.image, c.fieldType);
          return (
            <button key={`${c.key}:${c.fieldType}`} type="button" onClick={() => !err && toggle(c)} disabled={!!err} className={cn("rounded-lg border p-1.5 text-left", on ? "border-(--g-primary) ring-2 ring-(--g-primary)" : "border-(--g-border)", err && "opacity-50")}>
              <SimImg image={c.image} className="h-24 w-full object-contain" />
              <p className="mt-1 truncate text-[11px] text-(--g-text)">{c.image.alt}</p>
              <p className="text-[10px] text-(--g-text-2)">
                {FIELD_LABEL[c.fieldType]} · {c.image.width}×{c.image.height}
              </p>
              {err && <p className="text-[10px] text-(--g-red)">{err}</p>}
            </button>
          );
        })}
      </div>
    ) : (
      <p className="py-8 text-center text-sm text-(--g-text-2)">No images of the required sizes here.</p>
    );
  return (
    <GDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={logos ? "Select logos" : "Select images"}
      description={`Allowed: ${fields.map((f) => `${FIELD_LABEL[f]} (min ${specForField(f).minimum.join("×")})`).join(", ")}. JPG or PNG, up to 5,120 KB.`}
      footer={
        <>
          <GButton variant="text" onClick={onClose}>
            Cancel
          </GButton>
          <GButton
            variant="primary"
            onClick={() => {
              onDone(picked);
              onClose();
            }}
          >
            Save ({picked.length})
          </GButton>
        </>
      }
    >
      <GTabs<"brand" | "library" | "upload">
        tabs={[
          { id: "brand", label: "Your website" },
          { id: "library", label: "Asset library", count: library.length },
          { id: "upload", label: "Upload" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "brand" && grid(mapped)}
      {tab === "library" && grid(library)}
      {tab === "upload" && (
        <div className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-(--g-border) py-10 text-sm text-(--g-primary) hover:bg-(--g-hover)">
            <Upload className="size-6" />
            Choose a file from your computer
            <input type="file" accept="image/png,image/jpeg,image/gif" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          {uploadErr && <p className="text-sm text-(--g-red)">{uploadErr}</p>}
          {uploads.length > 0 && grid(uploads)}
          <p className="text-xs text-(--g-text-2)">Simulator note: only metadata is stored; small files (under 150 KB) are kept so they can be previewed.</p>
        </div>
      )}
    </GDialog>
  );
}

/** YouTube video picker: simulated search of the brand's channel or paste a URL. */
export function VideoPicker({ label, value, onChange, brand, max, minSeconds, maxSeconds, hint }: { label: ReactNode; value: VideoChoice[]; onChange(v: VideoChoice[]): void; brand: Brand | null; max: number; minSeconds?: number; maxSeconds?: number; hint?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const vids = simulatedYouTubeVideos(brand);
  const add = (v: VideoChoice) => {
    if (minSeconds && v.durationSeconds < minSeconds) return setErr(`Videos must be at least ${minSeconds} seconds long`);
    if (maxSeconds && v.durationSeconds > maxSeconds) return setErr(`Videos must be ${maxSeconds} seconds or shorter for this ad format`);
    if (value.some((x) => x.youtubeVideoId === v.youtubeVideoId)) return setErr("This video is already added");
    setErr(null);
    onChange([...value, v].slice(0, max));
    setOpen(false);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium text-(--g-text)">{label}</p>
        <p className="text-xs text-(--g-text-2)">
          {value.length}/{max}
        </p>
      </div>
      {hint && <p className="text-xs text-(--g-text-2)">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {value.map((v) => (
          <div key={v.youtubeVideoId} className="flex w-56 items-center gap-2 rounded border border-(--g-border) bg-(--g-surface) p-2">
            <span className="flex h-10 w-16 shrink-0 items-center justify-center rounded bg-[#1f2226] text-white">
              <Video className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-(--g-text)">{v.title}</p>
              <p className="text-[10px] text-(--g-text-2)">
                {Math.floor(v.durationSeconds / 60)}:{String(v.durationSeconds % 60).padStart(2, "0")} · {v.orientation.toLowerCase()}
              </p>
            </div>
            <GIconButton label="Remove video" onClick={() => onChange(value.filter((x) => x !== v))}>
              <Trash2 className="size-3.5" />
            </GIconButton>
          </div>
        ))}
        {value.length < max && (
          <button type="button" onClick={() => setOpen(true)} className="flex h-14 w-36 items-center justify-center gap-1 rounded border border-dashed border-(--g-primary) text-xs text-(--g-primary) hover:bg-(--g-hover)">
            <Plus className="size-4" /> Videos
          </button>
        )}
      </div>
      {err && <p className="text-xs text-(--g-red)">{err}</p>}
      <GDialog open={open} onClose={() => setOpen(false)} title="Add a YouTube video" description="Search your YouTube channel (simulated) or paste a video URL." size="lg">
        <div className="mb-4 flex gap-2">
          <GInput placeholder="Paste a YouTube URL or video ID" value={url} onChange={(e) => setUrl(e.target.value)} />
          <GButton
            variant="primary"
            onClick={() => {
              const id = parseYouTubeId(url);
              if (!id) return setErr("Enter a valid YouTube URL");
              add({ youtubeVideoId: id, title: `YouTube video ${id}`, durationSeconds: 30, orientation: "LANDSCAPE" });
              setUrl("");
            }}
          >
            Add
          </GButton>
        </div>
        <div className="space-y-2">
          {vids.map((v) => (
            <button key={v.youtubeVideoId} type="button" onClick={() => add(v)} className="flex w-full items-center gap-3 rounded border border-(--g-border) p-2 text-left hover:bg-(--g-hover)">
              <span className="flex h-12 w-20 items-center justify-center rounded bg-[#1f2226] text-white">
                <Video className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-(--g-text)">{v.title}</span>
                <span className="text-xs text-(--g-text-2)">
                  {Math.floor(v.durationSeconds / 60)}:{String(v.durationSeconds % 60).padStart(2, "0")} · {v.orientation.toLowerCase()} · youtu.be/{v.youtubeVideoId}
                </span>
              </span>
            </button>
          ))}
        </div>
      </GDialog>
    </div>
  );
}

/** Comma/enter separated tag input (search themes, callouts, snippet values). */
export function TagInput({ values, onChange, placeholder, max, maxChars, label, hint }: { values: string[]; onChange(v: string[]): void; placeholder?: string; max: number; maxChars: number; label?: ReactNode; hint?: ReactNode }) {
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const commit = () => {
    const items = draft.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    if (!items.length) return;
    const tooLong = items.find((s) => s.length > maxChars);
    if (tooLong) return setErr(`"${tooLong}" is too long. Use ${maxChars} characters or fewer.`);
    const next = [...values];
    for (const s of items) if (!next.some((x) => x.toLowerCase() === s.toLowerCase())) next.push(s);
    if (next.length > max) return setErr(`You can add up to ${max}`);
    setErr(null);
    onChange(next);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      {label && (
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-medium text-(--g-text)">{label}</p>
          <p className="text-xs text-(--g-text-2)">
            {values.length}/{max}
          </p>
        </div>
      )}
      {hint && <p className="text-xs text-(--g-text-2)">{hint}</p>}
      <div className="flex gap-2">
        <GInput
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          error={err}
        />
        <GButton onClick={commit}>Add</GButton>
      </div>
      {err && <p className="text-xs text-(--g-red)">{err}</p>}
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <GChip key={v} onRemove={() => onChange(values.filter((x) => x !== v))}>
              {v}
            </GChip>
          ))}
        </div>
      )}
    </div>
  );
}

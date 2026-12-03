// Simulated image & video assets. No binaries: SimImage metadata (what Google validates) plus a
// renderable source in `dataUrl` (a bundled brand file path like /brands/<id>/hero.svg, or a
// learner-provided data URL). OWNER: google ui-create.
import { IMAGE_SPECS, IMAGE_FILE_RULES, type Brand, type GoogleAssetFieldType, type ImageAsset, type SimImage, type ImageSpec } from "./engine.ts";

export interface ImageChoice {
  /** Stable key (brand image id or upload id). */
  key: string;
  image: SimImage;
  fieldType: GoogleAssetFieldType;
  /** Existing library asset id when reusing. */
  assetId?: string;
}

export interface VideoChoice {
  youtubeVideoId: string;
  title: string;
  durationSeconds: number;
  orientation: "LANDSCAPE" | "SQUARE" | "VERTICAL";
  assetId?: string;
}

const RATIO_TO_FIELD: Record<string, GoogleAssetFieldType> = {
  "1.91:1": "MARKETING_IMAGE",
  "1:1": "SQUARE_MARKETING_IMAGE",
  "4:5": "PORTRAIT_MARKETING_IMAGE",
  "9:16": "TALL_PORTRAIT_MARKETING_IMAGE",
};

const DIMS: Record<string, [number, number]> = { "1.91:1": [1200, 628], "1:1": [1200, 1200], "4:5": [960, 1200], "9:16": [900, 1600] };

export function brandColors(brand: Brand | null | undefined): { primary: string; secondary: string; accent: string } {
  return brand?.identity?.colors ?? { primary: "#3b49b8", secondary: "#eceefb", accent: "#e2a310" };
}

/** The brand's bundled creatives as selectable image choices (logo included). */
export function brandImageChoices(brand: Brand | null | undefined): ImageChoice[] {
  if (!brand) return [];
  const c = brandColors(brand);
  const out: ImageChoice[] = [];
  const imgs: ImageAsset[] = brand.creatives?.images ?? [];
  for (const im of imgs) {
    const [w, h] = DIMS[im.aspect] ?? [im.width, im.height];
    out.push({
      key: `brand:${im.id}`,
      fieldType: RATIO_TO_FIELD[im.aspect] ?? "SQUARE_MARKETING_IMAGE",
      image: { width: w, height: h, fileSizeBytes: 180_000 + (w * h) / 20, mimeType: "image/png", alt: im.alt, placeholder: { background: c.primary, foreground: "#ffffff", glyph: brand.name.charAt(0) }, dataUrl: im.path },
    });
  }
  const logo = brand.identity?.logo;
  if (logo) {
    out.push({
      key: `brand:${brand.id}:logo`,
      fieldType: "LOGO",
      image: { width: 1200, height: 1200, fileSizeBytes: 90_000, mimeType: "image/png", alt: `${brand.name} logo`, placeholder: { background: "#ffffff", foreground: c.primary, glyph: brand.name.charAt(0) }, dataUrl: logo },
    });
    out.push({
      key: `brand:${brand.id}:logo-landscape`,
      fieldType: "LANDSCAPE_LOGO",
      image: { width: 1200, height: 300, fileSizeBytes: 60_000, mimeType: "image/png", alt: `${brand.name} landscape logo`, placeholder: { background: "#ffffff", foreground: c.primary, glyph: brand.name }, dataUrl: logo },
    });
  }
  return out;
}

export function specForField(f: GoogleAssetFieldType): ImageSpec {
  switch (f) {
    case "MARKETING_IMAGE":
    case "AD_IMAGE":
      return IMAGE_SPECS.LANDSCAPE;
    case "PORTRAIT_MARKETING_IMAGE":
      return IMAGE_SPECS.PORTRAIT;
    case "TALL_PORTRAIT_MARKETING_IMAGE":
      return IMAGE_SPECS.TALL_PORTRAIT;
    case "LOGO":
    case "BUSINESS_LOGO":
      return IMAGE_SPECS.LOGO_SQUARE;
    case "LANDSCAPE_LOGO":
      return IMAGE_SPECS.LOGO_LANDSCAPE;
    default:
      return IMAGE_SPECS.SQUARE;
  }
}

/** Validate an image against Google's rules for a field (ratio within 1%, minimum size, file size, format). */
export function validateImage(img: SimImage, field: GoogleAssetFieldType): string | null {
  const s = specForField(field);
  if (!(IMAGE_FILE_RULES.formats as readonly string[]).includes(img.mimeType) && img.mimeType !== "image/gif") return "Use a JPG or PNG image";
  if (img.fileSizeBytes > IMAGE_FILE_RULES.maxFileSizeBytes) return "Image file must be 5,120 KB or smaller";
  const want = s.ratio[0] / s.ratio[1];
  const have = img.width / img.height;
  if (Math.abs(have - want) / want > s.ratioTolerance) return `Image aspect ratio must be ${s.label.replace(/^.*\(|\)$/g, "")}`;
  if (img.width < s.minimum[0] || img.height < s.minimum[1]) return `Image is too small. Minimum size is ${s.minimum[0]} x ${s.minimum[1]}.`;
  return null;
}

/** Best field type for an uploaded image's dimensions. */
export function fieldForDimensions(w: number, h: number, logo = false): GoogleAssetFieldType {
  const r = w / h;
  if (logo) return r > 2.5 ? "LANDSCAPE_LOGO" : "LOGO";
  if (Math.abs(r - 1.91) < 0.05) return "MARKETING_IMAGE";
  if (Math.abs(r - 0.8) < 0.02) return "PORTRAIT_MARKETING_IMAGE";
  if (Math.abs(r - 0.5625) < 0.02) return "TALL_PORTRAIT_MARKETING_IMAGE";
  return "SQUARE_MARKETING_IMAGE";
}

/** Simulated YouTube search results for the brand (fictional videos; ids are stable). */
export function simulatedYouTubeVideos(brand: Brand | null | undefined): VideoChoice[] {
  const name = brand?.name ?? "Your brand";
  const slug = (brand?.id ?? "brand").replace(/[^a-z0-9]/gi, "").slice(0, 6).padEnd(6, "x");
  return [
    { youtubeVideoId: `${slug}A1b2C3d`.slice(0, 11), title: `${name} | 30s brand spot`, durationSeconds: 30, orientation: "LANDSCAPE" },
    { youtubeVideoId: `${slug}Q9w8E7r`.slice(0, 11), title: `${name} | 15s product demo`, durationSeconds: 15, orientation: "LANDSCAPE" },
    { youtubeVideoId: `${slug}Z5x4C3v`.slice(0, 11), title: `${name} | 6s bumper`, durationSeconds: 6, orientation: "LANDSCAPE" },
    { youtubeVideoId: `${slug}M1n2B3v`.slice(0, 11), title: `${name} | Shorts: 20s vertical`, durationSeconds: 20, orientation: "VERTICAL" },
    { youtubeVideoId: `${slug}K7j6H5g`.slice(0, 11), title: `${name} | Customer story (2:05)`, durationSeconds: 125, orientation: "LANDSCAPE" },
    { youtubeVideoId: `${slug}P0o9I8u`.slice(0, 11), title: `${name} | Square social cut 10s`, durationSeconds: 10, orientation: "SQUARE" },
  ];
}

/** Parse a YouTube URL or id typed by the learner. */
export function parseYouTubeId(input: string): string | null {
  const t = input.trim();
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/);
  if (m) return m[1]!;
  return /^[A-Za-z0-9_-]{11}$/.test(t) ? t : null;
}

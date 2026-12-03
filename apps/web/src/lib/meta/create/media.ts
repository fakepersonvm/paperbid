"use client";
// OWNER: meta ui-create. Browser-side media preparation for the simulated media library.
// Real Ads Manager accepts JPG/PNG up to 30 MB (min 600 px) and videos up to 4 GB (spec MEDIA_SPECS,
// verified 2026-11). SimState must stay small, so images are re-encoded to a data URL under 200 KB
// (MEDIA_SPECS.image.simMaxDataUrlBytes) and videos are stored as a thumbnail frame plus their real
// width, height, duration and size; the sim never stores the video file itself.

import { MEDIA_SPECS } from "./engine";

export interface PreparedImage {
  name: string;
  src: string;
  width: number;
  height: number;
  bytes: number;
  /** The original file's pixel size and bytes (what Meta would see). */
  originalWidth: number;
  originalHeight: number;
  originalBytes: number;
}

export interface PreparedVideo {
  title: string;
  src: string;
  thumbnailSrc: string;
  width: number;
  height: number;
  durationSec: number;
  bytes: number;
}

const MAX_DATA_URL = MEDIA_SPECS.image.simMaxDataUrlBytes * 0.95;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("We couldn't read this image. Use a JPG or PNG file."));
    img.src = url;
  });
}

const dataUrlBytes = (u: string) => Math.round((u.length - u.indexOf(",") - 1) * 0.75);

/** Re-encode an uploaded image to a small JPEG data URL, keeping the original dimensions as metadata. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!(MEDIA_SPECS.image.fileTypes as readonly string[]).includes(ext) && !file.type.startsWith("image/")) throw new Error("Use a JPG or PNG image.");
  if (file.size > MEDIA_SPECS.image.maxBytes) throw new Error("Images can be up to 30 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const ow = img.naturalWidth;
    const oh = img.naturalHeight;
    let scale = Math.min(1, 1080 / Math.max(ow, oh));
    let quality = 0.82;
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.max(1, Math.round(ow * scale));
      const h = Math.max(1, Math.round(oh * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Your browser can't process images.");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL("image/jpeg", quality);
      if (out.length <= MAX_DATA_URL / 0.75) {
        return { name: file.name, src: out, width: ow, height: oh, bytes: file.size, originalWidth: ow, originalHeight: oh, originalBytes: file.size };
      }
      if (quality > 0.55) quality -= 0.12;
      else scale *= 0.8;
    }
    throw new Error("This image is too detailed to store in the simulator. Try a smaller image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Read a video's metadata and grab a thumbnail frame (the file itself isn't stored). */
export async function prepareVideo(file: File): Promise<PreparedVideo> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!(MEDIA_SPECS.video.fileTypes as readonly string[]).includes(ext) && !file.type.startsWith("video/")) throw new Error("Use an MP4, MOV or GIF video.");
  if (file.size > MEDIA_SPECS.video.maxBytes) throw new Error("Videos can be up to 4 GB.");
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "metadata";
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("We couldn't read this video."));
    });
    const durationSec = Number.isFinite(video.duration) ? Math.max(1, Math.round(video.duration * 10) / 10) : 15;
    const width = video.videoWidth || 1080;
    const height = video.videoHeight || 1920;
    video.currentTime = Math.min(1, durationSec / 3);
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      setTimeout(resolve, 1500);
    });
    const scale = Math.min(1, 720 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    let thumb = "";
    if (ctx) {
      ctx.fillStyle = "#111";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        // cross-origin or codec issue: keep the dark frame
      }
      thumb = canvas.toDataURL("image/jpeg", 0.6);
      if (dataUrlBytes(thumb) > MAX_DATA_URL) thumb = canvas.toDataURL("image/jpeg", 0.35);
    }
    // The video file isn't stored: src is a simulated library path, the thumbnail is a real frame.
    return { title: file.name, src: `/sim-media/uploads/${encodeURIComponent(file.name)}`, thumbnailSrc: thumb, width, height, durationSec, bytes: file.size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Aspect label for an image size ("1:1", "4:5", "9:16", "1.91:1", or the raw ratio). */
export function aspectLabel(w: number, h: number): string {
  const r = w / h;
  const known: [string, number][] = [
    ["1:1", 1],
    ["4:5", 0.8],
    ["9:16", 0.5625],
    ["1.91:1", 1.91],
    ["16:9", 16 / 9],
  ];
  const hit = known.find(([, v]) => Math.abs(v - r) < 0.03);
  return hit ? hit[0] : `${r.toFixed(2)}:1`;
}

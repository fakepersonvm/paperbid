// Usage: node scripts/halftone.mjs <src> <out.png|.webp> <x,y,w,h crop> <outWidth> <cellPx> <gamma> <lift> [#keyHex]
// Halftone plate generator: renders a source image as round black dots on the page's cream stock.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const [src, out, crop, outW, cell, gamma, lift, keyHex] = process.argv.slice(2);
const [cx, cy, cw, ch] = crop.split(",").map(Number);
const b = await chromium.launch({ headless: true });
const p = await b.newPage();
const data = "data:image/" + (src.endsWith(".png") ? "png" : "jpeg") + ";base64," + readFileSync(src).toString("base64");
const png = await p.evaluate(async ({ data, cx, cy, cw, ch, outW, cell, gamma, lift, webp, keyHex }) => {
  const img = new Image(); img.src = data; await img.decode();
  const W = outW, H = Math.round(outW * ch / cw);
  const s = document.createElement("canvas"); s.width = W; s.height = H;
  const sx = s.getContext("2d"); sx.drawImage(img, cx, cy, cw, ch, 0, 0, W, H);
  const img2 = sx.getImageData(0, 0, W, H); const px = img2.data;
  if (keyHex) {
    // Key out a flat studio background and the white cut-out rim that hugs the subject: both become a light ground.
    const kr = parseInt(keyHex.slice(1, 3), 16), kg = parseInt(keyHex.slice(3, 5), 16), kb = parseInt(keyHex.slice(5, 7), 16);
    const isKey = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) { const d = Math.abs(px[i*4]-kr) + Math.abs(px[i*4+1]-kg) + Math.abs(px[i*4+2]-kb); if (d < 90) isKey[i] = 1; }
    const R = Math.max(2, Math.round(W / 40));
    const near = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isKey[y*W+x]) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const X = x+dx, Y = y+dy; if (X>=0&&Y>=0&&X<W&&Y<H) near[Y*W+X] = 1; }
    for (let i = 0; i < W * H; i++) {
      const r = px[i*4], g = px[i*4+1], b = px[i*4+2]; const white = r > 200 && g > 200 && b > 200;
      if (isKey[i] || (near[i] && (white || (b - r > 25 && r + g + b > 330)))) { px[i*4] = px[i*4+1] = px[i*4+2] = 222; }
    }
    sx.putImageData(img2, 0, 0);
  }
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"); x.fillStyle = "#f2ede2"; x.fillRect(0, 0, W, H); x.fillStyle = "#131116";
  // 45-degree screen, like a newspaper plate
  const ang = Math.PI / 4, ca = Math.cos(ang), sa = Math.sin(ang), R = Math.hypot(W, H);
  for (let u = -R; u < R; u += cell) for (let v = -R; v < R; v += cell) {
    const X = u * ca - v * sa + W / 2, Y = u * sa + v * ca + H / 2;
    if (X < -cell || Y < -cell || X > W + cell || Y > H + cell) continue;
    const ix = Math.min(W - 1, Math.max(0, Math.round(X))), iy = Math.min(H - 1, Math.max(0, Math.round(Y)));
    const i = (iy * W + ix) * 4; let l = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    l = Math.min(1, l + lift); const dark = Math.pow(1 - l, gamma);
    const r = (cell / 2) * Math.SQRT2 * Math.sqrt(dark);
    if (r > 0.25) { x.beginPath(); x.arc(X, Y, r, 0, Math.PI * 2); x.fill(); }
  }
  return c.toDataURL(webp ? "image/webp" : "image/png", 0.86);
}, { data, cx, cy, cw, ch, outW: +outW, cell: +cell, gamma: +gamma, lift: +lift, webp: out.endsWith(".webp"), keyHex: keyHex ?? null });
writeFileSync(out, Buffer.from(png.split(",")[1], "base64"));
await b.close();

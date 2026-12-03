// OWNER: market team. Generates the original SVG creatives in apps/web/public/brands/<brandId>/
// for every image referenced by the fictional brands (logos, product shots, lifestyle scenes,
// promo tiles) plus the _generic set used by bring-your-own brands.
//
// Run from the repo root:  node apps/web/src/lib/market/assets/generate-brand-svgs.mjs
// Deterministic: re-running produces identical files. No real brand marks are used.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FICTIONAL_BRANDS, LEGACY_TEMPLATE_IDS } from "@paperbid/engine/market";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "../../../../public/brands");

// Renamed templates keep their original id as the art seed (like BrandSpec.hashKey), so shapes and colors don't change.
const ORIGINAL_ID = Object.fromEntries(Object.entries(LEGACY_TEMPLATE_IDS).map(([old, cur]) => [cur, old]));
const artSeed = (brand) => ORIGINAL_ID[brand.id] ?? brand.id;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mix(hex, other, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex);
  const b = p(other);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const onColor = (hex) => (luminance(hex) > 0.55 ? "#16181d" : "#ffffff");

function initials(name) {
  const w = name.replace(/[^A-Za-z0-9 &']/g, "").split(/\s+/).filter((x) => x && x !== "&");
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0][0]).toUpperCase();
}

function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

function svg(w, h, body, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${body}</svg>\n`;
}

// ---------- Product illustrations (drawn around a 400x400 box centered at 0,0) ----------

const SHAPES = {
  jacket: (c) => `<path d="M-120,-150 L-40,-175 Q0,-140 40,-175 L120,-150 L190,40 L140,60 L120,-30 L120,170 L-120,170 L-120,-30 L-140,60 L-190,40 Z" fill="${c.main}"/><path d="M0,-150 L0,170" stroke="${c.dark}" stroke-width="6"/><path d="M-40,-175 Q0,-110 40,-175" fill="${c.dark}"/><rect x="-95" y="40" width="55" height="8" rx="4" fill="${c.dark}"/><rect x="40" y="40" width="55" height="8" rx="4" fill="${c.dark}"/>`,
  puffer: (c) => `<path d="M-125,-150 L-40,-175 Q0,-140 40,-175 L125,-150 L190,50 L140,65 L125,-20 L125,170 L-125,170 L-125,-20 L-140,65 L-190,50 Z" fill="${c.main}"/>${[-100, -40, 20, 80, 140].map((y) => `<path d="M-125,${y} Q0,${y + 18} 125,${y}" stroke="${c.dark}" stroke-width="5" fill="none" opacity=".55"/>`).join("")}<path d="M0,-150 L0,170" stroke="${c.dark}" stroke-width="6"/>`,
  vest: (c) => `<path d="M-110,-160 L-40,-175 Q0,-130 40,-175 L110,-160 L120,170 L-120,170 Z" fill="${c.main}"/>${[-90, -20, 50, 120].map((y) => `<path d="M-115,${y} Q0,${y + 16} 115,${y}" stroke="${c.dark}" stroke-width="5" fill="none" opacity=".5"/>`).join("")}<path d="M0,-150 L0,170" stroke="${c.dark}" stroke-width="6"/>`,
  tee: (c) => `<path d="M-60,-170 Q0,-130 60,-170 L170,-110 L130,-40 L95,-60 L95,170 L-95,170 L-95,-60 L-130,-40 L-170,-110 Z" fill="${c.main}"/><path d="M-60,-170 Q0,-120 60,-170" fill="none" stroke="${c.dark}" stroke-width="8"/>`,
  hoodie: (c) => `<path d="M-70,-150 Q0,-230 70,-150 L170,-90 L190,70 L140,80 L115,-20 L115,170 L-115,170 L-115,-20 L-140,80 L-190,70 L-170,-90 Z" fill="${c.main}"/><path d="M-60,-150 Q0,-80 60,-150" fill="${c.dark}"/><rect x="-70" y="40" width="140" height="70" rx="14" fill="${c.dark}" opacity=".35"/>`,
  jogger: (c) => `<path d="M-110,-170 L110,-170 L120,150 L120,175 L30,175 L10,-40 L-10,-40 L-30,175 L-120,175 L-120,150 Z" fill="${c.main}"/><rect x="-110" y="-170" width="220" height="30" fill="${c.dark}"/><rect x="-122" y="150" width="92" height="25" fill="${c.dark}"/><rect x="30" y="150" width="92" height="25" fill="${c.dark}"/>`,
  pouch: (c) => `<path d="M-120,-150 L120,-150 L135,160 Q0,185 -135,160 Z" fill="${c.main}"/><rect x="-120" y="-170" width="240" height="30" rx="6" fill="${c.dark}"/><rect x="-85" y="-60" width="170" height="120" rx="14" fill="${c.light}"/><circle cx="0" cy="0" r="34" fill="${c.accent}"/>`,
  bottle: (c) => `<rect x="-55" y="-185" width="110" height="45" rx="10" fill="${c.dark}"/><rect x="-95" y="-145" width="190" height="320" rx="40" fill="${c.main}"/><rect x="-95" y="-50" width="190" height="130" fill="${c.light}"/><circle cx="0" cy="15" r="30" fill="${c.accent}"/>`,
  tub: (c) => `<rect x="-140" y="-150" width="280" height="45" rx="12" fill="${c.dark}"/><path d="M-130,-105 L130,-105 L115,170 L-115,170 Z" fill="${c.main}"/><rect x="-100" y="-40" width="200" height="110" rx="12" fill="${c.light}"/>`,
  box: (c) => `<path d="M-160,-60 L0,-140 L160,-60 L160,130 L0,200 L-160,130 Z" fill="${c.main}"/><path d="M-160,-60 L0,20 L160,-60" fill="none" stroke="${c.dark}" stroke-width="6"/><path d="M0,20 L0,200" stroke="${c.dark}" stroke-width="6"/><path d="M-80,-100 L80,-20" stroke="${c.accent}" stroke-width="18"/>`,
  card: (c) => `<rect x="-190" y="-120" width="380" height="240" rx="26" fill="${c.main}"/><rect x="-160" y="-80" width="120" height="18" rx="9" fill="${c.light}"/><rect x="-160" y="-45" width="220" height="12" rx="6" fill="${c.light}" opacity=".6"/><rect x="-160" y="40" width="80" height="50" rx="10" fill="${c.accent}"/><circle cx="140" cy="70" r="26" fill="${c.light}" opacity=".7"/>`,
  phone: (c) => `<rect x="-110" y="-200" width="220" height="400" rx="36" fill="${c.dark}"/><rect x="-96" y="-180" width="192" height="360" rx="26" fill="${c.light}"/><path d="M-70,90 Q-30,-40 0,20 T70,-80" stroke="${c.main}" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="70" cy="-80" r="14" fill="${c.accent}"/><rect x="-70" y="120" width="140" height="34" rx="17" fill="${c.main}"/>`,
  plate: (c) => `<ellipse cx="0" cy="40" rx="200" ry="120" fill="${c.light}"/><ellipse cx="0" cy="40" rx="160" ry="92" fill="#ffffff" opacity=".7"/>${[-80, 0, 80].map((x) => `<path d="M${x - 55},40 Q${x},-70 ${x + 55},40 Z" fill="${c.main}"/><path d="M${x - 40},20 Q${x},-35 ${x + 40},20" stroke="${c.accent}" stroke-width="10" fill="none"/>`).join("")}`,
  glass: (c) => `<path d="M-130,-150 L130,-150 L20,0 L20,140 L80,170 L-80,170 L-20,140 L-20,0 Z" fill="${c.light}"/><path d="M-105,-125 L105,-125 L10,-5 L-10,-5 Z" fill="${c.main}"/><circle cx="105" cy="-140" r="40" fill="${c.accent}"/><circle cx="105" cy="-140" r="22" fill="${c.light}" opacity=".6"/>`,
  wrench: (c) => `<circle cx="0" cy="0" r="180" fill="${c.light}"/><path d="M-120,120 L40,-40" stroke="${c.main}" stroke-width="44" stroke-linecap="round"/><circle cx="70" cy="-70" r="62" fill="${c.main}"/><circle cx="70" cy="-70" r="26" fill="${c.light}"/><rect x="60" y="-150" width="40" height="60" fill="${c.light}"/>`,
  heater: (c) => `<rect x="-95" y="-185" width="190" height="370" rx="60" fill="${c.main}"/><rect x="-60" y="-40" width="120" height="70" rx="10" fill="${c.light}"/><circle cx="0" cy="110" r="22" fill="${c.accent}"/><rect x="-50" y="-215" width="20" height="40" fill="${c.dark}"/><rect x="30" y="-215" width="20" height="40" fill="${c.dark}"/>`,
  drop: (c) => `<circle cx="0" cy="0" r="180" fill="${c.light}"/><path d="M0,-150 Q110,0 100,60 A100,100 0 1 1 -100,60 Q-110,0 0,-150 Z" fill="${c.main}"/><path d="M-40,60 A45,45 0 0 0 10,105" stroke="${c.light}" stroke-width="12" fill="none" stroke-linecap="round"/>`,
  house: (c) => `<path d="M-170,0 L0,-160 L170,0" fill="none" stroke="${c.main}" stroke-width="26" stroke-linejoin="round"/><rect x="-130" y="0" width="260" height="170" fill="${c.main}"/><rect x="-35" y="70" width="70" height="100" rx="8" fill="${c.light}"/><rect x="-105" y="30" width="50" height="50" rx="6" fill="${c.light}"/><rect x="55" y="30" width="50" height="50" rx="6" fill="${c.light}"/><path d="M120,-150 l12,30 l30,12 l-30,12 l-12,30 l-12,-30 l-30,-12 l30,-12 Z" fill="${c.accent}"/>`,
  sparkle: (c) => `<circle cx="0" cy="0" r="180" fill="${c.light}"/><path d="M0,-130 l30,100 l100,30 l-100,30 l-30,100 l-30,-100 l-100,-30 l100,-30 Z" fill="${c.main}"/><path d="M110,-110 l12,30 l30,12 l-30,12 l-12,30 l-12,-30 l-30,-12 l30,-12 Z" fill="${c.accent}"/>`,
  doc: (c) => `<rect x="-140" y="-180" width="280" height="360" rx="20" fill="${c.light}"/>${[-120, -80, -40, 0].map((y, i) => `<rect x="-100" y="${y}" width="${200 - i * 30}" height="16" rx="8" fill="${c.main}" opacity="${1 - i * 0.18}"/>`).join("")}<circle cx="60" cy="100" r="50" fill="${c.accent}"/><path d="M38,100 l16,16 l30,-34" stroke="${c.light}" stroke-width="12" fill="none" stroke-linecap="round"/>`,
  key: (c) => `<circle cx="-70" cy="-40" r="80" fill="${c.main}"/><circle cx="-70" cy="-40" r="32" fill="${c.light}"/><path d="M0,0 L170,170" stroke="${c.main}" stroke-width="38" stroke-linecap="round"/><path d="M110,110 l40,-40 M150,150 l30,-30" stroke="${c.main}" stroke-width="28" stroke-linecap="round"/>`,
  laptop: (c) => `<rect x="-170" y="-130" width="340" height="220" rx="16" fill="${c.dark}"/><rect x="-150" y="-110" width="300" height="180" rx="8" fill="${c.light}"/><path d="M-210,100 L210,100 L180,140 L-180,140 Z" fill="${c.main}"/>${[-80, -50, -20].map((y, i) => `<rect x="-120" y="${y}" width="${220 - i * 50}" height="14" rx="7" fill="${c.main}"/>`).join("")}<rect x="-120" y="20" width="90" height="30" rx="15" fill="${c.accent}"/>`,
  pen: (c) => `<circle cx="0" cy="0" r="180" fill="${c.light}"/><path d="M-110,110 L60,-60 L110,-10 L-60,160 L-130,170 Z" fill="${c.main}"/><path d="M60,-60 L90,-90 Q110,-110 130,-90 L140,-80 Q160,-60 140,-40 L110,-10" fill="${c.accent}"/>`,
  bowl: (c) => `<ellipse cx="0" cy="-10" rx="190" ry="50" fill="${c.dark}"/><ellipse cx="0" cy="-20" rx="160" ry="36" fill="${c.accent}"/><path d="M-190,-10 Q-170,150 0,160 Q170,150 190,-10 Z" fill="${c.main}"/><path d="M-60,70 l20,-20 l20,20 m40,-20 l20,-20 l20,20" stroke="${c.light}" stroke-width="10" fill="none" stroke-linecap="round"/>`,
  bone: (c) => `<circle cx="0" cy="0" r="180" fill="${c.light}"/><g transform="rotate(-30)"><rect x="-120" y="-28" width="240" height="56" rx="28" fill="${c.main}"/>${[[-120, -30], [-120, 30], [120, -30], [120, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="42" fill="${c.main}"/>`).join("")}</g>`,
  bag: (c) => `<path d="M-130,-110 L130,-110 L150,170 L-150,170 Z" fill="${c.main}"/><path d="M-60,-110 Q-60,-190 0,-190 Q60,-190 60,-110" stroke="${c.dark}" stroke-width="16" fill="none"/><rect x="-80" y="-20" width="160" height="100" rx="14" fill="${c.light}"/>`,
  van: (c) => `<rect x="-200" y="-80" width="300" height="170" rx="20" fill="${c.main}"/><path d="M100,-40 L170,-40 L210,20 L210,90 L100,90 Z" fill="${c.main}"/><path d="M110,-25 L160,-25 L190,20 L110,20 Z" fill="${c.light}"/><circle cx="-120" cy="95" r="38" fill="${c.dark}"/><circle cx="140" cy="95" r="38" fill="${c.dark}"/><rect x="-170" y="-40" width="200" height="40" rx="8" fill="${c.light}"/>`,
};

function shapeFor(p) {
  const t = (p.title + " " + p.productType).toLowerCase();
  const rules = [
    [/puffer/, "puffer"], [/vest/, "vest"], [/rain|shell|jacket|fleece|outerwear/, "jacket"], [/hoodie/, "hoodie"], [/tee|t-shirt|base layer|crew/, "tee"], [/jogger/, "jogger"],
    [/greens|collagen|electrolyte|powder/, "pouch"], [/capsule|magnesium|ashwagandha/, "bottle"], [/bundle/, "box"],
    [/drain|toilet|fixture|sewer|emergency/, "wrench"], [/water heater|tankless/, "heater"], [/leak|slab/, "drop"],
    [/plan|starter|growth|scale|remitrove/, "card"], [/premium|monthly|lifetime|subscriptions/, "phone"],
    [/taco|plate|brunch|chilaquiles|queso|catering|kit/, "plate"], [/margarita|bar/, "glass"], [/gift card/, "card"],
    [/loan|refinance|program|purchase/, "key"], [/fha|va loan|cash-out/, "doc"],
    [/course|accelerator|coaching|masterclass/, "laptop"], [/swipe|digital/, "pen"],
    [/recipe|fresh food|starter box/, "bowl"], [/treat|chews|supplement/, "bone"],
    [/clean|turnover|recurring|holiday prep|move/, "house"],
  ];
  for (const [re, s] of rules) if (re.test(t)) return s;
  return "bag";
}

function palette(brand, seed) {
  const { primary, secondary, accent } = brand.identity.colors;
  const variants = [primary, accent, mix(primary, accent, 0.5), mix(primary, "#ffffff", 0.25)];
  const color = brand.catalog.find((p) => p.sku === seed)?.attributes?.color?.toLowerCase();
  const named = { sage: "#8FA88A", navy: "#23395D", black: "#222428", oat: "#D9CBB1", white: "#F2F0EA", clay: "#C47A5A", forest: "#2F5D46", charcoal: "#3B3F45", slate: "#5B6B7A", rust: "#B5532D" };
  const main = (color && named[color]) || variants[hashStr(seed) % variants.length];
  return { main, dark: mix(main, "#000000", 0.35), light: mix(secondary, "#ffffff", 0.5), accent, primary, secondary };
}

function productSvg(brand, p) {
  const c = palette(brand, p.sku);
  const bg1 = mix(brand.identity.colors.secondary, "#ffffff", 0.3);
  const bg2 = mix(brand.identity.colors.secondary, brand.identity.colors.primary, 0.12);
  const shape = SHAPES[shapeFor(p)](c);
  const price = p.price > 0 ? `$${(p.salePrice ?? p.price).toLocaleString("en-US", { minimumFractionDigits: p.price % 1 ? 2 : 0 })}` : "Get a quote";
  const lines = wrap(p.title, 26);
  const id = "g" + (hashStr(p.sku) % 100000);
  return svg(
    1080,
    1080,
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs>` +
      `<rect width="1080" height="1080" fill="url(#${id})"/>` +
      `<ellipse cx="540" cy="780" rx="300" ry="40" fill="#000" opacity=".08"/>` +
      `<g transform="translate(540 500) scale(1.35)">${shape}</g>` +
      `<g font-family="${FONT}">` +
      lines.map((l, i) => `<text x="72" y="${900 + i * 46}" font-size="40" font-weight="700" fill="${brand.identity.colors.primary}">${esc(l)}</text>`).join("") +
      `<rect x="${1080 - 72 - Math.max(150, price.length * 26)}" y="66" width="${Math.max(150, price.length * 26)}" height="68" rx="34" fill="${brand.identity.colors.accent}"/>` +
      `<text x="${1080 - 72 - Math.max(150, price.length * 26) / 2}" y="112" font-size="34" font-weight="800" fill="#fff" text-anchor="middle">${esc(price)}</text>` +
      (p.salePrice ? `<text x="${1080 - 72 - Math.max(150, price.length * 26) / 2}" y="170" font-size="28" fill="${brand.identity.colors.primary}" text-anchor="middle" text-decoration="line-through" opacity=".6">$${p.price}</text>` : "") +
      (p.availability === "out_of_stock" ? `<rect x="72" y="66" width="250" height="60" rx="30" fill="#2b2b2b"/><text x="197" y="106" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">Sold out</text>` : "") +
      `<text x="72" y="1030" font-size="26" font-weight="600" fill="${brand.identity.colors.primary}" opacity=".55" letter-spacing="3">${esc(brand.name.toUpperCase())}</text></g>`,
    p.title,
  );
}

function logoSvg(brand) {
  const { primary, secondary, accent } = brand.identity.colors;
  const ini = initials(brand.name);
  const shape = hashStr(artSeed(brand)) % 3;
  const mark =
    shape === 0
      ? `<rect x="56" y="56" width="400" height="400" rx="96" fill="${primary}"/>`
      : shape === 1
        ? `<circle cx="256" cy="256" r="210" fill="${primary}"/>`
        : `<path d="M256,46 L466,256 L256,466 L46,256 Z" fill="${primary}"/>`;
  return svg(
    512,
    512,
    `<rect width="512" height="512" fill="${mix(secondary, "#ffffff", 0.4)}"/>${mark}<circle cx="372" cy="140" r="34" fill="${accent}"/>` +
      `<text x="256" y="300" font-family="${FONT}" font-size="${ini.length > 1 ? 150 : 190}" font-weight="800" fill="${onColor(primary)}" text-anchor="middle" letter-spacing="-4">${esc(ini)}</text>`,
    `${brand.name} logo`,
  );
}

function sceneBody(brand, w, h, headline, sub, kind) {
  const { primary, secondary, accent } = brand.identity.colors;
  const seed = hashStr(artSeed(brand) + kind);
  const sky = mix(secondary, "#ffffff", 0.2);
  const hill1 = mix(primary, secondary, 0.35);
  const hill2 = primary;
  const sunX = w * (0.62 + (seed % 20) / 100);
  const sunY = h * 0.3;
  const r = Math.min(w, h) * 0.12;
  const gid = "s" + (seed % 100000);
  const lines = wrap(headline, Math.max(14, Math.round(w / 48)));
  const fs = Math.round(Math.min(w, h) * (kind === "banner" ? 0.075 : 0.08));
  const textY = kind === "story" ? h * 0.62 : h * 0.66;
  const product = brand.catalog[seed % Math.max(1, brand.catalog.length)];
  const icon = product ? SHAPES[shapeFor(product)](palette(brand, product.sku)) : "";
  const iconScale = Math.min(w, h) / 1300;
  const iconX = kind === "banner" ? w * 0.78 : w * 0.5;
  const iconY = kind === "banner" ? h * 0.45 : kind === "story" ? h * 0.36 : h * 0.34;
  return (
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${mix(sky, accent, 0.25)}"/></linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#${gid})"/>` +
    `<circle cx="${sunX}" cy="${sunY}" r="${r}" fill="${accent}" opacity=".85"/>` +
    `<path d="M0,${h * 0.58} Q${w * 0.25},${h * 0.46} ${w * 0.5},${h * 0.56} T${w},${h * 0.52} L${w},${h} L0,${h} Z" fill="${hill1}" opacity=".7"/>` +
    `<path d="M0,${h * 0.68} Q${w * 0.3},${h * 0.58} ${w * 0.6},${h * 0.68} T${w},${h * 0.64} L${w},${h} L0,${h} Z" fill="${hill2}"/>` +
    (kind === "banner" ? "" : `<g transform="translate(${iconX} ${iconY}) scale(${iconScale * 1.25})" opacity=".96">${icon}</g>`) +
    (kind === "banner" ? `<g transform="translate(${iconX} ${iconY}) scale(${iconScale * 1.4})">${icon}</g>` : "") +
    `<g font-family="${FONT}" fill="${onColor(primary)}">` +
    lines.map((l, i) => `<text x="${w * 0.07}" y="${textY + i * fs * 1.15}" font-size="${fs}" font-weight="800">${esc(l)}</text>`).join("") +
    wrap(sub, Math.round(w / (fs * 0.26)))
      .slice(0, 2)
      .map((l, i) => `<text x="${w * 0.07}" y="${textY + lines.length * fs * 1.15 + fs * 0.3 + i * fs * 0.58}" font-size="${Math.round(fs * 0.45)}" font-weight="500" opacity=".9">${esc(l)}</text>`)
      .join("") +
    `</g>` +
    `<g transform="translate(${w * 0.07} ${h * 0.06})"><rect width="${Math.min(w, h) * 0.1}" height="${Math.min(w, h) * 0.1}" rx="${Math.min(w, h) * 0.025}" fill="${primary}"/><text x="${Math.min(w, h) * 0.05}" y="${Math.min(w, h) * 0.068}" font-family="${FONT}" font-size="${Math.min(w, h) * 0.045}" font-weight="800" fill="${onColor(primary)}" text-anchor="middle">${esc(initials(brand.name))}</text>` +
    `<text x="${Math.min(w, h) * 0.13}" y="${Math.min(w, h) * 0.065}" font-family="${FONT}" font-size="${Math.min(w, h) * 0.04}" font-weight="700" fill="${primary}">${esc(brand.name)}</text></g>`
  );
}

function promoSvg(brand, alt, w, h) {
  const { primary, secondary, accent } = brand.identity.colors;
  const [main, ...rest] = alt.split(":");
  const offer = rest.join(":").trim() || main;
  const lines = wrap(offer, 16);
  return svg(
    w,
    h,
    `<rect width="${w}" height="${h}" fill="${primary}"/>` +
      `<circle cx="${w * 0.85}" cy="${h * 0.15}" r="${w * 0.28}" fill="${accent}" opacity=".9"/>` +
      `<circle cx="${w * 0.1}" cy="${h * 0.95}" r="${w * 0.22}" fill="${mix(primary, secondary, 0.25)}"/>` +
      `<g font-family="${FONT}" fill="${onColor(primary)}">` +
      (rest.length ? `<text x="${w * 0.08}" y="${h * 0.3}" font-size="${w * 0.045}" font-weight="700" letter-spacing="4">${esc(main.toUpperCase())}</text>` : "") +
      lines.map((l, i) => `<text x="${w * 0.08}" y="${h * 0.45 + i * w * 0.1}" font-size="${w * 0.09}" font-weight="900">${esc(l)}</text>`).join("") +
      `<rect x="${w * 0.08}" y="${h * 0.8}" width="${w * 0.36}" height="${h * 0.085}" rx="${h * 0.042}" fill="${accent}"/>` +
      `<text x="${w * 0.26}" y="${h * 0.855}" font-size="${w * 0.035}" font-weight="800" text-anchor="middle" fill="#fff">${esc(brand.creatives.ctas[0] === "CALL_NOW" ? "Call now" : brand.creatives.ctas[0]?.includes("BOOK") ? "Book now" : brand.creatives.ctas[0]?.includes("INSTALL") ? "Install now" : brand.creatives.ctas[0]?.includes("QUOTE") ? "Get quote" : "Shop now")}</text>` +
      `<text x="${w * 0.92}" y="${h * 0.94}" font-size="${w * 0.03}" font-weight="700" text-anchor="end" opacity=".8">${esc(brand.name)}</text></g>`,
    alt,
  );
}

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

let count = 0;
for (const brand of FICTIONAL_BRANDS) {
  const dir = join(OUT, brand.id);
  write(join(dir, "logo.svg"), logoSvg(brand));
  count++;
  for (const p of brand.catalog) {
    write(join(OUT, p.image.replace(/^\/brands\//, "")), productSvg(brand, p));
    count++;
  }
  for (const img of brand.creatives.images) {
    const file = join(OUT, img.path.replace(/^\/brands\//, ""));
    if (img.kind === "logo" || img.kind === "product") continue;
    const headline = img.alt.split(":").length > 1 && img.kind !== "promo" ? img.alt.split(":").slice(1).join(":").replace(/["\\]/g, "").trim() : brand.identity.tagline;
    if (img.kind === "promo") write(file, promoSvg(brand, img.alt, img.width, img.height));
    else write(file, svg(img.width, img.height, sceneBody(brand, img.width, img.height, headline, img.kind === "lifestyle" && !img.alt.includes(":") ? brand.description.split(".")[0] : "", img.path.includes("banner") ? "banner" : img.path.includes("story") ? "story" : "scene"), img.alt));
    count++;
  }
}

// Generic set for bring-your-own brands.
const generic = {
  id: "_generic",
  name: "Your Brand",
  description: "Your product or service, ready for ads.",
  identity: { colors: { primary: "#3A4A5E", secondary: "#F3F4F6", accent: "#5B8DEF" }, tagline: "Your message here" },
  catalog: [{ sku: "GENERIC", title: "Your product", productType: "Product", price: 0 }],
  creatives: { ctas: ["LEARN_MORE"] },
};
const gdir = join(OUT, "_generic");
write(join(gdir, "logo.svg"), logoSvg(generic));
write(join(gdir, "product.svg"), productSvg(generic, { ...generic.catalog[0], price: 0 }));
write(join(gdir, "hero.svg"), svg(1080, 1080, sceneBody(generic, 1080, 1080, "Your message here", "", "scene"), "Placeholder hero image"));
write(join(gdir, "lifestyle.svg"), svg(1080, 1350, sceneBody(generic, 1080, 1350, "Show your product in use", "", "scene"), "Placeholder lifestyle image"));
write(join(gdir, "story.svg"), svg(1080, 1920, sceneBody(generic, 1080, 1920, "Tell your story vertically", "", "story"), "Placeholder story image"));
write(join(gdir, "banner.svg"), svg(1200, 628, sceneBody(generic, 1200, 628, "Your landscape banner", "", "banner"), "Placeholder banner"));
write(join(gdir, "promo.svg"), promoSvg(generic, "Limited time: Your offer here", 1080, 1080));
count += 7;
console.log(`Wrote ${count} SVG files to ${OUT}`);

// The page Content Security Policy that src/proxy.ts sets on every page response, with its nonce.
// Kept apart from the proxy so node --test can check it without loading next/server.

/** 128 random bits, base64 (the CSP nonce-source grammar allows base64). */
export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/**
 * The page CSP for one response.
 *
 * - script-src: the nonce and 'strict-dynamic'. 'self' is a fallback for CSP2-only browsers (CSP3 browsers
 *   ignore it when 'strict-dynamic' is present). `next dev` adds 'unsafe-eval' (React's dev error stacks).
 * - style-src keeps 'unsafe-inline' and no nonce: React `style={...}` attributes (the sim bar, Recharts and
 *   most platform UI components) and the Meta Ads Manager theme's inline <style> element can't carry a
 *   nonce, and a browser ignores 'unsafe-inline' once a nonce is listed. Stylesheets (Tailwind, next/font)
 *   are same-origin files. CSS can't run script; the script policy above is what guards stored keys.
 * - connect-src: this origin plus the DataForSEO API (the bring-your-own-brand flow calls it from the
 *   browser so keys never touch the server). `next dev` adds its HMR socket.
 * - worker-src/img-src/media-src allow blob: for downloads, media previews and any blob workers.
 */
export function contentSecurityPolicy(nonce: string, opts: { dev?: boolean } = {}): string {
  const dev = opts.dev ?? false;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://api.dataforseo.com${dev ? " ws: wss:" : ""}`,
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

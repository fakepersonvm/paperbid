import type { NextConfig } from "next";

// Pages get a per-request nonce CSP from src/proxy.ts (no script 'unsafe-inline'). Everything the proxy
// doesn't handle and that isn't a document (API JSON, /.well-known discovery, public files) gets this fixed
// policy, which allows nothing to load or run if one of those responses is ever opened as a page.
// Browsers enforce every CSP header they receive, so this must never also be sent on a page.
const NON_DOCUMENT_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const nextConfig: NextConfig = {
  // Lets a local-mode build (NEXT_PUBLIC_PAPERBID_MODE=local is inlined at build time) live next to
  // the hosted build, e.g. PAPERBID_DIST_DIR=.next-local for the local-mode e2e tests.
  ...(process.env.PAPERBID_DIST_DIR ? { distDir: process.env.PAPERBID_DIST_DIR } : {}),
  // The npm package bundles a self-contained server for `paperbid serve` (packages/cli/scripts/build.ts --with-web).
  // Images stay unoptimized there so the package carries no per-platform image binaries (sharp).
  ...(process.env.PAPERBID_STANDALONE ? { output: "standalone" as const, images: { unoptimized: true } } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@paperbid/engine", "@paperbid/store", "@paperbid/mcp"],
  // OAuth discovery at the standard locations (RFC 8414 / RFC 9728), used by MCP clients in local mode.
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/protected-resource" },
      { source: "/.well-known/oauth-protected-resource/api/mcp", destination: "/api/oauth/protected-resource" },
    ];
  },
  // Security headers. The page CSP is set per request in src/proxy.ts (a nonce with 'strict-dynamic', see the
  // Next 16 guide node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md); here every
  // response gets Referrer-Policy and nosniff, and non-document responses get NON_DOCUMENT_CSP.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      // API routes except OAuth: the consent page (/api/oauth/authorize) sets its own CSP whose form-action
      // allows the external redirect_uri (Chrome applies form-action to the 303 after "Allow", so a
      // form-action 'none' or 'self' here would block sending the code back to a tool on another origin).
      { source: "/api/:path((?!oauth/).*)", headers: [{ key: "Content-Security-Policy", value: NON_DOCUMENT_CSP }] },
      { source: "/.well-known/:path*", headers: [{ key: "Content-Security-Policy", value: NON_DOCUMENT_CSP }] },
      {
        source: "/:path(.*\\.(?:svg|ico|png|jpe?g|webp|gif|txt|xml|webmanifest))",
        headers: [{ key: "Content-Security-Policy", value: NON_DOCUMENT_CSP }],
      },
    ];
  },
  turbopack: {
    // Browser bundles get zod in jitless mode so it never probes eval under the CSP (see the module).
    resolveAlias: { zod: { browser: "./src/lib/security/zod-browser.ts" } },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Strict Content Security Policy with a per-request nonce, following the Next 16 guide
// (node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md, "Adding a nonce with Proxy").
//
// Why: the hosted app keeps each visitor's DataForSEO login in localStorage, so an injected script would be
// able to read it. With a nonce plus 'strict-dynamic', only scripts carrying this response's nonce (Next's
// framework and page scripts, and the theme script in app/layout.tsx) and the scripts they load can run.
// There is no script 'unsafe-inline' and no eval outside `next dev`.
//
// Next reads the nonce from the request's Content-Security-Policy header during rendering and stamps it on
// its own scripts. That only works on a request-time render, so app/layout.tsx wraps the document in
// <Suspense> and reads headers(), which makes every page dynamic (no prerendered shell, whose scripts
// couldn't carry a per-request nonce). The TTFB cost was measured and is recorded in docs/STATUS.md.
import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, makeNonce } from "@/lib/security/csp";

export function proxy(request: NextRequest) {
  const nonce = makeNonce();
  const csp = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development" });
  const requestHeaders = new Headers(request.headers);
  // Next extracts the nonce from this request header; x-nonce is for app code (app/layout.tsx).
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only. API routes, /.well-known (OAuth discovery, rewritten to API routes) and static files get
      // a fixed CSP from next.config.ts instead; /api/oauth/* sets its own. Prefetches return RSC payloads,
      // not documents, so they skip the proxy as the Next guide recommends.
      source:
        "/((?!api(?:/|$)|_next/static|_next/image|\\.well-known/|.*\\.(?:svg|ico|png|jpe?g|webp|gif|txt|xml|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

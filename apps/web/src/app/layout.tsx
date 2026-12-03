import { Suspense } from "react";
import { headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import { Fragment_Mono } from "next/font/google";
import "./globals.css";
import { SimProvider } from "@/lib/sim/provider";
import { HOME_DESCRIPTION, HOME_SHARE, HOME_TITLE, SHARE_IMAGE, SITE_NAME } from "@/lib/seo";

// The simulator uses the system face, like the ad platforms it imitates; Fragment Mono only for code and ids.
const fragmentMono = Fragment_Mono({
  variable: "--font-fragment-mono",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://paperbid.dev"),
  title: { default: HOME_TITLE, template: "%s | Paperbid" },
  description: HOME_DESCRIPTION,
  applicationName: "Paperbid",
  // The fallback card for any page that doesn't set its own (simulator screens shared as links).
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", title: HOME_TITLE, description: HOME_SHARE, images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", title: HOME_TITLE, description: HOME_SHARE, images: [SHARE_IMAGE] },
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/favicon.ico" }] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#161b21" },
  ],
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("paperbid:theme");if(t==="light"||t==="dark")document.documentElement.classList.add(t)}catch(e){}`;

// The page CSP (src/proxy.ts) uses a per-request nonce, which Next can only stamp on its scripts during a
// request-time render. Wrapping the document in <Suspense> and reading headers() makes every route render
// per request, the documented way to make a whole route dynamic under Cache Components (see
// node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-viewport.md). A prerendered
// shell would ship scripts without the nonce, and the browser would block them.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense>
      <Document>{children}</Document>
    </Suspense>
  );
}

async function Document({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning className={`${fragmentMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {/* Apply the saved Paperbid theme (Settings > Appearance) before paint. Browsers hide the nonce
            attribute from the DOM after parsing, hence suppressHydrationWarning. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <SimProvider>{children}</SimProvider>
      </body>
    </html>
  );
}

// The campaign's frame: the black masthead (wordmark, navigation, the primary action) and the black
// colophon (credit, disclaimers, legal links). Shared by the landing page and the legal pages.
import Link from "next/link";
import { CREATOR, SITE } from "@/lib/site";
import { caslonDisplay, caslonText, workSans } from "./fonts";
import { StartButton } from "./start";
import "./ad.css";

/** Root wrapper: applies the campaign world and its fonts. */
export function Campaign({ children }: { children: React.ReactNode }) {
  return <div className={`ad ${caslonDisplay.variable} ${caslonText.variable} ${workSans.variable} flex min-h-dvh flex-col`}>{children}</div>;
}

const NAV = [
  { href: "/#demonstration", label: "Demonstration", show: "hidden xl:inline-flex" },
  { href: "/#simulated", label: "What's simulated", show: "hidden lg:inline-flex" },
  { href: "/#scenarios", label: "Scenarios", show: "hidden md:inline-flex" },
  { href: "/#coupon", label: "CLI & MCP", show: "hidden xl:inline-flex" },
];

const navCls = "ad-caps ad-focus items-center px-3 py-2 text-[0.62rem] text-[var(--ad-on-black-2)] transition-colors hover:text-[var(--ad-on-black)]";

export function Masthead() {
  return (
    <header className="ad-black">
      <div className="mx-auto flex w-full max-w-[76rem] items-center justify-between gap-x-4 px-5 py-4 sm:gap-x-8 sm:px-8">
        <Link href="/" className="ad-focus flex flex-col" aria-label="Paperbid home">
          <span className="ad-wordmark text-[1.05rem] text-[var(--ad-on-black)]">Paperbid</span>
          <span className="ad-caps mt-1 hidden text-[0.6rem] text-[var(--ad-on-black-2)] sm:block">Presented by {CREATOR.name}</span>
        </Link>
        <nav aria-label="Main" className="flex shrink-0 items-center gap-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`${navCls} ${n.show}`}>
              {n.label}
            </Link>
          ))}
          <a href={SITE.repo} target="_blank" rel="noreferrer" className={`${navCls} hidden sm:inline-flex`}>
            GitHub
          </a>
          <StartButton short className="!min-h-10 !px-4 !text-[0.66rem] sm:ml-2" />
        </nav>
      </div>
    </header>
  );
}

/** The creator's name, linked to LinkedIn when the URL is set. */
export function CreatorCredit({ className }: { className?: string }) {
  return CREATOR.linkedin ? (
    <a href={CREATOR.linkedin} target="_blank" rel="noreferrer me" className={`ad-link ad-focus ${className ?? ""}`}>
      {CREATOR.name}
    </a>
  ) : (
    <span className={className}>{CREATOR.name}</span>
  );
}

const linkCls = "ad-caps ad-focus w-fit text-[0.66rem] text-[var(--ad-on-black)] transition-colors hover:text-[var(--ad-violet-light)]";

export function Colophon() {
  return (
    <footer className="ad-black mt-auto border-t border-white/10">
      <div className="mx-auto grid w-full max-w-[76rem] gap-12 px-5 py-14 sm:px-8 md:grid-cols-[1.25fr_1fr]">
        <div>
          <p className="ad-wordmark text-[1rem] text-[var(--ad-on-black)]">Paperbid</p>
          <span className="ad-rule-mark mt-4" aria-hidden="true" />
          <p className="mt-5 text-[1.05rem] text-[var(--ad-on-black)]">
            Created by <CreatorCredit />. Free and open source under the GNU AGPL-3.0.
          </p>
          <p className="mt-5 max-w-xl text-[0.92rem] leading-relaxed text-[var(--ad-on-black-2)]">
            Paper money only. Nothing in Paperbid spends real money, places real ads or connects to a real ad account, and its results are not predictions of real campaign
            performance.
          </p>
          <p className="mt-3 max-w-xl text-[0.92rem] leading-relaxed text-[var(--ad-on-black-2)]">
            Paperbid is an independent educational simulator. It is not affiliated with, endorsed by or sponsored by Meta Platforms, Inc. or Google LLC, and it is not a copy of
            their products. Meta, Facebook, Instagram, Google, Google Ads and YouTube are trademarks of their owners, named only to describe what is simulated.
          </p>
        </div>
        <nav aria-label="Footer" className="grid content-start gap-x-10 gap-y-4 sm:grid-cols-2">
          <Link href="/privacy" className={linkCls}>
            Privacy policy
          </Link>
          <Link href="/terms" className={linkCls}>
            Terms of service
          </Link>
          <Link href="/terms#disclaimers" className={linkCls}>
            Disclaimers
          </Link>
          <a href={SITE.repo} target="_blank" rel="noreferrer" className={linkCls}>
            Source on GitHub
          </a>
          <a href={`${SITE.repo}/blob/main/LICENSE`} target="_blank" rel="noreferrer" className={linkCls}>
            License (AGPL-3.0)
          </a>
          <a href={`${SITE.repo}/issues`} target="_blank" rel="noreferrer" className={linkCls}>
            Report an issue
          </a>
          {CREATOR.linkedin && (
            <a href={CREATOR.linkedin} target="_blank" rel="noreferrer me" className={linkCls}>
              Work with me (DM on LinkedIn)
            </a>
          )}
        </nav>
      </div>
    </footer>
  );
}

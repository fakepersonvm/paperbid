import type { Metadata } from "next";
// Paperbid's public landing page: a 1960s long-copy print campaign, presented by Brayden Cruz. Each
// section is one full-page ad. Direction contract: .impeccable/surfaces/src-app-page-tsx.md. Every
// number in the demonstration comes from the engine; every claim about the creator is owner-approved.
import Image from "next/image";
import Link from "next/link";
import { simulate, SCENARIOS } from "@paperbid/engine";
import { Campaign, Colophon, Masthead } from "@/components/marketing/chrome";
import { Coupon } from "@/components/marketing/coupon";
import { Demonstration } from "@/components/marketing/demonstration";
import { HeroVideo } from "@/components/marketing/hero-video";
import { TypedHeadline } from "@/components/marketing/typed-headline";
import { StartButton } from "@/components/marketing/start";
import { CREATOR, SITE } from "@/lib/site";
import { HOME_DESCRIPTION, HOME_SHARE, HOME_TITLE, share } from "@/lib/seo";
import portrait from "../../public/site/brayden-cruz.webp";

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  ...share({ title: HOME_TITLE, description: HOME_SHARE, path: "/" }),
  description: HOME_DESCRIPTION,
};

const SAMPLE = simulate({ platform: "meta", dailyBudget: 100, days: 21, baseCpm: 12, ctr: 0.012, cvr: 0.04, seed: 7 }).map((d) => ({
  day: d.day,
  spend: d.spend,
  conversions: d.conversions,
  learning: d.learning,
}));

const SIMULATED: { title: string; body: string }[] = [
  { title: "The learning phase.", body: "New and heavily edited campaigns start unstable and expensive, then settle as conversions add up. Edit too often and you start over." },
  {
    title: "Auctions and pacing.",
    body: "Every simulated hour your bids compete with other advertisers. Costs swing with competition, the season and the day of the week, and budgets under- and overdeliver.",
  },
  { title: "Ad review.", body: "Ads wait in review before they run. Some get rejected for policy reasons, and you can fix them or ask for another review." },
  { title: "Reporting delay.", body: "Results arrive hours late and conversions keep trickling in for days after the click. Judge a campaign too early and you judge it wrong." },
  { title: "Paper money and billing.", body: "Every ad account has a paper balance. Spend draws it down, spending limits stop delivery, and at zero the account goes unsettled." },
  { title: "Platform glitches.", body: "Stale tables, a Publish spinner that hangs, an error toast for something that worked. Learn to stay calm while the budget is fake." },
];

const LEVEL: Record<string, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };
const PLATFORM: Record<string, string> = { meta: "Meta Ads", google: "Google Ads" };
const TESTS = SCENARIOS.map((s) => ({
  id: s.id,
  title: s.title,
  where: s.platforms.map((p) => PLATFORM[p] ?? p).join(" and "),
  level: LEVEL[s.difficulty] ?? s.difficulty,
  days: s.timeLimitDays,
  minutes: s.estMinutes,
}));

/** The foot of every page: the campaign's folio. */
function Folio({ n }: { n: number }) {
  return (
    <p className="ad-caps mt-10 flex justify-between border-t border-[var(--ad-rule)] pt-3 text-[0.56rem] text-[var(--ad-ink-3)]" aria-hidden="true">
      <span>Paperbid</span>
      <span>Advertisement No. {n}</span>
    </p>
  );
}

const pageCls = "ad-page mx-auto w-full max-w-[70rem] px-5 py-8 sm:px-12 sm:py-12";
const h2Cls = "ad-display text-[clamp(2.2rem,4.4vw,3.6rem)]";

export default function Landing() {
  return (
    <Campaign>
      <Masthead />

      <main className="flex flex-1 flex-col gap-10 px-3 pb-10 pt-3 sm:gap-16 sm:px-6 sm:pb-16 sm:pt-5">
        {/* No. 1: the ad */}
        <article
          aria-labelledby="hero"
          className="ad-page mx-auto grid w-full max-w-[70rem] px-5 pb-8 pt-7 [grid-template-areas:'h'_'rule'_'act'_'fig'_'copy'_'mark'] sm:px-12 sm:pb-9 sm:pt-10"
        >
          <TypedHeadline id="hero" className="ad-display text-center text-[clamp(2.5rem,5.6vw,4.5rem)] [grid-area:h]" />
          <span className="ad-rule-mark mx-auto mt-4 [grid-area:rule]" aria-hidden="true" />
          <div className="mt-6 flex flex-wrap justify-center gap-3 [grid-area:act]">
            <StartButton id="start" />
            <a href="#coupon" className="ad-btn ad-btn-secondary ad-focus">
              Run it locally
            </a>
          </div>
          <figure className="mt-8 [grid-area:fig]">
            <HeroVideo />
            <figcaption className="mt-2 text-right text-[0.8rem] italic text-[var(--ad-ink-3)]">
              Recorded in Paperbid, sped up: a Meta sales campaign built, published and run for a week on paper money.
            </figcaption>
          </figure>
          <div className="ad-copy mt-8 grid gap-x-9 gap-y-4 text-[1rem] [grid-area:copy] md:grid-cols-3 [&>p]:min-w-0">
            <p className="ad-dropcap">
              No advertiser gets a sandbox. The first time you open Meta or Google Ads, the money is real: a client&rsquo;s, your boss&rsquo;s or your own. I learned this
              job the way everyone does, by doing it live and paying for every mistake.
            </p>
            <p>
              Paperbid is the sandbox I never had. Build campaigns in simulated Meta Ads and Google Ads accounts, fund them with paper money and fast-forward days in seconds.
              It&rsquo;s for people running their first campaign and for experienced buyers who want to test an idea before they spend on it.
            </p>
            <p>
              This is the first version, and it gets better from here. I&rsquo;m opening it up to media buyers and experts I know to pressure-test it, give it more thought
              and make it closer to reality. It&rsquo;s open source, so you can too. That&rsquo;s how we all get better.
            </p>
          </div>
          <p className="mt-7 border-t border-[var(--ad-ink)] pt-5 text-right [grid-area:mark]">
            <span className="ad-wordmark block text-[1.5rem] text-[var(--ad-ink)]">Paperbid</span>
            <span className="ad-caps mt-1 block text-[0.56rem] text-[var(--ad-ink-3)]">Presented by {CREATOR.name}</span>
          </p>
        </article>

        {/* No. 2: the demonstration */}
        <article id="demonstration" aria-labelledby="demo-h" className={`${pageCls} scroll-mt-6`}>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14 [&>*]:min-w-0">
            <div>
              <h2 id="demo-h" className={h2Cls}>
                Watch $100 a day learn, without spending it.
              </h2>
              <span className="ad-rule-mark mt-5" aria-hidden="true" />
              <p className="ad-copy ad-dropcap mt-6">
                This is not a picture. The table beside this copy is Paperbid&rsquo;s own sample model running in your browser: a new sales campaign, a hundred paper dollars a
                day, noisy and expensive while it learns, steadier once it has enough purchases to go on.
              </p>
              <p className="ad-copy mt-4">
                Press the button and another day runs. The spend column climbs. The purchases come in lumpy, the way they do. And the real-money column stays exactly where
                it started.
              </p>
            </div>
            <Demonstration days={SAMPLE} />
          </div>
          <Folio n={2} />
        </article>

        {/* No. 3: what's simulated */}
        <article id="simulated" aria-labelledby="sim-h" className={`${pageCls} scroll-mt-6`}>
          <h2 id="sim-h" className={`${h2Cls} max-w-[22ch]`}>
            Six things the real platforms will do to you, rehearsed.
          </h2>
          <span className="ad-rule-mark mt-5" aria-hidden="true" />
          <div className="ad-copy mt-8 gap-x-10 md:columns-2 [&>p]:mb-4 [&>p]:break-inside-avoid">
            <p className="ad-dropcap">
              Workflows, field names, limits, statuses and errors follow how Meta Ads and Google Ads work today, and the simulator never makes things easier than the real
              platforms do. In Paperbid they appear as Meta Ads (simulated) and Google Ads (simulated): their workflows and terms, in Paperbid&rsquo;s own design, with no
              logos.
            </p>
            {SIMULATED.map((s) => (
              <p key={s.title}>
                <strong>{s.title}</strong> {s.body}
              </p>
            ))}
          </div>
          <Folio n={3} />
        </article>

        {/* No. 4: the scenarios */}
        <article id="scenarios" aria-labelledby="sc-h" className={`${pageCls} scroll-mt-6`}>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h2 id="sc-h" className={h2Cls}>
                Can you pass these {TESTS.length} tests?
              </h2>
              <span className="ad-rule-mark mt-5" aria-hidden="true" />
              <p className="ad-copy mt-6">
                Each one hands you a brief, a paper budget, a deadline and a standard to meet, then grades what you did. Everyone gets the same world on the same seed, so a
                class can compare decisions. Or skip them and run a sandbox with a fictional brand or your own business.
              </p>
            </div>
            <Link href="/learn" className="ad-btn ad-btn-secondary ad-focus">
              See every scenario
            </Link>
          </div>
          <ol className="mt-10 grid gap-x-12 md:grid-cols-2">
            {TESTS.map((t, i) => (
              <li key={t.id} className="grid grid-cols-[3rem_minmax(0,1fr)] items-baseline gap-x-3 border-t border-[var(--ad-rule)] py-4">
                <span className="ad-display ad-figures text-[2rem] leading-none text-[var(--ad-ink)]" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <Link href={`/learn/${t.id}`} className="ad-focus text-[1.08rem] font-bold leading-snug text-[var(--ad-ink)] hover:underline hover:decoration-[var(--ad-violet)] hover:underline-offset-4">
                    {t.title}
                  </Link>
                  <span className="mt-1 block text-[0.9rem] italic text-[var(--ad-ink-3)]">
                    {t.where}. {t.level}. {t.days} simulated days, about {t.minutes} minutes.
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <Folio n={4} />
        </article>

        {/* No. 5: the coupon */}
        <article id="coupon" aria-labelledby="cp-h" className={`${pageCls} scroll-mt-6`}>
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-14 [&>*]:min-w-0">
            <div>
              <h2 id="cp-h" className={h2Cls}>
                For people who would rather type.
              </h2>
              <span className="ad-rule-mark mt-5" aria-hidden="true" />
              <p className="ad-copy ad-dropcap mt-6">
                Run Paperbid on your own computer and one workspace is shared by the web app, a command line, a REST API and an MCP server. Script your campaigns, or let an
                assistant like Claude plan and run them beside you.
              </p>
              <p className="ad-copy mt-4">Your workspace lives in a folder on your machine. Nothing is sent anywhere, because there is nowhere to send it.</p>
            </div>
            <div className="self-center">
              <Coupon />
            </div>
          </div>
          <Folio n={5} />
        </article>

        {/* No. 6: the man behind it */}
        <article id="about" aria-labelledby="ab-h" className={`${pageCls} scroll-mt-6`}>
          <div className="grid gap-10 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] md:gap-14 [&>*]:min-w-0">
            <figure className="w-full max-w-[17rem]">
              <Image src={portrait} loading="lazy" alt={`${CREATOR.name}, in a dark suit and tie, smiling.`} sizes="272px" className="ad-plate aspect-square w-full" />
              <figcaption className="mt-2 text-[0.85rem] italic text-[var(--ad-ink-3)]">
                {CREATOR.name}. {CREATOR.role}.
              </figcaption>
            </figure>
            <div>
              <h2 id="ab-h" className={h2Cls}>
                Meet the creator behind Paperbid
              </h2>
              <span className="ad-rule-mark mt-5" aria-hidden="true" />
              {CREATOR.bioApproved ? (
                <div className="ad-copy mt-6 grid gap-4">
                  {CREATOR.bio.map((line, i) => (
                    <p key={line} className={i === 0 ? "ad-dropcap" : undefined}>
                      {line}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="ad-copy mt-6">Built Paperbid so new buyers can make the expensive mistakes on paper first.</p>
              )}
              {CREATOR.linkedin && (
                <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-[var(--ad-rule)] pt-6">
                  <a href={CREATOR.linkedin} target="_blank" rel="noreferrer me" className="ad-btn ad-btn-primary ad-focus max-w-full whitespace-normal py-3 text-center sm:whitespace-nowrap">
                    Work with me: DM on LinkedIn
                  </a>
                  <p className="text-[0.98rem] italic text-[var(--ad-ink-2)]">Want a hand with your real accounts? Send me a DM.</p>
                </div>
              )}
              <p className="mt-8 font-[family-name:var(--font-ad-display)] text-[1.9rem] italic leading-none text-[var(--ad-ink)]" aria-hidden="true">
                Brayden Cruz
              </p>
            </div>
          </div>
          <Folio n={6} />
        </article>

        {/* Close, on the table */}
        <section aria-labelledby="close-h" className="mx-auto flex w-full max-w-[70rem] flex-wrap items-end justify-between gap-8 px-2 pt-4 sm:px-0">
          <h2 id="close-h" className="ad-display max-w-[16ch] text-[clamp(2.4rem,5vw,4rem)] text-[var(--ad-on-black)]">
            Real money you can spend here: <span className="ad-figures whitespace-nowrap">$0.00.</span>
          </h2>
          <div className="flex flex-wrap gap-3">
            <StartButton />
            <a href={SITE.repo} target="_blank" rel="noreferrer" className="ad-btn ad-btn-ghost ad-on-black ad-focus">
              Read the source
            </a>
          </div>
        </section>
      </main>

      <Colophon />
    </Campaign>
  );
}

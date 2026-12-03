// Reading layout for the legal pages: the campaign's small print, one cream page on the black table
// with a narrow measure, a section index and the masthead and colophon.
import { Campaign, Colophon, Masthead } from "./chrome";
import { SITE } from "@/lib/site";

export function LegalPage({ title, intro, sections }: { title: string; intro: React.ReactNode; sections: { id: string; title: string; body: React.ReactNode }[] }) {
  return (
    <Campaign>
      <Masthead />
      <main className="flex-1 px-3 pb-10 pt-3 sm:px-6 sm:pb-16 sm:pt-5">
        <article className="ad-page mx-auto max-w-[52rem] px-5 py-10 sm:px-14 sm:py-14">
          <h1 className="ad-display text-[clamp(2.4rem,6vw,3.6rem)]">{title}</h1>
          <span className="ad-rule-mark mt-5" aria-hidden="true" />
          <p className="mt-4 text-[0.92rem] italic text-[var(--ad-ink-3)]">Last updated {SITE.legalUpdated}</p>
          <div className="ad-copy mt-6 max-w-[68ch] text-[1.08rem]">{intro}</div>
          <nav aria-label="On this page" className="mt-8 border-y border-[var(--ad-rule)] py-5">
            <ol className="grid gap-x-8 gap-y-2 text-[0.98rem] sm:grid-cols-2">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="ad-link ad-focus">
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          {sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-6 pt-10">
              <h2 id={`${s.id}-h`} className="ad-display text-[1.75rem]">
                {s.title}
              </h2>
              <div className="ad-copy mt-3 grid max-w-[68ch] gap-3 [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_ul]:grid [&_ul]:gap-1.5">{s.body}</div>
            </section>
          ))}
        </article>
      </main>
      <Colophon />
    </Campaign>
  );
}

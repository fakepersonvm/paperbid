"use client";
// Ad No. 2's live table: a new Meta sales campaign on $100 a day of paper money, run by the engine's
// deterministic sample model. "Run another day" typesets the next simulated day into the table; the
// totals move, and the real-money column never does.
import { useState } from "react";
import { FastForward, RotateCcw } from "lucide-react";

const START = Date.UTC(2026, 11, 1); // the sim calendar starts in December 2026
const FIRST = 4;

export interface SampleDay {
  day: number;
  spend: number;
  conversions: number;
  learning: boolean;
}

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (day: number) => new Date(START + (day - 1) * 86_400_000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** `days` comes from the engine on the server (simulate()), so the engine never ships to the browser here. */
export function Demonstration({ days: all }: { days: SampleDay[] }) {
  const max = all.length;
  const [shown, setShown] = useState(FIRST);
  const rows = all.slice(0, shown);
  const spend = rows.reduce((a, d) => a + d.spend, 0);
  const results = rows.reduce((a, d) => a + d.conversions, 0);
  const exitDay = all.find((d) => !d.learning)?.day;
  const done = shown >= max;

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ad-figures w-full border-collapse text-[0.95rem]">
          <caption className="ad-caps caption-top pb-3 text-left text-[0.6rem] text-[var(--ad-ink-3)]">A simulated Meta sales campaign, $100 a day of paper money</caption>
          <thead>
            <tr className="border-b-2 border-[var(--ad-ink)] text-left">
              <th scope="col" className="ad-caps py-2 pr-3 text-[0.58rem] font-normal text-[var(--ad-ink-2)]">
                Day
              </th>
              <th scope="col" className="ad-caps py-2 pr-3 text-right text-[0.58rem] font-normal text-[var(--ad-ink-2)]">
                Paper spent
              </th>
              <th scope="col" className="ad-caps hidden py-2 pr-3 text-right text-[0.58rem] font-normal text-[var(--ad-ink-2)] sm:table-cell">
                Purchases
              </th>
              <th scope="col" className="ad-caps py-2 pr-3 text-right text-[0.58rem] font-normal text-[var(--ad-ink-2)]">
                Real money
              </th>
              <th scope="col" className="ad-caps py-2 text-[0.58rem] font-normal text-[var(--ad-ink-2)]">
                Note
              </th>
            </tr>
          </thead>
          <tbody aria-live="polite">
            {rows.map((d) => (
              <tr key={d.day} className={`border-b border-[var(--ad-rule)] ${d.day > FIRST && d.day === shown ? "ad-new" : ""}`}>
                <td className="whitespace-nowrap py-2.5 pr-3">{date(d.day)}</td>
                <td className="py-2.5 pr-3 text-right">{usd(d.spend)}</td>
                <td className="hidden py-2.5 pr-3 text-right sm:table-cell">{d.conversions}</td>
                <td className="py-2.5 pr-3 text-right text-[var(--ad-ink-3)]">$0.00</td>
                <td className="py-2.5 italic text-[var(--ad-ink-2)]">{note(d.day, d.learning, exitDay)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--ad-ink)] font-bold">
              <th scope="row" className="whitespace-nowrap py-2.5 pr-3 text-left font-bold">
                {shown} days
              </th>
              <td className="py-2.5 pr-3 text-right">{usd(spend)}</td>
              <td className="hidden py-2.5 pr-3 text-right sm:table-cell">{results}</td>
              <td className="py-2.5 pr-3 text-right text-[var(--ad-violet)]">$0.00</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        {done ? (
          <button type="button" className="ad-btn ad-btn-secondary ad-focus" onClick={() => setShown(FIRST)}>
            <RotateCcw aria-hidden="true" size={15} strokeWidth={1.75} />
            Start it over
          </button>
        ) : (
          <button type="button" className="ad-btn ad-btn-secondary ad-focus" onClick={() => setShown((n) => Math.min(max, n + 1))}>
            <FastForward aria-hidden="true" size={15} strokeWidth={1.75} />
            Run another day
          </button>
        )}
        <p className="max-w-[22rem] text-[0.88rem] italic text-[var(--ad-ink-3)]">The simulator&rsquo;s own sample model, in your browser. Same seed, same days, every time.</p>
      </div>
    </div>
  );
}

function note(day: number, learning: boolean, exitDay: number | undefined): string {
  if (day === 1) return "Learning. Hands off.";
  if (learning) return day % 2 ? "Still learning." : "Noisy. Hold.";
  if (day === exitDay) return "Out of learning.";
  return day % 3 ? "Steady." : "Cost per sale settling.";
}

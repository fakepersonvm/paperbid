"use client";
// Ad No. 1's headline, typed live: the headline itself, then the things Paperbid can do, deleted and
// retyped on a loop. The full headline is always in the h1 for screen readers and search engines (the
// typed text is decoration, aria-hidden). Every line is a real capability of the simulator. Under
// reduced motion the static headline shows and nothing types.
import { useEffect, useState } from "react";

const HEADLINE = "First-of-its-kind open-source paid media sandbox.";
const LINES = [
  HEADLINE,
  "Launch a Meta sales campaign on paper money.",
  "Fast-forward a week in a few seconds.",
  "Watch the learning phase play out.",
  "Get an ad rejected, then appeal it.",
  "Bid on keywords in Google Search.",
  "Take a graded scenario against the clock.",
  "Run it with Claude over MCP.",
];
/** Keep hyphenated words (open-source, First-of-its-kind) on one line: a word joiner after each hyphen. */
const unbroken = (t: string) => t.replace(/-/g, "-\u2060");

const TYPE_MS = 42;
const DELETE_MS = 22;
const HOLD_MS = 2200;
const HOLD_HEADLINE_MS = 3200;

export function TypedHeadline({ className, id }: { className?: string; id?: string }) {
  const [text, setText] = useState(HEADLINE);
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let line = 0;
    let shown = HEADLINE.length;
    let deleting = false;
    let timer: number;
    const showCaret = window.setTimeout(() => setAnimate(true), 0);
    const step = () => {
      const target = LINES[line];
      if (!deleting) {
        if (shown < target.length) {
          shown += 1;
          setText(target.slice(0, shown));
          timer = window.setTimeout(step, TYPE_MS);
        } else {
          deleting = true;
          timer = window.setTimeout(step, line === 0 ? HOLD_HEADLINE_MS : HOLD_MS);
        }
      } else if (shown > 0) {
        shown -= 1;
        setText(target.slice(0, shown));
        timer = window.setTimeout(step, DELETE_MS);
      } else {
        deleting = false;
        line = (line + 1) % LINES.length;
        timer = window.setTimeout(step, 260);
      }
    };
    // The page opens on the full headline; the loop starts by holding it, then deleting.
    deleting = true;
    timer = window.setTimeout(step, HOLD_HEADLINE_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(showCaret);
    };
  }, []);

  return (
    <h1 id={id} className={className}>
      <span className="sr-only">{HEADLINE}</span>
      {/* One grid cell holds an invisible copy of the longest line (reserves the height, so the buttons
          below never move) and the typed line on top of it. */}
      <span aria-hidden="true" className="grid">
        <span className="invisible [grid-area:1/1]">{unbroken(LINES.reduce((a, b) => (b.length > a.length ? b : a)))}</span>
        <span className="[grid-area:1/1]">
          {unbroken(text)}
          {animate && <span className="ad-caret" />}
        </span>
      </span>
    </h1>
  );
}

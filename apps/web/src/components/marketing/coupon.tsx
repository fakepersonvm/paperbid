"use client";
// Ad No. 5's clip-out coupon: the commands that run Paperbid locally and in Claude, each copied on click.
import { useState } from "react";
import { Check, Copy, Scissors } from "lucide-react";

const LINES: { label: string; cmd: string }[] = [
  { label: "The web app, on localhost:4100", cmd: "npx paperbid serve" },
  { label: "The command line", cmd: "npx paperbid status" },
  { label: "Fast-forward a week", cmd: "npx paperbid advance 7d" },
  { label: "Claude Code, over MCP", cmd: "claude mcp add paperbid -- npx -y paperbid mcp" },
];

export function Coupon() {
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const copy = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setFailed(false);
      setCopied(cmd);
      window.setTimeout(() => setCopied((c) => (c === cmd ? null : c)), 1800);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="ad-coupon relative px-5 pb-6 pt-7 sm:px-8">
      <Scissors aria-hidden="true" size={22} strokeWidth={1.5} className="absolute -top-[13px] left-6 bg-[var(--ad-paper)] px-0.5 text-[var(--ad-ink)]" />
      <p className="ad-caps text-[0.62rem] text-[var(--ad-ink-2)]">Clip and paste into your terminal. Needs Node.js 22 or newer.</p>
      <ul className="mt-4 grid gap-3">
        {LINES.map((l) => (
          <li key={l.cmd} className="grid gap-1 border-b border-dotted border-[var(--ad-rule)] pb-3 last:border-0 last:pb-0">
            <span className="text-[0.9rem] italic text-[var(--ad-ink-3)]">{l.label}</span>
            <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <code className="min-w-0 text-[0.86rem] text-[var(--ad-ink)] [overflow-wrap:normal] [word-break:keep-all]">{l.cmd}</code>
              <button
                type="button"
                onClick={() => void copy(l.cmd)}
                className="ad-caps ad-focus -ml-2 inline-flex shrink-0 items-center gap-1.5 px-2 py-1.5 sm:ml-0 text-[0.58rem] text-[var(--ad-ink-2)] hover:text-[var(--ad-violet)]"
                aria-label={copied === l.cmd ? `Copied: ${l.cmd}` : `Copy: ${l.cmd}`}
              >
                {copied === l.cmd ? <Check aria-hidden="true" size={13} strokeWidth={2} /> : <Copy aria-hidden="true" size={13} strokeWidth={1.75} />}
                {copied === l.cmd ? "Copied" : "Copy"}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="status" className="mt-4 text-[0.88rem] text-[var(--ad-ink-2)]">
          Your browser blocked the clipboard. Select the command and copy it by hand.
        </p>
      )}
    </div>
  );
}

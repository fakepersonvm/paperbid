// The Paperbid mark: a banknote with a play glyph (paper money, simulated), in one ink so it sits
// quietly in the neutral bar and in place of the platforms' own lockups.
import Link from "next/link";
import { cn } from "@/components/ui/cn";

export function PaperbidGlyph({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <rect x="2.5" y="7.5" width="27" height="17" rx="3" fill="var(--ps-ink)" />
      <rect x="5" y="10" width="22" height="12" rx="1.5" stroke="var(--ps-card)" strokeOpacity="0.5" strokeDasharray="2 1.5" />
      <path d="M13.5 12.2v7.6l6.4-3.8-6.4-3.8Z" fill="var(--ps-card)" />
    </svg>
  );
}

export function PaperbidMark({ href = "/", className, tone = "ink", label = true }: { href?: string; className?: string; tone?: "ink" | "bar"; label?: boolean }) {
  return (
    <Link href={href} className={cn("ps-focus inline-flex items-center gap-1.5 rounded-md", className)} aria-label="Paperbid home">
      <PaperbidGlyph />
      {label && (
        <span
          className={cn("text-[17px] font-bold tracking-tight", tone === "bar" ? "text-ps-bar-ink" : "text-ps-ink")}
        >
          paperbid
        </span>
      )}
    </Link>
  );
}

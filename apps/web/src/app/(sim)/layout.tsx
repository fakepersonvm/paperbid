// Simulator chrome: the slim sim bar on top, the platform UI (or Paperbid page) below.
// Platform routes (/meta/**, /google/**, /learn/**) must live inside this (sim) group.
import type { Metadata } from "next";
import { Suspense } from "react";
import { SimBar, SIM_BAR_HEIGHT } from "@/components/shell/sim-bar";
import { Toaster } from "@/components/ui/toast";

// Simulator screens show each visitor's own browser-stored workspace, so they have nothing for search to
// index and would only repeat one description dozens of times. Links still preview with the site card.
export const metadata: Metadata = {
  description: "A simulated ad platform screen in Paperbid, the free, open-source paper-trading simulator for Meta Ads and Google Ads.",
  robots: { index: false, follow: true },
};

export default function SimLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* The bar reads the pathname (active platform, setup nudge, scenario HUD). Under dynamic
          routes such as /learn/[scenarioId] that suspends during prerender, so it streams in. */}
      <Suspense
        fallback={
          <div
            aria-hidden="true"
            className="sticky top-0 z-[700] border-b border-black/20"
            style={{ height: SIM_BAR_HEIGHT, background: "var(--ps-bar)" }}
          />
        }
      >
        <SimBar />
      </Suspense>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <Toaster />
    </div>
  );
}

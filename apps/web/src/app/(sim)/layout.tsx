// Simulator chrome: the slim sim bar on top, the platform UI (or Paperbid page) below.
// Platform routes (/meta/**, /google/**, /learn/**) must live inside this (sim) group.
import { Suspense } from "react";
import { SimBar, SIM_BAR_HEIGHT } from "@/components/shell/sim-bar";
import { Toaster } from "@/components/ui/toast";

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

"use client";
// The campaign's primary action: open the simulator (onboarding for a new visitor, home when a
// workspace already has ad accounts).
import Link from "next/link";
import { useSimState } from "@/lib/sim/provider";

/** `short` uses a one-word label below the sm breakpoint, so the masthead stays one row on phones. */
export function StartButton({ className, id, tone = "primary", short = false }: { className?: string; id?: string; tone?: "primary" | "secondary"; short?: boolean }) {
  const state = useSimState();
  const setUp = !!state && Object.keys(state.accounts).length > 0;
  return (
    <Link id={id} href={setUp ? "/home" : "/onboarding"} className={`ad-btn ad-focus ${tone === "primary" ? "ad-btn-primary" : "ad-btn-secondary"} ${className ?? ""}`}>
      {short ? (
        <>
          <span className="sm:hidden">{setUp ? "Back in" : "Start"}</span>
          <span className="hidden sm:inline">{setUp ? "Back to the simulator" : "Open the simulator"}</span>
        </>
      ) : setUp ? (
        "Back to the simulator"
      ) : (
        "Open the simulator"
      )}
    </Link>
  );
}

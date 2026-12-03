"use client";
// "Start simulating": goes to /home when the current workspace already has ad accounts,
// otherwise to /onboarding.

import Link from "next/link";
import { useSimState } from "@/lib/sim/provider";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";

export function StartCta({ size = "lg", variant = "primary", className }: { size?: ButtonSize; variant?: ButtonVariant; className?: string }) {
  const state = useSimState();
  const setUp = !!state && Object.keys(state.accounts).length > 0;
  return (
    <Link href={setUp ? "/home" : "/onboarding"} className={buttonClass(variant, size, className)}>
      {setUp ? "Continue simulating" : "Start simulating"}
    </Link>
  );
}

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "money" | "marker" | "alert" | "warn" | "info" | "outline";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-ps-paper-2 text-ps-ink-2",
  money: "bg-ps-money-soft text-ps-money",
  marker: "bg-ps-marker text-ps-marker-ink",
  alert: "bg-ps-alert-soft text-ps-alert",
  warn: "bg-ps-warn-soft text-ps-warn",
  info: "bg-ps-focus/12 text-ps-focus",
  outline: "border border-ps-rule-strong text-ps-ink-2",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Small leading status dot. */
  dot?: boolean;
  icon?: ReactNode;
}

export function Badge({ tone = "neutral", dot, icon, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium leading-5 whitespace-nowrap", tones[tone], className)}
      {...rest}
    >
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {icon}
      {children}
    </span>
  );
}

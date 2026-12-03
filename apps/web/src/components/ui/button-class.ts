// Plain (server-safe) class builder for buttons and button-styled links. Kept out of the
// "use client" button module so Server Components can call it.
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "money" | "danger" | "bar";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const base =
  "ps-focus inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-ps-primary text-ps-primary-ink hover:bg-ps-primary/90",
  secondary: "border border-ps-rule-strong bg-ps-card text-ps-ink hover:bg-ps-paper-2",
  ghost: "text-ps-ink-2 hover:bg-ps-paper-2 hover:text-ps-ink",
  money: "bg-ps-money text-ps-money-ink hover:bg-ps-money/90",
  danger: "bg-ps-alert text-white hover:bg-ps-alert/90",
  bar: "text-ps-bar-ink hover:bg-ps-bar-2",
};

const sizes: Record<ButtonSize, string> = {
  xs: "h-7 px-2 text-xs",
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-base",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}


"use client";
// Google-styled primitives for Google Ads (simulated). OWNER: google ui-manage; google ui-create may import (read-only).
// Material-like density: 36px buttons, 4px radii on inputs, 8px on cards, blue primary, grey hairlines.

import { useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import Link from "next/link";
import { Lightbulb, X } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Popover, type PopoverTriggerProps } from "@/components/ui/popover";
import { useSimState } from "@/lib/sim/provider";

// ---------------------------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------------------------

type Variant = "primary" | "outline" | "text" | "tonal" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-(--g-primary) text-(--g-on-primary) hover:bg-(--g-primary-hover) shadow-sm",
  outline: "border border-(--g-border) text-(--g-primary) hover:bg-(--g-primary-soft) bg-(--g-surface)",
  text: "text-(--g-primary) hover:bg-(--g-primary-soft)",
  tonal: "bg-(--g-primary-soft) text-(--g-nav-active-text) hover:brightness-95",
  danger: "bg-(--g-red) text-white hover:brightness-95",
};

export const gFocus = "outline-none focus-visible:ring-2 focus-visible:ring-(--g-primary) focus-visible:ring-offset-1 focus-visible:ring-offset-(--g-surface)";

export function GButton({ variant = "outline", size = "md", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium tracking-[0.01em] transition-colors disabled:pointer-events-none disabled:opacity-45",
        size === "md" ? "h-9 px-4 text-sm" : "h-8 px-3 text-[13px]",
        VARIANT[variant],
        gFocus,
        className,
      )}
    />
  );
}

export function GLinkButton({ href, variant = "outline", className, children }: { href: string; variant?: Variant; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn("inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors", VARIANT[variant], gFocus, className)}>
      {children}
    </Link>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover) disabled:opacity-40", gFocus, className)}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------------------------

export function Card({ title, action, children, className, bodyClassName }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("rounded-lg border border-(--g-border) bg-(--g-surface)", className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 px-4 pb-1 pt-3">
          {title && <h3 className="text-[15px] font-medium text-(--g-text)">{title}</h3>}
          {action}
        </header>
      )}
      <div className={cn("px-4 pb-4 pt-2", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Notice({ tone = "info", children, action, onDismiss, className }: { tone?: "info" | "warning" | "error" | "success"; children: ReactNode; action?: ReactNode; onDismiss?: () => void; className?: string }) {
  const t = {
    info: "bg-(--g-primary-soft) border-(--g-primary)/30",
    warning: "bg-(--g-yellow-soft) border-(--g-yellow)/40",
    error: "bg-(--g-red-soft) border-(--g-red)/40",
    success: "bg-(--g-green-soft) border-(--g-green)/40",
  }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-lg border px-4 py-2.5 text-[13px] leading-5", t, className)}>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss} className={cn("-mr-1 rounded-full p-0.5 text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------------------------

export interface MenuItem {
  label: ReactNode;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  hint?: ReactNode;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
}

export function Menu({
  label,
  trigger,
  items,
  align = "start",
  width = "w-60",
  header,
}: {
  label: string;
  trigger: (p: PopoverTriggerProps & { open: boolean }) => ReactNode;
  items: Array<MenuItem | "divider" | { heading: string }>;
  align?: "start" | "end" | "center";
  width?: string;
  header?: ReactNode;
}) {
  return (
    <Popover label={label} align={align} trigger={trigger} panelClassName={cn("!rounded-md !border-(--g-border) !bg-(--g-surface) !text-(--g-text) py-1", width)}>
      {(close) => (
        <div role="menu" aria-label={label} className="max-h-[60vh] overflow-y-auto">
          {header}
          {items.map((it, i) => {
            if (it === "divider") return <hr key={i} className="my-1 border-(--g-border)" />;
            if ("heading" in it)
              return (
                <p key={i} className="px-4 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-(--g-text-3)">
                  {it.heading}
                </p>
              );
            const body = (
              <>
                {it.icon !== undefined ? <span className="flex w-5 justify-center text-(--g-text-2)">{it.icon}</span> : it.checked !== undefined ? <span className="w-5 text-(--g-primary)">{it.checked ? "✓" : ""}</span> : null}
                <span className="min-w-0 flex-1">
                  <span className="block">{it.label}</span>
                  {it.hint && <span className="block text-xs text-(--g-text-2)">{it.hint}</span>}
                </span>
              </>
            );
            const cls = cn("flex w-full items-start gap-2 px-4 py-2 text-left text-sm hover:bg-(--g-hover) disabled:opacity-40", it.danger && "text-(--g-red)", gFocus);
            return it.href ? (
              <Link key={i} role="menuitem" href={it.href} className={cls} onClick={close}>
                {body}
              </Link>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                className={cls}
                onClick={() => {
                  close();
                  it.onSelect?.();
                }}
              >
                {body}
              </button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}

export function DropButton({ children, className, open, ...p }: PopoverTriggerProps & { open: boolean; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      {...p}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-(--g-text-2) hover:bg-(--g-hover)",
        open && "bg-(--g-hover) text-(--g-text)",
        gFocus,
        className,
      )}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------------------------

export function GInput({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return (
    <input
      {...rest}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-9 w-full rounded border bg-(--g-surface) px-3 text-sm text-(--g-text) placeholder:text-(--g-text-3) focus:border-(--g-primary) focus:outline-none focus:ring-1 focus:ring-(--g-primary)",
        invalid ? "border-(--g-red)" : "border-(--g-border-strong)",
        className,
      )}
    />
  );
}

export function GSelect({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...rest}
      className={cn("h-9 rounded border border-(--g-border-strong) bg-(--g-surface) px-2 text-sm text-(--g-text) focus:border-(--g-primary) focus:outline-none focus:ring-1 focus:ring-(--g-primary)", className)}
    >
      {children}
    </select>
  );
}

export function GCheckbox({ checked, indeterminate, onChange, label, className }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <input
      ref={(el) => {
        if (el) el.indeterminate = !!indeterminate && !checked;
      }}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className={cn("size-4 cursor-pointer accent-(--g-primary)", className)}
    />
  );
}

/** Money input with a "$" prefix (USD accounts). */
export function MoneyInput({ value, onChange, invalid, autoFocus, label, className }: { value: string; onChange: (v: string) => void; invalid?: boolean; autoFocus?: boolean; label: string; className?: string }) {
  return (
    <div className={cn("relative", className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-(--g-text-2)">$</span>
      <GInput aria-label={label} inputMode="decimal" autoFocus={autoFocus} value={value} invalid={invalid} onChange={(e) => onChange(e.target.value)} className="pl-6 tabular-nums" />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Status dot + hover bubble
// ---------------------------------------------------------------------------------------------

export type Tone = "green" | "yellow" | "red" | "grey";
const DOT: Record<Tone, string> = { green: "bg-(--g-green)", yellow: "bg-(--g-yellow)", red: "bg-(--g-red)", grey: "bg-(--g-grey)" };

export function StatusDot({ tone, className, hollow }: { tone: Tone; className?: string; hollow?: boolean }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-full", hollow ? "border-2 border-(--g-grey) bg-transparent" : DOT[tone], className)} />;
}

/** Hover/focus bubble (Google's status bubbles, column header help). */
export function HoverCard({ children, content, className, width = "w-80" }: { children: ReactNode; content: ReactNode; className?: string; width?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 120);
  };
  return (
    <span className={cn("relative inline-flex", className)} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <span aria-describedby={open ? id : undefined} className="inline-flex min-w-0">
        {children}
      </span>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cn("absolute left-0 top-full z-[850] mt-1 rounded-lg border border-(--g-border) bg-(--g-surface) p-3 text-left text-[13px] font-normal leading-5 text-(--g-text) shadow-(--g-shadow)", width)}
        >
          {content}
        </span>
      )}
    </span>
  );
}

export function StatusLabel({
  tone,
  label,
  details,
  footer,
}: {
  tone: Tone;
  label: string;
  details: Array<{ title: string; body: string }>;
  footer?: ReactNode;
}) {
  return (
    <HoverCard
      content={
        <span className="block space-y-2">
          {details.map((d, i) => (
            <span key={i} className="block">
              <span className="block font-medium">{d.title}</span>
              {d.body && <span className="block text-(--g-text-2)">{d.body}</span>}
            </span>
          ))}
          {footer && <span className="block pt-1">{footer}</span>}
        </span>
      }
    >
      <button type="button" className={cn("inline-flex min-w-0 items-center gap-1.5 rounded text-left text-[13px] underline decoration-dotted decoration-(--g-text-3) underline-offset-4", gFocus)}>
        {tone !== "green" && tone !== "grey" ? <StatusDot tone={tone} className="size-2" /> : null}
        <span className="truncate">{label}</span>
      </button>
    </HoverCard>
  );
}

// ---------------------------------------------------------------------------------------------
// Coaching tips (only when Settings > Coaching is on)
// ---------------------------------------------------------------------------------------------

export function CoachTip({ title, children, className, learnMore }: { title?: string; children: ReactNode; className?: string; learnMore?: string }) {
  const state = useSimState();
  const [hidden, setHidden] = useState(false);
  if (!state?.settings.coaching || hidden) return null;
  return (
    <aside className={cn("flex items-start gap-3 rounded-lg border border-dashed border-(--g-primary)/50 bg-(--g-primary-soft)/60 px-4 py-2.5 text-[13px] leading-5", className)} aria-label="Coaching tip">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-(--g-primary)" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-(--g-primary)">Paperbid coach{title ? ` · ${title}` : ""}</p>
        <div className="text-(--g-text)">{children}</div>
        {learnMore && (
          <a href={learnMore} target="_blank" rel="noreferrer" className="text-(--g-primary) hover:underline">
            Learn more in the Google Ads Help Center
          </a>
        )}
      </div>
      <button type="button" aria-label="Hide tip" onClick={() => setHidden(true)} className={cn("-mr-1 rounded-full p-0.5 text-(--g-text-2) hover:bg-(--g-hover)", gFocus)}>
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------
// Tabs (Google's underlined tabs)
// ---------------------------------------------------------------------------------------------

export function UnderlineTabs<T extends string>({ tabs, value, onChange, className }: { tabs: Array<{ id: T; label: ReactNode }>; value: T; onChange: (id: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cn("flex gap-1 overflow-x-auto border-b border-(--g-border)", className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative h-10 shrink-0 px-4 text-sm font-medium",
            value === t.id ? "text-(--g-primary) after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t after:bg-(--g-primary)" : "text-(--g-text-2) hover:bg-(--g-hover)",
            gFocus,
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-(--g-surface-3)", className)} />;
}

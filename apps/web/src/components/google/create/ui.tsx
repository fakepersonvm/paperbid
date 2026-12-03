"use client";
// Google Ads (simulated) look-and-feel primitives for the ui-create surfaces: Material-style cards,
// expandable setting panels, text fields with character counters, radio cards, chips, banners,
// status dots, the Ad Strength meter and simple tables. Own visual identity: no Google logos or marks.
// OWNER: google ui-create.

import { createContext, useContext, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Info, X, XCircle } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { AD_STRENGTH_LABEL, AD_STRENGTH_RANK, displayTextLength, type GoogleAdStrength } from "./lib/engine";

export const G = {
  blue: "var(--g-primary)",
  text: "text-(--g-text)",
  sub: "text-(--g-text-2)",
  border: "border-(--g-border)",
};

// ---------------------------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------------------------

type BtnVariant = "primary" | "outline" | "text" | "danger" | "tonal";
const btnBase = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--g-primary) disabled:cursor-not-allowed disabled:opacity-45";
const btnVariants: Record<BtnVariant, string> = {
  primary: "bg-(--g-primary) text-(--g-on-primary) hover:bg-(--g-primary-hover) hover:shadow-sm",
  outline: "border border-(--g-border) bg-(--g-surface) text-(--g-primary) hover:bg-(--g-hover) hover:border-(--g-primary)",
  text: "text-(--g-primary) hover:bg-(--g-hover)",
  danger: "bg-(--g-red) text-(--g-on-primary) hover:opacity-90",
  tonal: "bg-(--g-primary-soft) text-(--g-nav-active-text) hover:opacity-90",
};

export function GButton({ variant = "outline", size = "md", className, loading, children, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md"; loading?: boolean }) {
  return (
    <button type={type} className={cn(btnBase, btnVariants[variant], size === "sm" ? "h-8 px-3" : "h-9 px-5", className)} disabled={rest.disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function GLinkButton({ href, variant = "outline", size = "md", className, children }: { href: string; variant?: BtnVariant; size?: "sm" | "md"; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(btnBase, btnVariants[variant], size === "sm" ? "h-8 px-3" : "h-9 px-5", className)}>
      {children}
    </Link>
  );
}

export function GIconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn("inline-flex size-8 items-center justify-center rounded-full text-(--g-text-2) hover:bg-(--g-hover) hover:text-(--g-text) disabled:opacity-40", className)} {...rest}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

export function GPage({ title, subtitle, actions, children, width = "wide", breadcrumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; width?: "narrow" | "wide" | "full"; breadcrumbs?: ReactNode }) {
  return (
    <div className="min-h-full bg-(--g-bg) font-[system-ui,-apple-system,Segoe_UI,Roboto,Arial,sans-serif] text-(--g-text)">
      <div className={cn("mx-auto px-6 py-5", width === "narrow" ? "max-w-4xl" : width === "wide" ? "max-w-7xl" : "max-w-none")}>
        {breadcrumbs && <div className="mb-1 text-xs text-(--g-text-2)">{breadcrumbs}</div>}
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] font-normal leading-tight text-(--g-text)">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-(--g-text-2)">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Accessible name for inputs inside a GField label or a titled GCard (nearest wins), applied as
 * aria-labelledby when the input has no label of its own. */
const GLabelCtx = createContext<string | undefined>(undefined);
function useGLabel(rest: { "aria-label"?: string; "aria-labelledby"?: string; id?: string }, hasOwnLabel = false) {
  const labelId = useContext(GLabelCtx);
  if (!labelId || hasOwnLabel || rest["aria-label"] || rest["aria-labelledby"]) return {};
  return { "aria-labelledby": labelId };
}

export function GCard({ title, description, actions, children, className, padded = true }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; padded?: boolean }) {
  const titleId = useId();
  const parent = useContext(GLabelCtx);
  return (
    <GLabelCtx.Provider value={title ? titleId : parent}>
    <section className={cn("rounded-lg border border-(--g-border) bg-(--g-surface)", className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 border-b border-(--g-surface-3) px-5 py-3.5">
          <div>
            {title && <h2 id={titleId} className="text-base font-medium text-(--g-text)">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-(--g-text-2)">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children !== undefined && <div className={padded ? "px-5 py-4" : ""}>{children}</div>}
    </section>
    </GLabelCtx.Provider>
  );
}

/** Google's collapsible settings row: label left, summary right, expands to the editor. */
export function GPanel({ title, summary, defaultOpen = false, children, error, open: openProp, onToggle }: { title: ReactNode; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode; error?: string | null; open?: boolean; onToggle?: (o: boolean) => void }) {
  const [openState, setOpen] = useState(defaultOpen);
  const open = openProp ?? openState;
  const toggle = () => {
    setOpen(!open);
    onToggle?.(!open);
  };
  return (
    <div className="border-b border-(--g-surface-3) last:border-b-0">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full items-start gap-4 px-5 py-3.5 text-left hover:bg-(--g-hover)">
        <span className="w-56 shrink-0 text-sm font-medium text-(--g-text)">{title}</span>
        <span className={cn("min-w-0 flex-1 text-sm", error ? "text-(--g-red)" : "text-(--g-text-2)")}>{error ?? (open ? null : summary)}</span>
        <ChevronDown className={cn("size-5 shrink-0 text-(--g-text-2) transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <div className="px-5 pb-5 pl-[15.25rem] max-md:pl-5">{children}</div>}
    </div>
  );
}

export function GSection({ title, description, children, className }: { title?: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-3", className)}>
      {title && <h3 className="text-sm font-medium text-(--g-text)">{title}</h3>}
      {description && <p className="-mt-2 text-sm text-(--g-text-2)">{description}</p>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------

const fieldBase = "w-full rounded border bg-(--g-surface) px-3 text-sm text-(--g-text) placeholder:text-(--g-text-3) focus:outline-none focus:ring-2 disabled:bg-(--g-surface-2) disabled:text-(--g-text-3)";
const fieldOk = "border-(--g-border) focus:border-(--g-primary) focus:ring-(--g-primary)/25";
const fieldErr = "border-(--g-red) focus:border-(--g-red) focus:ring-(--g-red)/25";

export function GField({ label, hint, error, children, counter, optional, className, htmlFor }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; counter?: ReactNode; optional?: boolean; className?: string; htmlFor?: string }) {
  const labelId = useId();
  const parent = useContext(GLabelCtx);
  return (
    <GLabelCtx.Provider value={label ? labelId : parent}>
    <div className={cn("flex flex-col gap-1", className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-sm text-(--g-text)">
          <span id={labelId}>{label}</span>
          {optional && <span className="ml-1 text-(--g-text-3)">(optional)</span>}
        </label>
      )}
      {children}
      {(error || hint || counter) && (
        <div className="flex items-start justify-between gap-2 text-xs">
          <span className={error ? "text-(--g-red)" : "text-(--g-text-2)"} role={error ? "alert" : undefined}>
            {error ?? hint}
          </span>
          {counter}
        </div>
      )}
    </div>
    </GLabelCtx.Provider>
  );
}

export function Counter({ value, max, double = true }: { value: string; max: number; double?: boolean }) {
  const n = double ? displayTextLength(value) : value.length;
  return <span className={cn("tabular-nums", n > max ? "font-medium text-(--g-red)" : "text-(--g-text-2)")}>{`${n} / ${max}`}</span>;
}

export function GInput({ error, className, prefix, suffix, ...props }: InputHTMLAttributes<HTMLInputElement> & { error?: boolean | string | null; prefix?: string; suffix?: string }) {
  const rest = { ...useGLabel(props), ...props };
  if (!prefix && !suffix) return <input aria-invalid={error ? true : undefined} className={cn(fieldBase, "h-10", error ? fieldErr : fieldOk, className)} {...rest} />;
  return (
    <div className={cn("relative flex items-center", className)}>
      {prefix && <span className="pointer-events-none absolute left-3 text-sm text-(--g-text-2)">{prefix}</span>}
      <input aria-invalid={error ? true : undefined} className={cn(fieldBase, "h-10", error ? fieldErr : fieldOk, prefix && "pl-7", suffix && "pr-12")} {...rest} />
      {suffix && <span className="pointer-events-none absolute right-3 text-sm text-(--g-text-2)">{suffix}</span>}
    </div>
  );
}

/** Text input with label, counter and inline error (Google's ad text fields). */
export function GTextField({ label, value, onChange, max, error, hint, placeholder, multiline, rows = 3, optional, className, disabled, trailing, double = true, inputProps }: {
  label?: ReactNode;
  value: string;
  onChange(v: string): void;
  max?: number;
  error?: string | null;
  hint?: ReactNode;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  optional?: boolean;
  className?: string;
  disabled?: boolean;
  trailing?: ReactNode;
  double?: boolean;
  inputProps?: InputHTMLAttributes<HTMLInputElement>;
}) {
  const id = useId();
  const named = useGLabel(inputProps ?? {}, !!label);
  const over = max !== undefined && (double ? displayTextLength(value) : value.length) > max;
  return (
    <GField htmlFor={id} label={label} hint={hint} optional={optional} error={error ?? (over ? `Too long. Use ${max} characters or fewer` : null)} counter={max !== undefined ? <Counter value={value} max={max} double={double} /> : undefined} className={className}>
      <div className="flex items-center gap-1">
        {multiline ? (
          <textarea id={id} {...named} rows={rows} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-invalid={error || over ? true : undefined} className={cn(fieldBase, "py-2 leading-relaxed", error || over ? fieldErr : fieldOk)} />
        ) : (
          <input id={id} {...named} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} aria-invalid={error || over ? true : undefined} className={cn(fieldBase, "h-10", error || over ? fieldErr : fieldOk)} {...inputProps} />
        )}
        {trailing}
      </div>
    </GField>
  );
}

export function GTextarea({ error, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { error?: boolean | string | null }) {
  const rest = { ...useGLabel(props), ...props };
  return <textarea aria-invalid={error ? true : undefined} className={cn(fieldBase, "py-2 leading-relaxed", error ? fieldErr : fieldOk, className)} {...rest} />;
}

export function GSelect({ options, className, error, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { options: Array<{ value: string; label: string; disabled?: boolean }>; error?: boolean | string | null }) {
  const rest = { ...useGLabel(props), ...props };
  return (
    <div className={cn("relative", className)}>
      <select aria-invalid={error ? true : undefined} className={cn(fieldBase, "h-10 appearance-none pr-9", error ? fieldErr : fieldOk)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 size-5 text-(--g-text-2)" aria-hidden="true" />
    </div>
  );
}

export function GRadio({ name, value, checked, onChange, label, description, disabled }: { name: string; value: string; checked: boolean; onChange(v: string): void; label: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 py-1.5 text-sm", disabled && "cursor-not-allowed opacity-50")}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onChange(value)} className="mt-0.5 size-4 accent-(--g-primary)" />
      <span>
        <span className="text-(--g-text)">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-(--g-text-2)">{description}</span>}
      </span>
    </label>
  );
}

export function GCheckbox({ checked, onChange, label, description, disabled, className }: { checked: boolean; onChange(v: boolean): void; label: ReactNode; description?: ReactNode; disabled?: boolean; className?: string }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 py-1.5 text-sm", disabled && "cursor-not-allowed opacity-50", className)}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 rounded accent-(--g-primary)" />
      <span>
        <span className="text-(--g-text)">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-(--g-text-2)">{description}</span>}
      </span>
    </label>
  );
}

export function GToggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange(v: boolean): void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-start justify-between gap-4 py-1.5 text-sm", disabled && "cursor-not-allowed opacity-50")}>
      {(label || description) && (
        <span>
          <span className="text-(--g-text)">{label}</span>
          {description && <span className="mt-0.5 block text-xs text-(--g-text-2)">{description}</span>}
        </span>
      )}
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="h-3.5 w-9 rounded-full bg-(--g-border-strong) transition-colors peer-checked:bg-(--g-primary-soft)" />
        <span className="absolute -top-[3px] left-0 size-5 rounded-full bg-(--g-surface) shadow ring-1 ring-black/10 transition-transform peer-checked:translate-x-4 peer-checked:bg-(--g-primary)" />
      </span>
    </label>
  );
}

/** Large selectable card (objective / campaign type pickers). */
export function GChoiceCard({ selected, onSelect, icon, title, description, disabled, badge }: { selected: boolean; onSelect(): void; icon?: ReactNode; title: ReactNode; description?: ReactNode; disabled?: boolean; badge?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        "relative flex h-full flex-col items-start gap-2 rounded-lg border bg-(--g-surface) p-4 text-left transition-shadow hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "border-(--g-primary) ring-2 ring-(--g-primary)" : "border-(--g-border)",
      )}
    >
      {selected && <CheckCircle2 className="absolute right-3 top-3 size-5 text-(--g-primary)" aria-hidden="true" />}
      {icon && <span className="text-(--g-primary)">{icon}</span>}
      <span className="pr-6 text-sm font-medium text-(--g-text)">{title}</span>
      {description && <span className="text-xs leading-relaxed text-(--g-text-2)">{description}</span>}
      {badge}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------------------------

export function GBanner({ tone = "info", title, children, action, onDismiss }: { tone?: "info" | "warning" | "error" | "success"; title?: ReactNode; children?: ReactNode; action?: ReactNode; onDismiss?: () => void }) {
  const t = {
    info: { cls: "border-(--g-primary-soft) bg-(--g-primary-soft)", icon: <Info className="size-5 text-(--g-primary)" /> },
    warning: { cls: "border-(--g-yellow-soft) bg-(--g-yellow-soft)", icon: <AlertTriangle className="size-5 text-(--g-yellow)" /> },
    error: { cls: "border-(--g-red-soft) bg-(--g-red-soft)", icon: <XCircle className="size-5 text-(--g-red)" /> },
    success: { cls: "border-(--g-green-soft) bg-(--g-green-soft)", icon: <CheckCircle2 className="size-5 text-(--g-green)" /> },
  }[tone];
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border px-4 py-3 text-sm", t.cls)} role={tone === "error" ? "alert" : "status"}>
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {t.icon}
      </span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium text-(--g-text)">{title}</p>}
        {children && <div className="text-(--g-text)">{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-(--g-text-2) hover:text-(--g-text)">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function StatusDot({ tone, label, title }: { tone: "green" | "yellow" | "red" | "grey"; label?: ReactNode; title?: string }) {
  const c = { green: "bg-(--g-green)", yellow: "bg-(--g-yellow)", red: "bg-(--g-red)", grey: "bg-(--g-grey)" }[tone];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm" title={title}>
      <span className={cn("inline-block size-2 shrink-0 rounded-full", c)} aria-hidden="true" />
      {label}
    </span>
  );
}

export function GChip({ children, onRemove, tone = "default", onClick, selected }: { children: ReactNode; onRemove?: () => void; tone?: "default" | "blue" | "red" | "green" | "yellow"; onClick?: () => void; selected?: boolean }) {
  const t = { default: "border-(--g-border) bg-(--g-surface) text-(--g-text)", blue: "border-(--g-primary-soft) bg-(--g-primary-soft) text-(--g-nav-active-text)", red: "border-(--g-red-soft) bg-(--g-red-soft) text-(--g-red)", green: "border-(--g-green-soft) bg-(--g-green-soft) text-(--g-green)", yellow: "border-(--g-yellow-soft) bg-(--g-yellow-soft) text-(--g-yellow)" }[selected ? "blue" : tone];
  const inner = (
    <>
      {selected && <CheckCircle2 className="size-3.5" aria-hidden="true" />}
      <span className="truncate">{children}</span>
      {onRemove && (
        <span
          role="button"
          tabIndex={0}
          aria-label="Remove"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onRemove();
            }
          }}
          className="-mr-1 rounded-full p-0.5 hover:bg-black/10"
        >
          <X className="size-3.5" />
        </span>
      )}
    </>
  );
  const cls = cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs", t, onClick && "cursor-pointer hover:shadow-sm");
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} aria-pressed={selected}>
      {inner}
    </button>
  ) : (
    <span className={cls}>{inner}</span>
  );
}

export function InfoTip({ text }: { text: string }) {
  return (
    <span className="ml-1 inline-flex cursor-help align-middle text-(--g-text-3)" title={text} aria-label={text}>
      <CircleHelp className="size-4" />
    </span>
  );
}

export function GEmpty({ title, children, action, icon }: { title: ReactNode; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icon && <div className="mb-2 text-(--g-text-3)">{icon}</div>}
      <p className="text-base text-(--g-text)">{title}</p>
      {children && <div className="max-w-lg text-sm text-(--g-text-2)">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function GDialog({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose(): void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} description={description} footer={footer} size={size} className="font-[system-ui,-apple-system,Segoe_UI,Roboto,Arial,sans-serif] [&_h2]:font-normal">
      {children}
    </Dialog>
  );
}

export function GSpinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-(--g-text-2)" role="status">
      <span className="size-5 animate-spin rounded-full border-2 border-(--g-primary) border-t-transparent" aria-hidden="true" />
      {label}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------------------------

export function GTabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: NoInfer<T>; label: ReactNode; count?: number }>; value: T; onChange(v: T): void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-(--g-border)">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium", value === t.id ? "border-(--g-primary) text-(--g-primary)" : "border-transparent text-(--g-text-2) hover:text-(--g-text)")}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-(--g-surface-2) px-1.5 text-xs text-(--g-text-2)">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------------------------

export interface GColumn<T> {
  id: string;
  header: ReactNode;
  cell(row: T): ReactNode;
  align?: "left" | "right";
  width?: string;
}

export function GTable<T>({ columns, rows, rowKey, empty, onRowClick, selectable, selected, onSelect, footer }: {
  columns: GColumn<T>[];
  rows: T[];
  rowKey(row: T): string;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  selectable?: boolean;
  selected?: Set<string>;
  onSelect?: (keys: Set<string>) => void;
  footer?: ReactNode;
}) {
  const all = rows.length > 0 && rows.every((r) => selected?.has(rowKey(r)));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-(--g-border) bg-(--g-surface) text-left text-xs font-medium text-(--g-text-2)">
            {selectable && (
              <th className="w-10 px-3 py-2.5">
                <input type="checkbox" aria-label="Select all" className="accent-(--g-primary)" checked={all} onChange={(e) => onSelect?.(new Set(e.target.checked ? rows.map(rowKey) : []))} />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.id} className={cn("px-3 py-2.5 font-medium", c.align === "right" && "text-right")} style={c.width ? { width: c.width } : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cn("border-b border-(--g-surface-3) bg-(--g-surface) last:border-b-0 hover:bg-(--g-hover)", onRowClick && "cursor-pointer", selected?.has(k) && "bg-(--g-primary-soft) hover:bg-(--g-primary-soft)")}>
                {selectable && (
                  <td className="w-10 px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label="Select row"
                      className="accent-(--g-primary)"
                      checked={selected?.has(k) ?? false}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                        onSelect?.(next);
                      }}
                    />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.id} className={cn("px-3 py-2.5 align-top text-(--g-text)", c.align === "right" && "text-right tabular-nums")}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {footer}
      </table>
      {rows.length === 0 && (empty ?? <p className="bg-(--g-surface) px-4 py-10 text-center text-sm text-(--g-text-2)">No rows to show</p>)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Ad Strength
// ---------------------------------------------------------------------------------------------

const STRENGTH_COLOR: Record<string, string> = { INCOMPLETE: "var(--g-red)", POOR: "var(--g-red)", AVERAGE: "var(--g-yellow)", GOOD: "var(--g-green)", EXCELLENT: "var(--g-primary)", PENDING: "var(--g-grey)", NO_ADS: "var(--g-grey)", UNSPECIFIED: "var(--g-grey)" };

/** Google's Ad Strength ring with label and action items. */
export function AdStrengthMeter({ strength, actionItems = [], compact }: { strength: GoogleAdStrength; actionItems?: string[]; compact?: boolean }) {
  const rank = Math.max(0, AD_STRENGTH_RANK[strength]);
  const frac = strength === "INCOMPLETE" ? 0.08 : rank / 4;
  const color = STRENGTH_COLOR[strength] ?? "var(--g-grey)";
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <div className={cn("flex gap-3", compact ? "items-center" : "items-start")}>
      <svg width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={`Ad strength: ${AD_STRENGTH_LABEL[strength]}`} className="shrink-0">
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--g-surface-3)" strokeWidth="6" />
        <circle cx="28" cy="28" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 28 28)" style={{ transition: "stroke-dasharray 300ms ease" }} />
      </svg>
      <div className="min-w-0">
        <p className="text-xs text-(--g-text-2)">Ad strength</p>
        <p className="text-base font-medium" style={{ color }}>
          {AD_STRENGTH_LABEL[strength]}
        </p>
        {!compact && actionItems.length > 0 && (
          <ul className="mt-2 space-y-1">
            {actionItems.map((a) => (
              <li key={a} className="flex items-center gap-1.5 text-xs text-(--g-primary)">
                <ChevronRight className="size-3.5" aria-hidden="true" />
                {a}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** "Google Ads (simulated)" tag for surfaces outside the ui-manage shell. */
export function SimulatedTag({ product = "Google Ads" }: { product?: string }) {
  return <span className="rounded border border-(--g-border) bg-(--g-surface) px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-(--g-text-2)">{product} (simulated)</span>;
}

export function KeyValue({ items }: { items: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[minmax(10rem,14rem)_1fr] gap-x-6 gap-y-2 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-(--g-text-2)">{k}</dt>
          <dd className="text-(--g-text)">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

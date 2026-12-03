"use client";
// OWNER: meta ui-create. Small Meta-look primitives for the creation/setup surfaces (Ads Manager style:
// white cards on a light gray canvas, blue primary actions, green Publish). Own visual identity: no
// Meta logos or brand marks. ui-manage has its own set under manage/ui; neither team edits the other's.

import { createContext, forwardRef, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, X, XCircle } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useNativeDialog } from "@/components/ui/dialog";

/** Set by MField (when it has a label and no explicit htmlFor) so the inputs inside it get an
 * accessible name via aria-labelledby. Several inputs may share one field label. */
const FieldLabelCtx = createContext<string | undefined>(undefined);
function useFieldLabel(rest: { "aria-label"?: string; "aria-labelledby"?: string; id?: string }) {
  const labelId = useContext(FieldLabelCtx);
  if (!labelId || rest["aria-label"] || rest["aria-labelledby"]) return {};
  return { "aria-labelledby": labelId };
}

export const META_FONT = 'Roboto, "Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';

// ---------------------------------------------------------------- Buttons

type MButtonVariant = "primary" | "success" | "secondary" | "ghost" | "danger" | "link" | "outline";
const BTN: Record<MButtonVariant, string> = {
  primary: "bg-(--m-blue) text-(--m-on-blue) hover:bg-(--m-blue-hover) disabled:opacity-50",
  success: "bg-(--m-green) text-(--m-on-green) hover:bg-(--m-green-hover) disabled:opacity-50",
  secondary: "bg-(--m-rule-2) text-(--m-ink) hover:bg-(--m-hover) disabled:text-(--m-ink-3)",
  outline: "border border-(--m-rule) bg-(--m-card) text-(--m-ink) hover:bg-(--m-hover) disabled:text-(--m-ink-3)",
  ghost: "text-(--m-ink) hover:bg-(--m-rule-2) disabled:text-(--m-ink-3)",
  danger: "bg-(--m-red) text-white hover:bg-(--m-red)/90 disabled:opacity-50",
  link: "text-(--m-blue) hover:underline px-0 disabled:text-(--m-ink-3)",
};

export interface MButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MButtonVariant;
  size?: "xs" | "sm" | "md";
  icon?: ReactNode;
  loading?: boolean;
}

export const MButton = forwardRef<HTMLButtonElement, MButtonProps>(function MButton({ variant = "secondary", size = "md", icon, loading, className, children, disabled, type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--m-blue) disabled:cursor-not-allowed",
        size === "xs" ? "h-7 px-2 text-xs" : size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-sm",
        BTN[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

// ---------------------------------------------------------------- Toggle

export function MToggle({ checked, onChange, disabled, label, size = "md", id }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; size?: "sm" | "md"; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--m-blue) disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-4 w-7" : "h-5 w-9",
        checked ? "bg-(--m-blue)" : "bg-(--m-gray-dot)",
      )}
    >
      <span className={cn("inline-block rounded-full bg-(--m-card) shadow transition-transform", size === "sm" ? "size-3" : "size-4", checked ? (size === "sm" ? "translate-x-3.5" : "translate-x-[18px]") : "translate-x-0.5")} />
    </button>
  );
}

// ---------------------------------------------------------------- Inputs

const FIELD = "w-full rounded-md border bg-(--m-card) px-3 text-sm text-(--m-ink) placeholder:text-(--m-ink-3) focus:outline-none focus:ring-2 focus:ring-(--m-blue)/30 disabled:bg-(--m-hover) disabled:text-(--m-ink-3)";
const fieldBorder = (error?: boolean) => (error ? "border-(--m-red) focus:border-(--m-red)" : "border-(--m-rule) focus:border-(--m-blue)");

export interface MInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "prefix"> {
  error?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
}

export const MInput = forwardRef<HTMLInputElement, MInputProps>(function MInput({ error, prefix, suffix, className, ...props }, ref) {
  const rest = { ...useFieldLabel(props), ...props };
  if (!prefix && !suffix) return <input ref={ref} className={cn(FIELD, "h-9", fieldBorder(error), className)} {...rest} />;
  return (
    <div className={cn("flex h-9 items-center rounded-md border bg-(--m-card) focus-within:ring-2 focus-within:ring-(--m-blue)/30", fieldBorder(error), rest.disabled && "bg-(--m-hover)", className)}>
      {prefix && <span className="pl-3 text-sm text-(--m-ink-3)">{prefix}</span>}
      <input ref={ref} className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm text-(--m-ink) placeholder:text-(--m-ink-3) focus:outline-none disabled:text-(--m-ink-3)" {...rest} />
      {suffix && <span className="pr-3 text-sm text-(--m-ink-3)">{suffix}</span>}
    </div>
  );
});

export const MTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { error?: boolean }>(function MTextarea({ error, className, ...props }, ref) {
  const rest = { ...useFieldLabel(props), ...props };
  return <textarea ref={ref} className={cn(FIELD, "min-h-[72px] py-2 leading-5", fieldBorder(error), className)} {...rest} />;
});

export interface MSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export const MSelect = forwardRef<HTMLSelectElement, Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & { options: MSelectOption[]; error?: boolean; placeholder?: string }>(function MSelect({ options, error, placeholder, className, ...props }, ref) {
  const rest = { ...useFieldLabel(props), ...props };
  return (
    <div className={cn("relative", className)}>
      <select ref={ref} className={cn(FIELD, "h-9 appearance-none pr-8", fieldBorder(error))} {...rest}>
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-(--m-ink-3)" aria-hidden />
    </div>
  );
});

/** Number input that commits on blur/Enter (keeps typing smooth while drafts autosave). */
export function MNumberInput({ value, onCommit, min, max, step = 0.01, prefix, suffix, error, disabled, placeholder, className, ariaLabel }: { value: number | null; onCommit: (v: number | null) => void; min?: number; max?: number; step?: number; prefix?: ReactNode; suffix?: ReactNode; error?: boolean; disabled?: boolean; placeholder?: string; className?: string; ariaLabel?: string }) {
  const [text, setText] = useState(value === null || value === undefined ? "" : String(value));
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : value === null || value === undefined ? "" : String(value);
  const commit = () => {
    const t = text.replace(/[$,\s%]/g, "");
    if (t === "") return onCommit(null);
    let n = Number(t);
    if (!Number.isFinite(n)) return;
    if (min !== undefined && n < min) n = min;
    if (max !== undefined && n > max) n = max;
    onCommit(Math.round(n * 100) / 100);
  };
  return (
    <MInput
      inputMode="decimal"
      value={shown}
      prefix={prefix}
      suffix={suffix}
      error={error}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={className}
      step={step}
      onFocus={() => {
        setText(value === null || value === undefined ? "" : String(value));
        setFocused(true);
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** Text input that commits on blur (or debounced while typing). */
export function MTextInput({ value, onCommit, debounceMs = 450, multiline, error, className, ...rest }: { value: string; onCommit: (v: string) => void; debounceMs?: number; multiline?: boolean; error?: boolean; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "prefix">) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(onCommit);
  useEffect(() => {
    latest.current = onCommit;
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const shown = focused ? text : value;
  const change = (v: string) => {
    setText(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(v), debounceMs);
  };
  const blur = () => {
    setFocused(false);
    if (timer.current) clearTimeout(timer.current);
    if (text !== value) latest.current(text);
  };
  if (multiline)
    return (
      <MTextarea
        value={shown}
        error={error}
        className={className}
        placeholder={rest.placeholder}
        disabled={rest.disabled}
        aria-label={rest["aria-label"]}
        maxLength={rest.maxLength}
        onFocus={() => {
          setText(value);
          setFocused(true);
        }}
        onChange={(e) => change(e.target.value)}
        onBlur={blur}
      />
    );
  return (
    <MInput
      {...rest}
      value={shown}
      error={error}
      className={className}
      onFocus={() => {
        setText(value);
        setFocused(true);
      }}
      onChange={(e) => change(e.target.value)}
      onBlur={blur}
    />
  );
}

export function MCheckbox({ checked, onChange, label, description, disabled, indeterminate }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode; disabled?: boolean; indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", disabled ? "cursor-not-allowed text-(--m-ink-3)" : "cursor-pointer text-(--m-ink)")}>
      <input ref={ref} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-(--m-blue)" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block leading-5">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] leading-5 text-(--m-ink-3)">{description}</span>}
      </span>
    </label>
  );
}

export function MRadio({ checked, onChange, label, description, disabled, name, badge }: { checked: boolean; onChange: () => void; label: ReactNode; description?: ReactNode; disabled?: boolean; name?: string; badge?: ReactNode }) {
  return (
    <label className={cn("flex items-start gap-2.5 text-sm", disabled ? "cursor-not-allowed text-(--m-ink-3)" : "cursor-pointer text-(--m-ink)")}>
      <input type="radio" name={name} className="mt-0.5 size-4 shrink-0 accent-(--m-blue)" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="min-w-0">
        <span className="flex items-center gap-2 leading-5 font-medium">
          {label}
          {badge}
        </span>
        {description && <span className="mt-0.5 block text-[13px] leading-5 font-normal text-(--m-ink-3)">{description}</span>}
      </span>
    </label>
  );
}

// ---------------------------------------------------------------- Layout

export function MSection({ id, title, info, right, children, className, subtitle, tone }: { id?: string; title?: ReactNode; info?: string; right?: ReactNode; children: ReactNode; className?: string; subtitle?: ReactNode; tone?: "default" | "advantage" }) {
  return (
    <section id={id} className={cn("scroll-mt-4 rounded-lg border border-(--m-rule) bg-(--m-card) p-4 shadow-[0_1px_2px_rgba(0,0,0,0.05)]", tone === "advantage" && "border-(--m-blue)/40 bg-gradient-to-b from-(--m-sel) to-white", className)}>
      {(title || right) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h3 className="flex items-center gap-1.5 text-[15px] font-bold text-(--m-ink)">
                {title}
                {info && <InfoTip text={info} />}
              </h3>
            )}
            {subtitle && <p className="mt-0.5 text-[13px] text-(--m-ink-3)">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

export function MField({ label, info, error, hint, counter, children, className, optional, htmlFor }: { label?: ReactNode; info?: string; error?: string | null; hint?: ReactNode; counter?: ReactNode; children: ReactNode; className?: string; optional?: boolean; htmlFor?: string }) {
  const labelId = useId();
  return (
    <FieldLabelCtx.Provider value={label && !htmlFor ? labelId : undefined}>
    <div className={cn("space-y-1.5", className)}>
      {(label || counter) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={htmlFor} className="flex items-center gap-1.5 text-[13px] font-semibold text-(--m-ink)">
              <span id={labelId}>{label}</span>
              {optional && <span className="font-normal text-(--m-ink-3)">· Optional</span>}
              {info && <InfoTip text={info} />}
            </label>
          )}
          {counter}
        </div>
      )}
      {children}
      {error ? (
        <p className="flex items-start gap-1.5 text-[13px] text-(--m-red)" role="alert">
          <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12px] leading-4 text-(--m-ink-3)">{hint}</p>
      ) : null}
    </div>
    </FieldLabelCtx.Provider>
  );
}

export function InfoTip({ text, className }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className={cn("relative inline-flex", className)} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-describedby={open ? id : undefined} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} className="text-(--m-ink-3) hover:text-(--m-ink-2)" aria-label="More information">
        <Info className="size-3.5" aria-hidden />
      </button>
      {open && (
        <span id={id} role="tooltip" className="absolute top-5 left-1/2 z-50 w-64 -translate-x-1/2 rounded-md bg-(--m-ink) px-3 py-2 text-[12px] leading-4 font-normal text-white shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}

const TONE_DOT = { green: "bg-(--m-green)", gray: "bg-(--m-gray-dot)", yellow: "bg-(--m-yellow)", red: "bg-(--m-red)", blue: "bg-(--m-blue)" } as const;
export function StatusDot({ tone, label, detail }: { tone: keyof typeof TONE_DOT; label: string; detail?: string | null }) {
  return (
    <span className="inline-flex min-w-0 items-start gap-1.5 text-[13px] text-(--m-ink)">
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden />
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {detail && <span className="block truncate text-[12px] text-(--m-ink-3)">{detail}</span>}
      </span>
    </span>
  );
}

const BADGE = {
  gray: "bg-(--m-rule-2) text-(--m-ink-2)",
  blue: "bg-(--m-blue-soft) text-(--m-sel-ink)",
  green: "bg-(--m-green-soft) text-(--m-green)",
  yellow: "bg-(--m-yellow-soft) text-(--m-yellow)",
  red: "bg-(--m-red-soft) text-(--m-red)",
  purple: "bg-(--m-blue-soft) text-(--m-sel-ink)",
} as const;
export function MBadge({ tone = "gray", children, className }: { tone?: keyof typeof BADGE; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap", BADGE[tone], className)}>{children}</span>;
}

export function MBanner({ tone = "info", title, children, action, onDismiss, className }: { tone?: "info" | "warning" | "error" | "success"; title?: ReactNode; children?: ReactNode; action?: ReactNode; onDismiss?: () => void; className?: string }) {
  const Icon = tone === "error" ? XCircle : tone === "warning" ? AlertTriangle : tone === "success" ? CheckCircle2 : Info;
  const tones = {
    info: "border-(--m-blue)/40 bg-(--m-sel) text-(--m-ink) [&_svg.lead]:text-(--m-blue)",
    warning: "border-(--m-yellow)/50 bg-(--m-yellow-soft) text-(--m-ink) [&_svg.lead]:text-(--m-yellow)",
    error: "border-(--m-red)/40 bg-(--m-red-soft) text-(--m-ink) [&_svg.lead]:text-(--m-red)",
    success: "border-(--m-green)/40 bg-(--m-green-soft) text-(--m-ink) [&_svg.lead]:text-(--m-green)",
  };
  return (
    <div className={cn("flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-[13px]", tones[tone], className)} role={tone === "error" ? "alert" : "status"}>
      <Icon className="lead mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn("leading-5 text-(--m-ink-2)", title && "mt-0.5")}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="text-(--m-ink-3) hover:text-(--m-ink)" aria-label="Dismiss">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function MTabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cn("flex gap-1 overflow-x-auto border-b border-(--m-rule)", className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
            value === t.id ? "border-(--m-blue) text-(--m-blue)" : "border-transparent text-(--m-ink-2) hover:text-(--m-ink)",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-(--m-rule-2) px-1.5 text-[11px] text-(--m-ink-2)">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function MDialog({ open, onClose, title, subtitle, children, footer, width = "max-w-xl", dismissible = true, bodyClassName }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children?: ReactNode; footer?: ReactNode; width?: string; dismissible?: boolean; bodyClassName?: string }) {
  const ref = useNativeDialog(open, onClose);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
      className={cn("m-auto w-[calc(100vw-2rem)] rounded-xl bg-(--m-card) p-0 text-(--m-ink) shadow-2xl backdrop:bg-black/45", width)}
    >
      {open && (
        <div className="flex max-h-[min(88vh,900px)] flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-(--m-rule) px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-[17px] font-bold">
                {title}
              </h2>
              {subtitle && <p className="mt-0.5 text-[13px] text-(--m-ink-3)">{subtitle}</p>}
            </div>
            {dismissible && (
              <button type="button" onClick={onClose} className="rounded-full p-1 text-(--m-ink-2) hover:bg-(--m-rule-2)" aria-label="Close">
                <X className="size-5" />
              </button>
            )}
          </header>
          <div className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-4", bodyClassName)}>{children}</div>
          {footer && <footer className="flex items-center justify-end gap-2 border-t border-(--m-rule) px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function MEmpty({ icon, title, body, action }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      {icon && <div className="mb-1 flex size-12 items-center justify-center rounded-full bg-(--m-blue-soft) text-(--m-blue)">{icon}</div>}
      <p className="text-[15px] font-bold text-(--m-ink)">{title}</p>
      {body && <p className="max-w-md text-[13px] leading-5 text-(--m-ink-3)">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function CharCounter({ value, recommended, max }: { value: string; recommended: number; max: number }) {
  const n = value.length;
  const over = n > recommended;
  return (
    <span className={cn("text-[12px] tabular-nums", n > max ? "font-semibold text-(--m-red)" : over ? "text-(--m-yellow)" : "text-(--m-ink-3)")} title={`Recommended: ${recommended} characters. Maximum: ${max}.`}>
      {n}/{recommended}
    </span>
  );
}

/** Click-to-open action menu (Ads Manager "..." / "Create" dropdowns). */
export function MMenu({ trigger, items, align = "left" }: { trigger: (p: { open: boolean; toggle: () => void }) => ReactNode; items: ({ label: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; description?: string } | "divider")[]; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div role="menu" className={cn("absolute z-40 mt-1 min-w-48 overflow-hidden rounded-lg border border-(--m-rule) bg-(--m-card) py-1 shadow-xl", align === "right" ? "right-0" : "left-0")}>
          {items.map((it, i) =>
            it === "divider" ? (
              <div key={i} className="my-1 border-t border-(--m-rule)" />
            ) : (
              <button
                key={i}
                role="menuitem"
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                className={cn("block w-full px-3 py-2 text-left text-sm hover:bg-(--m-hover) disabled:cursor-not-allowed disabled:opacity-50", it.danger ? "text-(--m-red)" : "text-(--m-ink)")}
              >
                {it.label}
                {it.description && <span className="block text-[12px] text-(--m-ink-3)">{it.description}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export const TABLE = {
  wrap: "overflow-x-auto rounded-lg border border-(--m-rule) bg-(--m-card)",
  table: "w-full border-collapse text-left text-[13px] text-(--m-ink)",
  th: "border-b border-(--m-rule) bg-(--m-card-2) px-3 py-2 text-[12px] font-semibold whitespace-nowrap text-(--m-ink-2)",
  td: "border-b border-(--m-rule-2) px-3 py-2.5 align-top",
  tr: "hover:bg-(--m-hover)",
};

export function MSpinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-(--m-ink-3)" role="status">
      <Loader2 className="size-5 animate-spin text-(--m-blue)" aria-hidden />
      {label}
    </div>
  );
}

/** Small key/value row used in details panels. */
export function KV({ k, v, className }: { k: ReactNode; v: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 py-1.5 text-[13px]", className)}>
      <span className="text-(--m-ink-3)">{k}</span>
      <span className="text-right font-medium text-(--m-ink)">{v}</span>
    </div>
  );
}

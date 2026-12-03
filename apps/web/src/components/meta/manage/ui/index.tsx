"use client";
// Shared Meta Ads (simulated) primitives in the Ads Manager look. OWNER: meta ui-manage.
// ui-create may import these read-only (docs/platforms/meta.md 6.2).
//   MButton, MIconButton, MToggle, MCheckbox, MMenu (+ MMenuItem, MMenuLabel, MMenuSep), MHoverCard,
//   MDialog, MBadge, MStatusDot, MSpinner, MNotice, MTabs

import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { useNativeDialog } from "@/components/ui/dialog";

// ---- buttons ---------------------------------------------------------------------------

export type MButtonVariant = "primary" | "create" | "secondary" | "ghost" | "danger" | "link";

const BTN: Record<MButtonVariant, string> = {
  primary: "bg-(--m-blue) text-(--m-on-blue) hover:bg-(--m-blue-hover) border border-transparent",
  create: "bg-(--m-green) text-(--m-on-green) hover:bg-(--m-green-hover) border border-transparent",
  secondary: "bg-(--m-card) text-(--m-ink) border border-(--m-rule) hover:bg-(--m-hover)",
  ghost: "bg-transparent text-(--m-ink) border border-transparent hover:bg-(--m-hover)",
  danger: "bg-(--m-red) text-white border border-transparent hover:opacity-90",
  link: "bg-transparent text-(--m-blue) border border-transparent hover:underline px-0",
};

export interface MButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: MButtonVariant;
  size?: "sm" | "md";
  icon?: ReactNode;
}

export const MButton = forwardRef<HTMLButtonElement, MButtonProps>(function MButton({ variant = "secondary", size = "md", icon, className, children, type = "button", ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "m-focus inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]",
        BTN[variant],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export const MIconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }>(function MIconButton(
  { label, active, className, children, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "m-focus inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-(--m-rule) bg-(--m-card) text-(--m-ink-2) hover:bg-(--m-hover) hover:text-(--m-ink) disabled:cursor-not-allowed disabled:opacity-40",
        active && "border-(--m-blue) bg-(--m-blue-soft) text-(--m-blue)",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

// ---- toggle / checkbox -----------------------------------------------------------------

export function MToggle({ checked, onChange, label, disabled, size = "md" }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={disabled ? undefined : label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "m-focus relative inline-flex shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "h-4 w-7" : "h-5 w-9",
        checked ? "bg-(--m-blue)" : "bg-(--m-rule)",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block rounded-full bg-white shadow transition-transform",
          size === "sm" ? "size-3" : "size-4",
          checked ? (size === "sm" ? "translate-x-3.5" : "translate-x-[18px]") : "translate-x-0.5",
        )}
      />
    </button>
  );
}

export function MCheckbox({ checked, indeterminate, onChange, label, className }: { checked: boolean; indeterminate?: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className={cn("m-focus size-4 shrink-0 cursor-pointer accent-(--m-blue)", className)}
    />
  );
}

// ---- menu / popover --------------------------------------------------------------------

export function MMenu({
  trigger,
  children,
  align = "start",
  label,
  width = 260,
  className,
}: {
  trigger: (p: { open: boolean; toggle: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  label: string;
  width?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  useLayoutEffect(() => () => setOpen(false), []);
  return (
    <div ref={root} className={cn("relative inline-flex", className)}>
      {trigger({ open, toggle: () => setOpen((o) => !o), "aria-expanded": open, "aria-haspopup": "menu" })}
      {open && (
        <div
          role="menu"
          aria-label={label}
          style={{ width }}
          className={cn(
            "absolute top-full z-[700] mt-1 max-h-[70vh] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-(--m-rule) bg-(--m-card) py-1 text-(--m-ink) shadow-(--m-shadow)",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MMenuItem({
  children,
  onSelect,
  selected,
  disabled,
  hint,
  icon,
  danger,
}: {
  children: ReactNode;
  onSelect?: () => void;
  selected?: boolean;
  disabled?: boolean;
  hint?: ReactNode;
  icon?: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "m-focus flex w-full items-start gap-2 px-3 py-2 text-left text-[13px] hover:bg-(--m-hover) disabled:cursor-not-allowed disabled:opacity-40",
        selected && "bg-(--m-sel) font-semibold text-(--m-sel-ink)",
        danger && "text-(--m-red)",
      )}
    >
      {icon && <span className="mt-0.5 shrink-0 text-(--m-ink-3)">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {hint && <span className="mt-0.5 block text-[12px] font-normal text-(--m-ink-3)">{hint}</span>}
      </span>
    </button>
  );
}

export const MMenuLabel = ({ children }: { children: ReactNode }) => <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-(--m-ink-3) uppercase">{children}</div>;
export const MMenuSep = () => <div role="separator" className="my-1 border-t border-(--m-rule-2)" />;

// ---- hover card (rich tooltip, rendered in a portal so tables don't clip it) ----------

export function MHoverCard({ content, children, width = 300, className, side = "bottom" }: { content: ReactNode; children: ReactNode; width?: number; className?: string; side?: "bottom" | "top" | "right" }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const show = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    let x = side === "right" ? r.right + 8 : r.left;
    if (x + width > vw - 8) x = Math.max(8, vw - width - 8);
    const y = side === "top" ? r.top - 8 : side === "right" ? r.top : r.bottom + 6;
    setPos({ x, y });
  };
  const hide = () => {
    hideTimer.current = setTimeout(() => setPos(null), 120);
  };
  return (
    <span ref={anchor} className={cn("inline-flex", className)} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} aria-describedby={pos ? id : undefined}>
      {children}
      {pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            onPointerEnter={() => hideTimer.current && clearTimeout(hideTimer.current)}
            onPointerLeave={hide}
            style={{ left: pos.x, top: pos.y, width, transform: side === "top" ? "translateY(-100%)" : undefined }}
            className="meta-ui fixed z-[1200] rounded-lg border border-(--m-rule) bg-(--m-card) p-3 text-[13px] leading-snug text-(--m-ink) shadow-(--m-shadow)"
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}

// ---- dialog ----------------------------------------------------------------------------

export function MDialog({
  open,
  onClose,
  title,
  children,
  footer,
  width = 560,
  description,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  description?: ReactNode;
  dismissible?: boolean;
}) {
  const ref = useNativeDialog(open, onClose);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      style={{ width: `min(${width}px, calc(100vw - 2rem))` }}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
      className="meta-ui m-auto rounded-xl border border-(--m-rule) bg-(--m-card) p-0 text-(--m-ink) shadow-(--m-shadow) backdrop:bg-black/40"
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-(--m-rule) px-5 py-3.5">
            <div>
              <h2 id={titleId} className="text-[17px] font-bold leading-tight">
                {title}
              </h2>
              {description && <p className="mt-1 text-[13px] text-(--m-ink-2)">{description}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="m-focus -mr-1 rounded-full p-1 text-(--m-ink-3) hover:bg-(--m-hover)">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          {children && <div className="m-scroll overflow-y-auto px-5 py-4">{children}</div>}
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-(--m-rule) px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// ---- badges / dots / spinner / notices -------------------------------------------------

export type MTone = "green" | "gray" | "yellow" | "red" | "blue";
const DOT: Record<MTone, string> = { green: "bg-(--m-green)", gray: "bg-(--m-gray-dot)", yellow: "bg-(--m-yellow)", red: "bg-(--m-red)", blue: "bg-(--m-blue)" };
export const MStatusDot = ({ tone, className }: { tone: MTone; className?: string }) => <span aria-hidden="true" className={cn("inline-block size-2 shrink-0 rounded-full", DOT[tone], className)} />;

const BADGE: Record<MTone, string> = {
  green: "bg-(--m-green-soft) text-(--m-green)",
  gray: "bg-(--m-hover) text-(--m-ink-2)",
  yellow: "bg-(--m-yellow-soft) text-(--m-yellow)",
  red: "bg-(--m-red-soft) text-(--m-red)",
  blue: "bg-(--m-blue-soft) text-(--m-blue)",
};
export const MBadge = ({ tone = "gray", children, className }: { tone?: MTone; children: ReactNode; className?: string }) => (
  <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap", BADGE[tone], className)}>{children}</span>
);

export function MSpinner({ size = 16, label = "Loading" }: { size?: number; label?: string }) {
  return (
    <span role="status" aria-label={label} className="inline-block animate-spin rounded-full border-2 border-(--m-rule) border-t-(--m-blue)" style={{ width: size, height: size }} />
  );
}

const NOTICE: Record<"info" | "warning" | "error" | "success", { cls: string; Icon: typeof Info }> = {
  info: { cls: "border-(--m-blue) bg-(--m-blue-soft)", Icon: Info },
  warning: { cls: "border-(--m-yellow) bg-(--m-yellow-soft)", Icon: AlertTriangle },
  error: { cls: "border-(--m-red) bg-(--m-red-soft)", Icon: XCircle },
  success: { cls: "border-(--m-green) bg-(--m-green-soft)", Icon: CheckCircle2 },
};
export function MNotice({ tone = "info", title, children, action, onDismiss, className }: { tone?: keyof typeof NOTICE; title?: ReactNode; children?: ReactNode; action?: ReactNode; onDismiss?: () => void; className?: string }) {
  const { cls, Icon } = NOTICE[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-2.5 rounded-lg border-l-4 px-3 py-2.5 text-[13px] text-(--m-ink)", cls, className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "info" ? "text-(--m-blue)" : tone === "warning" ? "text-(--m-yellow)" : tone === "error" ? "text-(--m-red)" : "text-(--m-green)")} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cn(title && "mt-0.5", "text-(--m-ink-2)")}>{children}</div>}
      </div>
      {action}
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="m-focus -mr-1 rounded p-0.5 text-(--m-ink-3) hover:bg-black/5">
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function MTabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; badge?: ReactNode }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cn("flex gap-1 border-b border-(--m-rule)", className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "m-focus -mb-px inline-flex items-center gap-1.5 border-b-[3px] px-3 py-2 text-[13px] font-semibold",
            value === t.id ? "border-(--m-blue) text-(--m-blue)" : "border-transparent text-(--m-ink-2) hover:text-(--m-ink)",
          )}
        >
          {t.label}
          {t.badge}
        </button>
      ))}
    </div>
  );
}

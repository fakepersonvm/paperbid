"use client";
// Side sheet on the native <dialog> element.
//   <Drawer open={open} onClose={close} title="Notifications" side="right">…</Drawer>

import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { useNativeDialog } from "./dialog";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  side?: "right" | "left";
  width?: string;
  className?: string;
  /** No header/footer chrome: the content brings its own (title stays the accessible name). */
  bare?: boolean;
}

export function Drawer({ open, onClose, title, description, children, footer, side = "right", width = "min(440px, 100vw)", className, bare = false }: DrawerProps) {
  const ref = useNativeDialog(open, onClose);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={bare ? undefined : titleId}
      aria-label={bare && typeof title === "string" ? title : undefined}
      style={{ width, maxWidth: "100vw" }}
      className={cn(
        "ps-dialog ps-drawer ps-surface fixed inset-y-0 m-0 h-dvh max-h-dvh border-ps-rule bg-ps-card p-0 text-ps-ink shadow-ps",
        side === "right" ? "left-auto right-0 border-l" : "left-0 right-auto border-r",
        className,
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && bare && <div className="h-full min-h-0">{children}</div>}
      {open && !bare && (
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-ps-rule px-5 py-4">
            <div>
              <h2 id={titleId} className="text-lg font-semibold leading-tight">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm text-ps-ink-2">{description}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="ps-focus -mr-1 rounded-md p-1 text-ps-ink-3 hover:bg-ps-paper-2 hover:text-ps-ink">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-ps-rule px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

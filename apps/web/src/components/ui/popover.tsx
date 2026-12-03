"use client";
// Click-to-open popover / menu panel. Closes on outside click, Esc, and route changes.
//   <Popover trigger={(p) => <button {...p}>Open</button>} label="Notifications">{(close) => …}</Popover>

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cn } from "./cn";

export interface PopoverTriggerProps {
  "aria-expanded": boolean;
  "aria-controls": string;
  "aria-haspopup": "dialog";
  onClick: () => void;
}

export function Popover({
  trigger,
  children,
  align = "end",
  label,
  className,
  panelClassName,
}: {
  trigger: (props: PopoverTriggerProps & { open: boolean }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end" | "center";
  label: string;
  className?: string;
  panelClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        (root.current?.querySelector("[aria-haspopup]") as HTMLElement | null)?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Reset when hidden by Next's Activity-based route preservation.
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <div ref={root} className={cn("relative", className)}>
      {trigger({ open, "aria-expanded": open, "aria-controls": id, "aria-haspopup": "dialog", onClick: () => setOpen((o) => !o) })}
      {open && (
        <div
          id={id}
          role="dialog"
          aria-label={label}
          className={cn(
            "ps-surface absolute top-full z-[800] mt-2 w-80 max-w-[calc(100vw-1rem)] rounded-lg border border-ps-rule bg-ps-card text-ps-ink shadow-ps",
            align === "end" && "right-0",
            align === "start" && "left-0",
            align === "center" && "left-1/2 -translate-x-1/2",
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

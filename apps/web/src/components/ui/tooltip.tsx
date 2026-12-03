"use client";
// Lightweight tooltip: shows on hover and keyboard focus, hides on Esc.
//   <Tooltip content="Advance the sim clock by one hour"><button>+1h</button></Tooltip>
// The child should be focusable. The tooltip text is linked with aria-describedby.

import { cloneElement, isValidElement, useId, useState, type ReactElement, type ReactNode } from "react";
import { cn } from "./cn";

export function Tooltip({
  content,
  children,
  side = "bottom",
  className,
}: {
  content: ReactNode;
  children: ReactElement<{ "aria-describedby"?: string }>;
  side?: "top" | "bottom";
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const child = isValidElement(children) ? cloneElement(children, { "aria-describedby": open ? id : undefined }) : children;
  return (
    <span
      className="relative inline-flex"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      {child}
      {open && (
        <span
          role="tooltip"
          id={id}
          className={cn(
            "ps-surface pointer-events-none absolute left-1/2 z-[900] w-max max-w-64 -translate-x-1/2 rounded-md bg-ps-ink px-2 py-1 text-xs font-normal leading-snug text-ps-paper shadow-ps",
            side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
            className,
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}

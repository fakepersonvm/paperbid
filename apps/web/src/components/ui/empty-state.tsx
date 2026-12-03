import type { ReactNode } from "react";
import { cn } from "./cn";

/** An empty screen is an invitation to act: say what goes here and offer the next step. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-ps-rule-strong text-center",
        compact ? "gap-1.5 px-4 py-6" : "gap-2 px-6 py-12",
        className,
      )}
    >
      {icon && <div className="mb-1 text-ps-ink-3 [&_svg]:size-7">{icon}</div>}
      <p className="font-semibold text-ps-ink">{title}</p>
      {description && <div className="max-w-sm text-sm text-ps-ink-2">{description}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

"use client";
import { forwardRef, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "size"> {
  options: SelectOption[];
  placeholder?: string;
  size?: "sm" | "md";
}

/** Native select (fully accessible, works on mobile) with Paperbid styling. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { options, placeholder, className, size = "md", ...rest },
  ref,
) {
  return (
    <div className={cn("relative inline-flex w-full items-center", className)}>
      <select
        ref={ref}
        className={cn(
          "ps-focus w-full appearance-none rounded-md border border-ps-rule-strong bg-ps-card pl-3 pr-9 text-sm text-ps-ink disabled:opacity-60",
          size === "sm" ? "h-8" : "h-10",
        )}
        {...rest}
      >
        {placeholder && (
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
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 size-4 text-ps-ink-3" />
    </div>
  );
});

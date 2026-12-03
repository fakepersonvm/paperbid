"use client";
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";

const control =
  "ps-focus w-full rounded-md border border-ps-rule-strong bg-ps-card px-3 text-sm text-ps-ink placeholder:text-ps-ink-3 disabled:opacity-60 aria-[invalid=true]:border-ps-alert";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Text or element shown inside the field, before the value (e.g. "$"). */
  prefix?: string;
  suffix?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, prefix, suffix, ...rest }, ref) {
  if (!prefix && !suffix) return <input ref={ref} className={cn(control, "h-10", className)} {...rest} />;
  return (
    <div className={cn("relative flex items-center", className)}>
      {prefix && <span className="pointer-events-none absolute left-3 text-sm text-ps-ink-3">{prefix}</span>}
      <input ref={ref} className={cn(control, "h-10", prefix && "pl-7", suffix && "pr-10")} {...rest} />
      {suffix && <span className="absolute right-2 text-sm text-ps-ink-3">{suffix}</span>}
    </div>
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref,
) {
  return <textarea ref={ref} className={cn(control, "min-h-20 py-2 leading-relaxed", className)} {...rest} />;
});

/**
 * Label + control + hint/error. Pass a render function to receive the generated id and aria props:
 *   <Field label="Daily budget" error={err}>{(p) => <Input {...p} />}</Field>
 */
export function Field({
  label,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = [hint ? hintId : null, error ? errId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-ps-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-ps-ink-3">(optional)</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-ps-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="text-xs font-medium text-ps-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

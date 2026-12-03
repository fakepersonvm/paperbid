"use client";
import Link from "next/link";
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Spinner } from "./spinner";

import { buttonClass, type ButtonVariant, type ButtonSize } from "./button-class";

export { buttonClass, type ButtonVariant, type ButtonSize };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and disables the button. */
  loading?: boolean;
  icon?: ReactNode;
}

/** Paperbid button. For platform UIs, prefer your platform's own button styling. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size={size === "lg" ? 18 : 14} /> : icon}
      {children}
    </button>
  );
});

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  external?: boolean;
}

/** A link styled as a button. Uses next/link for internal hrefs. */
export function ButtonLink({ href, variant = "secondary", size = "md", icon, external, className, children, ...rest }: ButtonLinkProps) {
  const cls = buttonClass(variant, size, className);
  if (external || /^https?:/.test(href))
    return (
      <a href={href} className={cls} target="_blank" rel="noreferrer" {...rest}>
        {icon}
        {children}
      </a>
    );
  return (
    <Link href={href} className={cls} {...rest}>
      {icon}
      {children}
    </Link>
  );
}

"use client";
// Google Ads (simulated) look: neutral greys + Paperbid's indigo primary, Material-like density, own identity
// (no Google marks, palette or brand fonts).
// Colours are CSS variables on the wrapper so every Google component can use `bg-(--g-surface)` etc.
// Appearance (Light / Dark / Device default) is a per-viewer pref set from the top bar. OWNER: google ui-manage.

import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { usePref } from "./prefs";

export type Appearance = "LIGHT" | "DARK" | "DEVICE";

const LIGHT: Record<string, string> = {
  "--g-bg": "#f7f8f9",
  "--g-surface": "#ffffff",
  "--g-surface-2": "#f0f2f4",
  "--g-surface-3": "#e6e9ec",
  "--g-border": "#d8dbe0",
  "--g-border-strong": "#bcc0c6",
  "--g-text": "#1f2226",
  "--g-text-2": "#5b6168",
  "--g-text-3": "#7c8288",
  // Paperbid indigo: AA on white for text (7.4:1) and as a button fill with white text.
  "--g-primary": "#3b49b8",
  "--g-primary-hover": "#323e9e",
  "--g-primary-soft": "#eceefb",
  "--g-on-primary": "#ffffff",
  // Light-theme primary in both appearances, for ad previews that always render on a white "page".
  "--g-primary-fixed": "#3b49b8",
  "--g-green": "#1b7a3e",
  "--g-green-soft": "#e5f3e9",
  "--g-yellow": "#e08e00",
  "--g-yellow-soft": "#fdf5de",
  "--g-red": "#c5362b",
  "--g-red-soft": "#fbe7e5",
  "--g-grey": "#979ca3",
  "--g-hover": "rgb(56 62 70 / 0.08)",
  "--g-nav-active": "#eceefb",
  "--g-nav-active-text": "#323e9e",
  "--g-shadow": "0 1px 2px rgb(56 62 70 / 0.3), 0 1px 3px 1px rgb(56 62 70 / 0.15)",
  // Series palette (indigo, orange, teal, magenta): distinct hues and lightness, safe for the
  // common colour-vision deficiencies. Deliberately not the blue/red/yellow/green brand sequence.
  "--g-chart-1": "#3b49b8",
  "--g-chart-2": "#cf6a0c",
  "--g-chart-3": "#0e8478",
  "--g-chart-4": "#a83d8a",
};

const DARK: Record<string, string> = {
  "--g-bg": "#1b1c1f",
  "--g-surface": "#232427",
  "--g-surface-2": "#2b2c30",
  "--g-surface-3": "#36373b",
  "--g-border": "#3d4146",
  "--g-border-strong": "#5c6168",
  "--g-text": "#e6e8eb",
  "--g-text-2": "#bcc0c5",
  "--g-text-3": "#979ca2",
  "--g-primary": "#a4b0f5",
  "--g-primary-hover": "#bec7f8",
  "--g-primary-soft": "#2a2f4a",
  "--g-on-primary": "#15182b",
  "--g-primary-fixed": "#3b49b8",
  "--g-green": "#85c79a",
  "--g-green-soft": "#1f3326",
  "--g-yellow": "#f5d06c",
  "--g-yellow-soft": "#3a321a",
  "--g-red": "#f0928a",
  "--g-red-soft": "#3d2422",
  "--g-grey": "#7d8389",
  "--g-hover": "rgb(230 232 235 / 0.08)",
  "--g-nav-active": "#30365a",
  "--g-nav-active-text": "#c3cbf9",
  "--g-shadow": "0 1px 2px rgb(0 0 0 / 0.5), 0 2px 6px 2px rgb(0 0 0 / 0.3)",
  "--g-chart-1": "#a4b0f5",
  "--g-chart-2": "#f2a35e",
  "--g-chart-3": "#5fcfc4",
  "--g-chart-4": "#e38cc9",
};

// "Device default" follows Paperbid's own Appearance setting (<html class="light|dark">, Settings > Appearance)
// when one is chosen, else the operating system's color scheme.
function subscribeScheme(cb: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(cb);
  mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => {
    mq.removeEventListener("change", cb);
    mo?.disconnect();
  };
}
const prefersDark = () => {
  if (typeof window === "undefined") return false;
  const cl = document.documentElement.classList;
  if (cl.contains("dark")) return true;
  if (cl.contains("light")) return false;
  return !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
};

export function useAppearance(): [Appearance, (a: Appearance) => void, boolean] {
  const [appearance, setAppearance] = usePref<Appearance>("appearance", "DEVICE");
  const deviceDark = useSyncExternalStore(subscribeScheme, prefersDark, () => false);
  const dark = appearance === "DARK" || (appearance === "DEVICE" && deviceDark);
  return [appearance, (a) => setAppearance(a), dark];
}

export function GoogleTheme({ children, className }: { children: ReactNode; className?: string }) {
  const [, , dark] = useAppearance();
  const vars = (dark ? DARK : LIGHT) as CSSProperties;
  return (
    <div
      data-google-theme={dark ? "dark" : "light"}
      style={{ ...vars, colorScheme: dark ? "dark" : "light", fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' }}
      className={className ?? "flex min-h-0 flex-1 flex-col bg-(--g-bg) text-(--g-text)"}
    >
      {children}
    </div>
  );
}

/** Chart series colours in order (Paperbid's own series palette; see --g-chart-*). */
export const CHART_COLORS = ["var(--g-chart-1)", "var(--g-chart-2)", "var(--g-chart-3)", "var(--g-chart-4)"] as const;

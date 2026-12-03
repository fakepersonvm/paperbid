"use client";
// Per-viewer UI preferences for Google Ads (simulated): appearance, column sets, segments, status filters,
// collapsed nav. Browser-only conveniences (localStorage), never SimState. OWNER: google ui-manage.
//   const [cols, setCols] = usePref<string[]>("cols:campaigns", DEFAULT);

import { useCallback, useSyncExternalStore } from "react";

const PREFIX = "paperbid:google:";
const cache = new Map<string, unknown>();
const subs = new Set<() => void>();

function read(key: string): unknown {
  if (cache.has(key)) return cache.get(key);
  let v: unknown = undefined;
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(PREFIX + key);
    v = raw === null ? undefined : JSON.parse(raw);
  } catch {
    v = undefined;
  }
  cache.set(key, v);
  return v;
}

export function setPref(key: string, value: unknown) {
  cache.set(key, value);
  try {
    if (value === undefined) window.localStorage.removeItem(PREFIX + key);
    else window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage blocked: keep in memory */
  }
  subs.forEach((s) => s());
}

const subscribe = (l: () => void) => {
  subs.add(l);
  return () => subs.delete(l);
};

/** [value, set]. `fallback` is used when nothing is stored (it doesn't need to be referentially stable). */
export function usePref<T>(key: string, fallback: T): [T, (v: T | undefined) => void] {
  const v = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => undefined,
  );
  const set = useCallback((next: T | undefined) => setPref(key, next), [key]);
  return [(v === undefined ? fallback : (v as T)), set];
}

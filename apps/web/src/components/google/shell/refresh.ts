"use client";
// The top bar's Refresh button (Google Ads has one next to search). Surfaces that act out ui_stale_data /
// ui_blank_table glitches subscribe and clear their glitch when the learner refreshes. OWNER: google ui-manage.

import { useEffect, useRef, useSyncExternalStore } from "react";

let version = 0;
const subs = new Set<() => void>();
const subscribe = (l: () => void) => {
  subs.add(l);
  return () => subs.delete(l);
};

export function triggerRefresh() {
  version++;
  subs.forEach((s) => s());
}

export const useRefreshVersion = () =>
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );

/** Calls `onRefresh` every time the user clicks Refresh (not on mount). */
export function useOnRefresh(onRefresh: () => void) {
  const v = useRefreshVersion();
  const cb = useRef(onRefresh);
  const first = useRef(v);
  useEffect(() => {
    cb.current = onRefresh;
  });
  useEffect(() => {
    if (v !== first.current) cb.current();
  }, [v]);
}

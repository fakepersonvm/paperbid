"use client";
// Browser-only API keys for shell screens (Settings > API keys, onboarding). A thin wrapper over
// the market team's single key store (src/lib/market/keys.ts + use-keys.ts), so every reader sees
// the same validated, trimmed value and updates together (same tab via `paperbid:keys-changed`,
// other tabs via `storage`). Contract (docs/ARCHITECTURE.md): localStorage["paperbid:keys"],
// shape {dataforseo?: {login, password}}. Never put these in SimState, never log them.
// OWNER: shell team.

import { useCallback } from "react";
import { clearDataForSeoKeys, getKeys, setDataForSeoKeys, type StoredKeys } from "@/lib/market/keys";
import { useStoredKeys } from "@/lib/market/use-keys";

export type PaperbidKeys = StoredKeys;

export function readKeys(): PaperbidKeys {
  return getKeys();
}

/** Save (trimmed) or clear. Returns false when storage is unavailable or a field is empty. */
export function writeKeys(next: PaperbidKeys): boolean {
  if (!next.dataforseo) return clearDataForSeoKeys();
  return setDataForSeoKeys(next.dataforseo.login, next.dataforseo.password);
}

export function usePaperbidKeys(): [PaperbidKeys, (k: PaperbidKeys) => boolean] {
  const keys = useStoredKeys();
  const set = useCallback((k: PaperbidKeys) => writeKeys(k), []);
  return [keys, set];
}

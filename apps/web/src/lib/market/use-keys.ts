"use client";
// OWNER: market team. React binding for the browser-only key store in ./keys.ts. Every component
// (Settings > API keys, onboarding, bring-your-own-brand) should read keys through this hook and
// write them with setDataForSeoKeys / clearDataForSeoKeys, so all of them see the same validated,
// trimmed value and update together (same tab via `paperbid:keys-changed`, other tabs via `storage`).
import { useSyncExternalStore } from "react";
import { clearDataForSeoKeys, getKeysSnapshot, getServerKeysSnapshot, onKeysChanged, setDataForSeoKeys, type StoredKeys } from "./keys";

export function useStoredKeys(): StoredKeys {
  return useSyncExternalStore(onKeysChanged, getKeysSnapshot, getServerKeysSnapshot);
}

/** DataForSEO credentials plus setters. `save` returns false when storage is unavailable or a field is empty. */
export function useDataForSeoKeys(): {
  keys: StoredKeys["dataforseo"];
  save(login: string, password: string): boolean;
  clear(): boolean;
} {
  const keys = useStoredKeys().dataforseo;
  return { keys, save: setDataForSeoKeys, clear: clearDataForSeoKeys };
}

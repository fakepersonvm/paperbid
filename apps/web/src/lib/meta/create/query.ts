// OWNER: meta ui-create. Pure helpers shared by the creation UI and its node tests (no React).
import type { SimState } from "@paperbid/engine";
import { engineQuery } from "./engine.ts";

/** Run an engine query; null when the query doesn't exist (yet) or rejects its params. */
export function safeQuery<T>(state: SimState | null | undefined, name: string, params: unknown): T | null {
  if (!state) return null;
  try {
    return engineQuery<T>(state, name, params);
  } catch {
    return null;
  }
}

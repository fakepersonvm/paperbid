// Browser persistence format and helpers (pure: no IndexedDB here, so node --test can cover it).
//
// IndexedDB values:
//   "paperbid:ws:<id>"   JSON.stringify(packState(state))  (a string: cheap to structured-clone, exact size)
//                       Older values (a plain SimState object, or a packed object) still load.
//   "paperbid:meta:<id>" WorkspaceMeta (id, name, sim time, stored size): listing and the storage
//                       meter never have to parse whole workspaces.
//   "paperbid:current"   id of the current workspace
// OWNER: shell team.

import { packState, unpackState, type PackedState, type SimState } from "@paperbid/engine";

export const CURRENT_KEY = "paperbid:current";
export const wsKey = (id: string) => `paperbid:ws:${id}`;
export const metaKey = (id: string) => `paperbid:meta:${id}`;
export const isWsKey = (k: unknown): k is string => typeof k === "string" && k.startsWith("paperbid:ws:");
export const idFromWsKey = (k: string) => k.slice("paperbid:ws:".length);

export interface WorkspaceMeta {
  id: string;
  name: string;
  now: string;
  /** Approximate bytes on disk (UTF-16: 2 bytes per stored character). */
  bytes: number;
  /** Real-world save time (ms since epoch). */
  savedAt: number;
}

export interface Encoded {
  value: string;
  meta: WorkspaceMeta;
}

/** Bytes a stored string takes. Browsers keep IndexedDB strings as UTF-16 (or Latin-1, which is
 * smaller), so 2 bytes per character is a safe upper bound. */
export const storedBytes = (value: string) => value.length * 2;

export function encodeState(state: SimState, savedAt: number): Encoded {
  const value = JSON.stringify(packState(state));
  return { value, meta: { id: state.id, name: state.name, now: state.now, bytes: storedBytes(value), savedAt } };
}

/** Decode any stored value: packed JSON string (current), packed object, or a legacy plain state. */
export function decodeStored(v: unknown): SimState | undefined {
  if (v === undefined || v === null) return undefined;
  const raw = typeof v === "string" ? (JSON.parse(v) as unknown) : v;
  if (!raw || typeof raw !== "object") return undefined;
  return unpackState(raw as PackedState | SimState);
}

/** Meta for a legacy value saved before metas existed. */
export function metaFromStored(v: unknown, savedAt = 0): WorkspaceMeta | undefined {
  const s = decodeStored(v);
  if (!s) return undefined;
  const bytes = typeof v === "string" ? storedBytes(v) : storedBytes(JSON.stringify(v));
  return { id: s.id, name: s.name, now: s.now, bytes, savedAt };
}

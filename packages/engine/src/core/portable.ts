// Portable workspaces: the export envelope, import validation and safe re-ids, shared by every
// client (the web app's Settings > Export and import, the local store behind the REST API, the CLI
// and the MCP server), so a file exported anywhere imports anywhere with the same rules.
//
//   makeExport(state, exportedAt)  -> {paperbid:"workspace", exportedAt, state}   (what every exporter writes)
//   unwrapExport(input)            -> the state inside an envelope (bare states pass through)
//   workspaceStateProblems(x)      -> [] when x looks like a SimState, else readable problems
//   readWorkspaceExport(input)     -> a validated, sanitized, unpacked SimState copy (throws SimFailure)
//   deriveWorkspaceId(base, sfx)   -> `${stem}_${sfx}`, always a valid id of at most 80 characters
//
// Imports are untrusted: a classmate's file (or a hostile one) must not be able to make the viewer's
// browser fetch third-party URLs. sanitizeImportedMedia() rewrites image / video URLs that are not
// data:image|video, blob: or same-origin paths to a bundled placeholder.

import { isPackedState, unpackState, type PackedState } from "./pack.ts";
import { migrateState, SCHEMA_VERSION } from "./migrate.ts";
import { sanitizeLog } from "./sanitize.ts";
import { SimFailure, type SimState } from "./types.ts";

export const MAX_WORKSPACE_ID_LENGTH = 80;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** meta / google fields that are plain objects but not id -> record maps (checked by portable.test.ts on every scenario world). */
const NOT_ID_MAPS = new Set(["runtime"]);
/** Object.prototype property names: never valid ids (see findReservedId in engine.ts). */
const RESERVED = new Set(Object.getOwnPropertyNames(Object.prototype).concat("prototype"));
const isRecord = (x: unknown): boolean => !!x && typeof x === "object" && !Array.isArray(x);

export const isValidWorkspaceId = (id: unknown): id is string => typeof id === "string" && ID_RE.test(id);

export interface WorkspaceExport {
  paperbid: "workspace";
  /** Real-world time of the export (ISO). */
  exportedAt: string;
  state: SimState;
}

/** The portable export envelope. `exportedAt` is passed in (the engine never reads the wall clock). */
export function makeExport(state: SimState, exportedAt: string): WorkspaceExport {
  return { paperbid: "workspace", exportedAt, state };
}

/** Unwrap an export envelope {paperbid:"workspace", state} (bare states pass through). */
export function unwrapExport(input: unknown): unknown {
  const env = input as { paperbid?: unknown; paidsim?: unknown; state?: unknown } | null;
  // `paidsim` is the envelope tag written before the project was renamed (December 2026).
  return env && typeof env === "object" && !Array.isArray(env) && (env.paperbid === "workspace" || env.paidsim === "workspace") ? env.state : input;
}

/** Structural problems that make `x` unusable as a workspace (empty when it looks fine). */
export function workspaceStateProblems(x: unknown): string[] {
  if (!x || typeof x !== "object" || Array.isArray(x)) return ["expected a JSON object"];
  const s = x as Partial<SimState>;
  const problems: string[] = [];
  if (typeof s.schemaVersion !== "number" || !Number.isInteger(s.schemaVersion) || s.schemaVersion < 1 || s.schemaVersion > SCHEMA_VERSION)
    problems.push(`schemaVersion must be 1 to ${SCHEMA_VERSION}`);
  if (!isValidWorkspaceId(s.id)) problems.push("id must be a workspace id");
  if (typeof s.name !== "string") problems.push("name must be a string");
  if (typeof s.now !== "string" || Number.isNaN(Date.parse(s.now))) problems.push("now must be an ISO timestamp");
  if (typeof s.seed !== "number") problems.push("seed must be a number");
  for (const k of ["accounts", "brands", "counters", "settings", "meta", "google"] as const)
    if (!s[k] || typeof s[k] !== "object" || Array.isArray(s[k])) problems.push(`${k} must be an object`);
  for (const k of ["stats", "log", "notifications"] as const) if (!Array.isArray(s[k])) problems.push(`${k} must be an array`);
  if (problems.length) return problems;
  // One level down: every page reads these records directly (the top bar reads notifications on every
  // page), so a null or a number in place of a record would crash the app after the import is saved.
  for (const k of ["accounts", "brands"] as const) {
    if (!Object.values(s[k]!).every(isRecord)) problems.push(`every entry in ${k} must be an object`);
    // Code looks records up by these keys and ids (`customers[acct.id]`): a built-in name would find
    // Object.prototype instead of nothing, and a write through it would reach every object.
    for (const [key, v] of Object.entries(s[k]!))
      if (RESERVED.has(key) || (isRecord(v) && RESERVED.has((v as { id?: unknown }).id as string))) problems.push(`${k} has a reserved id (${key})`);
  }
  for (const k of ["stats", "log", "notifications"] as const) if (!s[k]!.every(isRecord)) problems.push(`every item in ${k} must be an object`);
  for (const k of ["meta", "google"] as const)
    for (const [name, v] of Object.entries(s[k]!))
      if (!NOT_ID_MAPS.has(name) && isRecord(v)) {
        if (!Object.values(v as object).every(isRecord)) problems.push(`every entry in ${k}.${name} must be an object`);
        if (Object.keys(v as object).some((key) => RESERVED.has(key))) problems.push(`${k}.${name} has a reserved id`);
      }
  if (!Object.values(s.counters!).every((n) => typeof n === "number")) problems.push("counters must hold numbers");
  return problems;
}

/** Throw a platform-style `invalid_state` SimFailure unless `x` looks like a SimState. */
export function assertWorkspaceState(x: unknown): asserts x is SimState {
  const problems = workspaceStateProblems(x);
  if (problems.length) throw new SimFailure({ code: "invalid_state", title: "Not a Paperbid workspace", message: `Not a Paperbid workspace: ${problems.join("; ")}.` });
}

/**
 * Turn any import input (envelope, bare state, or a packed state from storage) into a fresh,
 * validated, sanitized SimState. The input is never mutated. Throws SimFailure(invalid_state).
 */
export function readWorkspaceExport(input: unknown): SimState {
  let raw = unwrapExport(input);
  if (isPackedState(raw)) {
    const packed = raw as PackedState;
    if (!Array.isArray(packed.rows) || !Array.isArray(packed.dict) || !packed.state || typeof packed.state !== "object")
      throw new SimFailure({ code: "invalid_state", title: "Not a Paperbid workspace", message: "Not a Paperbid workspace: the packed state is damaged." });
    try {
      raw = unpackState(structuredClone(packed));
    } catch {
      throw new SimFailure({ code: "invalid_state", title: "Not a Paperbid workspace", message: "Not a Paperbid workspace: the packed state is damaged." });
    }
  }
  assertWorkspaceState(raw);
  const state = migrateState(structuredClone(raw));
  sanitizeLog(state);
  sanitizeImportedMedia(state);
  return state;
}

/** A workspace id derived from `base`: `${stem}_${suffix}`, capped at 80 characters. A previous
 * random suffix (`_xxxxx`) on the base is replaced, so re-importing doesn't keep growing the id. */
export function deriveWorkspaceId(base: string, suffix: string): string {
  const cleanSuffix = suffix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "1";
  // Only an id that already carries a suffix after its own `prefix_name` part loses it
  // ("ws_class_k3j9ab" -> "ws_class", but "ws_class" stays).
  const stem = (isValidWorkspaceId(base) ? base : "ws").replace(/^(.+_[^_]+)_[0-9a-z]{4,10}$/, "$1");
  return `${stem.slice(0, MAX_WORKSPACE_ID_LENGTH - cleanSuffix.length - 1)}_${cleanSuffix}`;
}

/** "Name (imported)", capped at 100 characters (the workspace name limit), never doubled. */
export function importedName(name: string): string {
  if (/\(imported\)$/.test(name)) return name.slice(0, 100);
  const tag = " (imported)";
  return `${name.slice(0, 100 - tag.length)}${tag}`;
}

// ---------------------------------------------------------------- media URLs

/** Object keys that hold an image / video URL somewhere in SimState. */
const MEDIA_KEYS = new Set(["src", "thumbnailSrc", "imageSrc", "additionalImages", "dataUrl", "logo", "imageUrl", "thumbnailUrl", "videoUrl", "previewSrc", "posterSrc"]);
const PLACEHOLDER = "/brands/_generic/product.svg";
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** True for URLs that can't make the browser contact a third party: data:image|video, blob:, a
 * same-origin path ("/x", not "//host"), and plain non-URL strings (enum-like values such as
 * "KEYWORD" stored under a `src` key). */
export function isSafeMediaUrl(v: string): boolean {
  const s = v.trim();
  if (s === "") return true;
  if (s.startsWith("//") || s.startsWith("\\")) return false;
  if (s.startsWith("/")) return true;
  if (/^data:(image|video)\//i.test(s)) return true;
  if (/^blob:/i.test(s)) return true;
  if (SCHEME.test(s)) return false;
  // No scheme and not a path: a relative URL like "evil.com/x.png" resolves same-origin; harmless.
  return true;
}

/** Rewrite unsafe image / video URLs in place. Returns how many were replaced. */
export function sanitizeImportedMedia(state: SimState): number {
  let replaced = 0;
  const visit = (node: unknown, depth: number): void => {
    if (depth > 40 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const x of node) visit(x, depth + 1);
      return;
    }
    const o = node as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (MEDIA_KEYS.has(k)) {
        if (typeof v === "string" && !isSafeMediaUrl(v)) {
          o[k] = PLACEHOLDER;
          replaced++;
          continue;
        }
        if (Array.isArray(v)) {
          for (let i = 0; i < v.length; i++)
            if (typeof v[i] === "string" && !isSafeMediaUrl(v[i] as string)) {
              v[i] = PLACEHOLDER;
              replaced++;
            }
          continue;
        }
      }
      if (v && typeof v === "object") visit(v, depth + 1);
    }
  };
  // Stats and the log hold no media; skip them (they are the bulk of a state).
  for (const k of Object.keys(state) as Array<keyof SimState>) if (k !== "stats" && k !== "log") visit(state[k], 0);
  return replaced;
}

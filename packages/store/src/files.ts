// Workspace files. Re-exported from index.ts.
// File-backed workspace store for local mode (Next API routes, CLI, MCP server).
// Data dir: $PAPERBID_DATA_DIR or ~/.paperbid. One JSON file per workspace,
// plus current.txt naming the active workspace. Writes are atomic (tmp + rename) and every
// read-modify-write holds a cross-process lock file (<dataDir>/.lock, see lock.ts), so the
// web app, REST API, CLI and MCP server can safely share one workspace.
// Node only. Never import from client components.
// OWNER: api team.

import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createWorkspace, isPackedState, isValidWorkspaceId as engineIsValidWorkspaceId, packState, unpackState, type CreateWorkspaceOptions, type PackedState, type SimState } from "@paperbid/engine";
import { touchLock, withLockAt, withLockAtAsync, type LockOptions } from "./lock.ts";
import { sanitizeLogTail } from "./sanitize.ts";


export const dataDir = (): string => process.env.PAPERBID_DATA_DIR || join(homedir(), ".paperbid");
const wsDir = () => join(dataDir(), "workspaces");
export const lockPath = (): string => join(dataDir(), ".lock");

export const isValidWorkspaceId = (id: string): boolean => engineIsValidWorkspaceId(id);

/** Workspace files hold JSON.stringify(packState(state)) (about 3x smaller than the plain state);
 * files written before packing (plain SimState JSON) still load. */
export const encodeWorkspace = (state: SimState): string => JSON.stringify(packState(state));
export const decodeWorkspace = (json: string): SimState => unpackState(JSON.parse(json) as PackedState | SimState);
const fileFor = (id: string) => {
  if (!isValidWorkspaceId(id)) throw new Error(`Invalid workspace id: ${id}`);
  return join(wsDir(), `${id}.json`);
};

function ensure() {
  mkdirSync(wsDir(), { recursive: true });
}

/** Run fn holding the data-dir lock (re-entrant). Use for any read-modify-write. */
export function withLock<T>(fn: () => T, opts?: LockOptions): T {
  ensure();
  return withLockAt(lockPath(), fn, opts);
}

/** Like withLock, but waits for the lock with timers (never blocks the event loop). For servers:
 * `await withLockAsync(() => runCommand(cmd))` takes the lock first, so the sync operation inside
 * re-enters it instead of blocking. */
export function withLockAsync<T>(fn: () => T, opts?: LockOptions): Promise<T> {
  ensure();
  return withLockAtAsync(lockPath(), fn, opts);
}

function atomicWrite(file: string, content: string) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  writeFileSync(tmp, content);
  try {
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

export interface WorkspaceListItem {
  id: string;
  name: string;
  now: string;
  startedAt: string;
  seed: number;
  accounts: number;
  current: boolean;
}

export function listWorkspaces(): WorkspaceListItem[] {
  ensure();
  const current = currentWorkspaceId();
  const out: WorkspaceListItem[] = [];
  for (const f of readdirSync(wsDir())) {
    if (!f.endsWith(".json")) continue;
    try {
      // Listing only needs the header fields: skip unpacking the stats of packed files.
      const raw = JSON.parse(readFileSync(join(wsDir(), f), "utf8")) as PackedState | SimState;
      const s = (isPackedState(raw) ? raw.state : raw) as Omit<SimState, "stats">;
      out.push({
        id: s.id,
        name: s.name,
        now: s.now,
        startedAt: s.startedAt,
        seed: s.seed,
        accounts: Object.keys(s.accounts ?? {}).length,
        current: s.id === current,
      });
    } catch {
      // Skip unreadable/corrupt files rather than breaking every listing.
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function currentWorkspaceId(): string | null {
  const p = join(dataDir(), "current.txt");
  return existsSync(p) ? readFileSync(p, "utf8").trim() || null : null;
}

export function setCurrentWorkspace(id: string) {
  ensure();
  fileFor(id); // validates
  withLock(() => atomicWrite(join(dataDir(), "current.txt"), id));
}

export function workspaceExists(id: string): boolean {
  return isValidWorkspaceId(id) && existsSync(fileFor(id));
}

export function loadWorkspace(id?: string): SimState | null {
  ensure();
  const wid = id ?? currentWorkspaceId();
  if (!wid) return null;
  const f = fileFor(wid);
  if (!existsSync(f)) return null;
  try {
    return decodeWorkspace(readFileSync(f, "utf8"));
  } catch (e) {
    throw new Error(`Workspace file ${f} is not valid JSON (${(e as Error).message}).`);
  }
}

export function saveWorkspace(state: SimState) {
  ensure();
  const f = fileFor(state.id);
  withLock(() => atomicWrite(f, encodeWorkspace(state)));
}

export function deleteWorkspace(id: string) {
  withLock(() => {
    rmSync(fileFor(id), { force: true });
    if (currentWorkspaceId() === id) rmSync(join(dataDir(), "current.txt"), { force: true });
  });
}

/** Random workspace seed (seeds are not secret; they only make each install's world different). */
export const randomSeed = (): number => randomInt(1, 2 ** 31 - 1);

/** Load the current workspace, creating a default one if none exists. The default workspace
 * gets a random seed (and so a unique id), so two installs never share `ws_...` ids and
 * importing a classmate's export doesn't clash with your own. */
export function loadOrCreate(opts?: CreateWorkspaceOptions): SimState {
  const existing = loadWorkspace();
  if (existing) return existing;
  return withLock(() => {
    const again = loadWorkspace(); // another process may have created it while we waited
    if (again) return again;
    const s = createWorkspace({ ...opts, seed: opts?.seed ?? randomSeed() });
    saveWorkspace(s);
    setCurrentWorkspace(s.id);
    return s;
  });
}

/** Refresh the data-dir lock during long work inside withLock (see lock.ts). */
export const keepLockAlive = (): void => touchLock(lockPath());

/** Load, transform, save, all under the lock. The function must return the next state. New
 * activity-log entries are sanitized (blobs and huge strings shortened) before saving. */
export function update(fn: (s: SimState) => SimState, id?: string): SimState {
  return withLock(() => {
    const s = id ? loadWorkspace(id) : loadOrCreate();
    if (!s) throw new Error(`Workspace ${id} not found`);
    const lastSeq = s.log?.at(-1)?.seq ?? 0;
    const next = fn(s);
    sanitizeLogTail(next, lastSeq);
    saveWorkspace(next);
    return next;
  });
}

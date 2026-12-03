// Cross-process lock for the local data dir. The web app (Next route handlers), the CLI and
// the MCP server can all touch ~/.paperbid at the same time; every read-modify-write goes
// through withLock() so two processes never interleave a load + save.
//
// Mechanism: an exclusive lock file created with O_EXCL ("wx"). The file holds
// {pid, host, at}. Waiters retry with a short synchronous sleep. A lock is broken only when
// it provably has no live owner:
//   - same host: the owner pid is dead (a live owner is never broken, however long it takes:
//     waiters time out with store_locked / HTTP 423 instead of risking a lost update);
//   - other host (shared/network data dir): the file has not been touched for `crossHostStaleMs`
//     (holders refresh the mtime with touchLock() during long work, e.g. advance in 1-day slices);
//   - unreadable/half-written file (holder crashed between open and write): older than `staleMs`.
// The lock is re-entrant inside one process (nested withLock calls just run).
// Note: acquireLock/withLockAt wait with Atomics.wait, which blocks the calling thread for at most
// `timeoutMs` (fine for the CLI and MCP stdio server). Servers should use acquireLockAsync /
// withLockAtAsync (or files.ts withLockAsync), which wait with timers.

import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeSync } from "node:fs";
import { hostname } from "node:os";
import { dirname } from "node:path";

export interface LockOptions {
  /** Give up after this many ms. Default 10s. */
  timeoutMs?: number;
  /** Retry interval. Default 15ms (with jitter). */
  retryMs?: number;
  /** An unreadable / half-written lock file older than this is broken. Default 30s. */
  staleMs?: number;
  /** A lock held from another host is broken when its mtime is older than this. Default 5 min. */
  crossHostStaleMs?: number;
}

export class LockTimeoutError extends Error {
  readonly code = "store_locked";
  readonly lockPath: string;
  constructor(lockPath: string, holder: string) {
    super(`Paperbid data is locked by another process (${holder}). Try again in a moment. Lock file: ${lockPath}`);
    this.lockPath = lockPath;
  }
}

const held = new Map<string, number>(); // lockPath -> depth (re-entrancy)
const sleepBuf = new Int32Array(new SharedArrayBuffer(4));
const sleepSync = (ms: number) => {
  Atomics.wait(sleepBuf, 0, 0, ms);
};

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readHolder(lockPath: string): { pid?: number; host?: string; at?: number } | null {
  try {
    return JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number; host?: string; at?: number };
  } catch {
    return null;
  }
}

function isStale(lockPath: string, staleMs: number, crossHostStaleMs: number): boolean {
  let mtime: number;
  try {
    mtime = statSync(lockPath).mtimeMs;
  } catch {
    return false; // vanished: not stale, just retry
  }
  const h = readHolder(lockPath);
  if (h && typeof h.pid === "number" && typeof h.host === "string") {
    // Same host: only a dead owner releases the lock. (Our own pid counts as alive: another
    // thread of this process, e.g. a worker, may hold it.)
    if (h.host === hostname()) return h.pid !== process.pid && !pidAlive(h.pid);
    return Date.now() - mtime > crossHostStaleMs;
  }
  // Half-written / unreadable lock file.
  return Date.now() - mtime > staleMs;
}

/** Refresh the lock file's mtime during long work (keeps cross-host waiters from breaking it). */
export function touchLock(lockPath: string): void {
  if (!held.get(lockPath)) return;
  const h = readHolder(lockPath);
  if (h?.pid !== process.pid) return;
  try {
    const now = new Date();
    utimesSync(lockPath, now, now);
  } catch {
    // best effort
  }
}

interface Resolved {
  timeoutMs: number;
  retryMs: number;
  staleMs: number;
  crossHostStaleMs: number;
}
const resolveOpts = (opts: LockOptions): Resolved => ({
  timeoutMs: opts.timeoutMs ?? 10_000,
  retryMs: opts.retryMs ?? 15,
  staleMs: opts.staleMs ?? 30_000,
  crossHostStaleMs: opts.crossHostStaleMs ?? 5 * 60_000,
});

/** One non-blocking attempt. True when this process now holds the lock (depth 1). */
function tryAcquire(lockPath: string, o: Resolved): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), at: Date.now() }));
      } finally {
        closeSync(fd);
      }
      held.set(lockPath, 1);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    if (!isStale(lockPath, o.staleMs, o.crossHostStaleMs)) return false;
    breakStale(lockPath, o);
  }
  return false;
}

/** How old a leftover breaker file must be before it is removed (the break itself takes microseconds). */
const BREAKER_STALE_MS = 10_000;

/**
 * Remove a stale lock, one process at a time. Without this, two waiters that both saw the dead
 * holder's lock could each rm it: the second rm would delete the lock the first had just taken, and
 * both would then run load -> save at once (one update lost). Holding `<lock>.break` and checking
 * staleness again while holding it means a lock created after the first check is never removed.
 */
function breakStale(lockPath: string, o: Resolved): void {
  const breaker = `${lockPath}.break`;
  try {
    closeSync(openSync(breaker, "wx"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    // Another process is breaking it right now, or one died mid-break and left the file behind.
    try {
      if (Date.now() - statSync(breaker).mtimeMs > BREAKER_STALE_MS) rmSync(breaker, { force: true });
    } catch {
      /* vanished: retry */
    }
    return;
  }
  try {
    if (isStale(lockPath, o.staleMs, o.crossHostStaleMs)) rmSync(lockPath, { force: true });
  } finally {
    rmSync(breaker, { force: true });
  }
}

const timeoutError = (lockPath: string) => {
  const h = readHolder(lockPath);
  return new LockTimeoutError(lockPath, h?.pid ? `pid ${h.pid}` : "unknown");
};

/** Acquire the lock (blocking). Returns a release function. */
export function acquireLock(lockPath: string, opts: LockOptions = {}): () => void {
  const depth = held.get(lockPath) ?? 0;
  if (depth > 0) {
    held.set(lockPath, depth + 1);
    return () => release(lockPath);
  }
  const o = resolveOpts(opts);
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + o.timeoutMs;
  for (;;) {
    if (tryAcquire(lockPath, o)) return () => release(lockPath);
    if (Date.now() >= deadline) throw timeoutError(lockPath);
    sleepSync(o.retryMs + Math.floor(Math.random() * o.retryMs));
  }
}

/**
 * Acquire the lock without blocking the event loop: waits with timers instead of Atomics.wait.
 * Use from servers (Next route handlers) so a long CLI command holding the lock doesn't freeze
 * every other request. Returns a release function; keep the critical section synchronous.
 */
export async function acquireLockAsync(lockPath: string, opts: LockOptions = {}): Promise<() => void> {
  const depth = held.get(lockPath) ?? 0;
  if (depth > 0) {
    held.set(lockPath, depth + 1);
    return () => release(lockPath);
  }
  const o = resolveOpts(opts);
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + o.timeoutMs;
  for (;;) {
    // Another async caller in this process may have taken it while we slept.
    if ((held.get(lockPath) ?? 0) === 0 && tryAcquire(lockPath, o)) return () => release(lockPath);
    if (Date.now() >= deadline) throw timeoutError(lockPath);
    await new Promise((r) => setTimeout(r, o.retryMs + Math.floor(Math.random() * o.retryMs)));
  }
}

/** Run a synchronous fn holding the lock, waiting for it without blocking the event loop. */
export async function withLockAtAsync<T>(lockPath: string, fn: () => T, opts?: LockOptions): Promise<T> {
  const rel = await acquireLockAsync(lockPath, opts);
  try {
    return fn();
  } finally {
    rel();
  }
}

function release(lockPath: string) {
  const depth = held.get(lockPath) ?? 0;
  if (depth <= 1) {
    held.delete(lockPath);
    const h = readHolder(lockPath);
    // Only remove a lock we own (it may have been broken as stale and re-taken).
    if (!h || h.pid === process.pid) rmSync(lockPath, { force: true });
  } else held.set(lockPath, depth - 1);
}

/** Run fn while holding the lock. fn must be synchronous. */
export function withLockAt<T>(lockPath: string, fn: () => T, opts?: LockOptions): T {
  const rel = acquireLock(lockPath, opts);
  try {
    return fn();
  } finally {
    rel();
  }
}

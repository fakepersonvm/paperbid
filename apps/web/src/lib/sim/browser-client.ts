"use client";
// Browser mode: the engine runs in this tab and workspaces live in IndexedDB (idb-keyval).
//
// - Fast-forward runs day by day through runAdvance (engine advanceIter + event-loop yields), with
//   progress published on getStatus(), so a +30 days jump never freezes the page and can be stopped.
// - Every operation is serialized (a command clicked during a fast-forward applies after it).
// - Saves are debounced: a burst of commands writes once (SAVE_DEBOUNCE_MS after the last change,
//   at most SAVE_MAX_WAIT_MS after the first). A pending save is flushed immediately when the page
//   is hidden or unloaded, and before workspace switches, imports, creates and deletes.
// - Values are stored packed (persist.ts); states saved by older versions still load.
// OWNER: shell team.

import { get, set, del, keys, setMany } from "idb-keyval";
import { apply, createWorkspace, type Command, type CommandResult, type CreateWorkspaceOptions, type SimState } from "@paperbid/engine";
import type { AdvanceOptions, ClientStatus, SimClient, WorkspaceInfo } from "./client";
import { CURRENT_KEY, decodeStored, encodeState, idFromWsKey, isWsKey, metaFromStored, metaKey, wsKey, type WorkspaceMeta } from "./persist.ts";
import { runAdvance } from "./run-advance.ts";
import { isQuotaError } from "./storage-budget.ts";

export const SAVE_DEBOUNCE_MS = 300;
/**
 * Unload journal. IndexedDB writes started while a page is being unloaded (refresh, typed URL, hard
 * navigation) are not reliably committed, so the last unsaved state is also written synchronously to
 * localStorage and recovered on the next load. Cleared after the next successful IndexedDB save.
 */
const JOURNAL_ID_KEY = "paperbid:unsaved:id";
const JOURNAL_KEY = "paperbid:unsaved";
export const SAVE_MAX_WAIT_MS = 2000;
/** Never let a stuck IndexedDB (blocked upgrade, broken profile) hang the UI: wait at most this long for a save. */
const SAVE_WAIT_MS = 3000;
const settled = (p: Promise<void>) => Promise.race([p, new Promise<void>((r) => setTimeout(r, SAVE_WAIT_MS))]);

export class BrowserClient implements SimClient {
  readonly mode = "browser" as const;
  private state: SimState | null = null;
  private listeners = new Set<() => void>();
  private statusListeners = new Set<() => void>();
  private status: ClientStatus = { advancing: null, saveError: null };
  /** Serializes operations so nothing applies to a state a running fast-forward will replace. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Serialized IndexedDB writes. */
  private saving: Promise<void> = Promise.resolve();
  /** Latest state not yet written (writes coalesce to the newest state). */
  private pending: SimState | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstPendingAt = 0;
  private flushHooked = false;

  getState() {
    return this.state;
  }

  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  getStatus() {
    return this.status;
  }

  subscribeStatus(l: () => void) {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }

  private setStatus(patch: Partial<ClientStatus>) {
    this.status = { ...this.status, ...patch };
    for (const l of this.statusListeners) l();
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Publish a new state and schedule a debounced save. */
  private commit(s: SimState) {
    this.state = s;
    for (const l of this.listeners) l();
    this.hookFlush();
    if (!this.pending) this.firstPendingAt = Date.now();
    this.pending = s;
    if (this.timer) clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(SAVE_DEBOUNCE_MS, this.firstPendingAt + SAVE_MAX_WAIT_MS - Date.now()));
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  private async write(s: SimState) {
    const { value, meta } = encodeState(s, Date.now());
    try {
      await setMany([
        [wsKey(s.id), value],
        [metaKey(s.id), meta],
        [CURRENT_KEY, s.id],
      ]);
      if (this.status.saveError) this.setStatus({ saveError: null });
      clearJournal(s.id);
    } catch (e) {
      console.error(e);
      const quota = isQuotaError(e);
      this.setStatus({
        saveError: {
          quota,
          message: quota
            ? "This browser's storage is full, so your latest changes aren't saved. Export your work, then delete workspaces you no longer need."
            : `Couldn't save your workspace in this browser (${(e as Error)?.message ?? String(e)}).`,
        },
      });
    }
  }

  /** Write any pending state now. Resolves when every committed state is in IndexedDB. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.saving = this.saving.then(() => {
      const next = this.pending;
      if (!next) return;
      this.pending = null;
      return this.write(next);
    });
    return this.saving;
  }

  /**
   * Unload-time flush: issue the pending write right now instead of chaining it behind a write that
   * is still in flight (a chained write would only start after the page is gone). IndexedDB runs
   * overlapping readwrite transactions in creation order, so the newer state still lands last.
   */
  private flushUnloading() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const next = this.pending;
    if (!next) return;
    this.pending = null;
    writeJournal(next);
    const w = this.write(next);
    this.saving = this.saving.then(() => w);
  }

  /**
   * Last-chance flush when the page is hidden or unloaded. IndexedDB requests issued before the
   * document goes away still commit in every current browser, so a hard navigation or refresh
   * right after a change keeps it.
   */
  private hookFlush() {
    if (this.flushHooked || typeof window === "undefined") return;
    this.flushHooked = true;
    const now = () => void this.flushUnloading();
    window.addEventListener("pagehide", now);
    window.addEventListener("beforeunload", now);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") now();
    });
    // Test / debugging hook: e2e helpers await this before reading IndexedDB directly.
    (window as unknown as { __paperbid?: unknown }).__paperbid = { flush: () => this.flush(), getState: () => this.state };
  }

  private async read(id: string): Promise<SimState | undefined> {
    return decodeStored(await get<unknown>(wsKey(id)));
  }

  async init() {
    if (this.state) return this.state;
    return this.run(async () => {
      if (this.state) return this.state;
      const id = await get<string>(CURRENT_KEY);
      const recovered = readJournal(id ?? null);
      const existing = recovered ?? (id ? await this.read(id) : undefined);
      if (existing) {
        this.state = existing;
        this.hookFlush();
        for (const l of this.listeners) l();
        // Put the recovered state back into IndexedDB (clears the journal once it lands).
        if (recovered) this.commit(recovered);
        return existing;
      }
      return this.createUnqueued();
    });
  }

  async dispatch<T>(cmd: Command): Promise<CommandResult<T>> {
    if (!this.state) await this.init();
    return this.run(async () => {
      const s = this.state!;
      const r = apply<T>(s, cmd);
      if (r.state !== s) this.commit(r.state);
      return r;
    });
  }

  async advance(hours: number, opts: AdvanceOptions = {}) {
    if (!this.state) await this.init();
    return this.run(async () => {
      const s = this.state!;
      const total = Math.max(0, Math.floor(hours));
      this.setStatus({ advancing: { hoursDone: 0, hoursTotal: total } });
      try {
        const r = await runAdvance(s, total, { signal: opts.signal, onProgress: (p) => this.setStatus({ advancing: p }) });
        this.commit(r.state);
        return r.state;
      } finally {
        this.setStatus({ advancing: null });
      }
    });
  }

  private async metas(): Promise<WorkspaceMeta[]> {
    const all = await keys();
    const ids = all.filter(isWsKey).map(idFromWsKey);
    const out = await Promise.all(
      ids.map(async (id) => {
        const m = await get<WorkspaceMeta>(metaKey(id));
        if (m && typeof m.bytes === "number") return m;
        // Saved before metas existed: compute once and remember.
        const legacy = metaFromStored(await get<unknown>(wsKey(id)));
        if (legacy) await set(metaKey(id), legacy).catch(() => undefined);
        return legacy;
      }),
    );
    return out.filter((m): m is WorkspaceMeta => !!m);
  }

  async listWorkspaces(): Promise<WorkspaceInfo[]> {
    await settled(this.flush());
    return (await this.metas()).map((m) => ({ id: m.id, name: m.name, now: m.now }));
  }

  async storageInfo() {
    await settled(this.flush());
    const workspaces = await this.metas();
    let usage: number | null = null;
    let quota: number | null = null;
    try {
      const est = await navigator.storage?.estimate?.();
      usage = est?.usage ?? null;
      quota = est?.quota ?? null;
    } catch {
      /* not supported */
    }
    return { workspaces, usage, quota };
  }

  private async createUnqueued(opts?: CreateWorkspaceOptions) {
    const seed = opts?.seed ?? Math.floor(Math.random() * 2 ** 31);
    const s = createWorkspace({ ...opts, seed, id: opts?.id ?? `ws_${seed.toString(36)}` });
    this.commit(s);
    await settled(this.flush());
    return s;
  }

  async createWorkspace(opts?: CreateWorkspaceOptions) {
    return this.run(() => this.createUnqueued(opts));
  }

  async load(state: SimState) {
    return this.run(async () => {
      await settled(this.flush());
      this.commit(state);
      await settled(this.flush());
      return state;
    });
  }

  async switchWorkspace(id: string) {
    return this.run(async () => {
      await settled(this.flush());
      const s = await this.read(id);
      if (!s) throw new Error(`Workspace ${id} not found`);
      this.commit(s);
      await settled(this.flush());
      return s;
    });
  }

  async deleteWorkspace(id: string) {
    return this.run(async () => {
      await settled(this.flush());
      await del(wsKey(id));
      await del(metaKey(id));
      // The unsaved-changes journal must go too, or init() would recover the deleted state from it.
      clearJournal(id);
      if (this.state?.id === id) {
        this.state = null;
        await del(CURRENT_KEY);
      }
    });
  }
}

function writeJournal(state: SimState) {
  try {
    localStorage.setItem(JOURNAL_KEY, encodeState(state, Date.now()).value);
    localStorage.setItem(JOURNAL_ID_KEY, state.id);
  } catch {
    // Too big for localStorage or storage blocked: the IndexedDB write may still land.
    try {
      localStorage.removeItem(JOURNAL_KEY);
      localStorage.removeItem(JOURNAL_ID_KEY);
    } catch {
      /* storage unavailable */
    }
  }
}

function clearJournal(id: string) {
  try {
    if (localStorage.getItem(JOURNAL_ID_KEY) !== id) return;
    localStorage.removeItem(JOURNAL_KEY);
    localStorage.removeItem(JOURNAL_ID_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** The journaled state for the current workspace (or for any workspace when none is current). */
function readJournal(currentId: string | null): SimState | undefined {
  try {
    const id = localStorage.getItem(JOURNAL_ID_KEY);
    const value = localStorage.getItem(JOURNAL_KEY);
    if (!id || !value || (currentId && id !== currentId)) return undefined;
    return decodeStored(value);
  } catch {
    return undefined;
  }
}

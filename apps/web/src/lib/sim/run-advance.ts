// Fast-forward without freezing the page: runs the engine's advanceIter one simulated day at a
// time and yields to the event loop between days, so the progress bar repaints and Stop / other
// clicks stay responsive. Same result as advance(state, hours) (same determinism).
// Pure apart from the yield, so node --test covers it.
// OWNER: shell team.

import { advanceIter, type SimState } from "@paperbid/engine";

export interface AdvanceStatus {
  hoursDone: number;
  hoursTotal: number;
  /** True when the client can't report fine-grained progress (local mode: the server runs it). */
  indeterminate?: boolean;
}

export interface RunAdvanceOptions {
  /** Called after every chunk (default one simulated day). */
  onProgress?: (p: AdvanceStatus) => void;
  /** Stop after the current chunk; the state so far is returned (time only moves forward). */
  signal?: AbortSignal;
  chunkHours?: number;
  /** How to yield between chunks (tests pass a no-op). */
  yieldFn?: () => Promise<void>;
}

/** Yield to the browser: scheduler.yield() where available, else a macrotask. */
export function yieldToEventLoop(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched?.yield) return sched.yield();
  return new Promise((r) => setTimeout(r, 0));
}

export async function runAdvance(state: SimState, hours: number, opts: RunAdvanceOptions = {}): Promise<{ state: SimState; hoursDone: number; stopped: boolean }> {
  const it = advanceIter(state, hours, { chunkHours: opts.chunkHours ?? 24 });
  const pause = opts.yieldFn ?? yieldToEventLoop;
  let last: SimState = state;
  let hoursDone = 0;
  for (;;) {
    const step = it.next();
    if (step.done) {
      last = step.value;
      break;
    }
    last = step.value.state;
    hoursDone = step.value.hoursDone;
    opts.onProgress?.({ hoursDone, hoursTotal: step.value.hoursTotal });
    if (step.value.done) break;
    await pause();
    if (opts.signal?.aborted) return { state: last, hoursDone, stopped: true };
  }
  return { state: last, hoursDone, stopped: false };
}

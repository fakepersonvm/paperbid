"use client";
import type { Command, CommandResult, CreateWorkspaceOptions, SimState } from "@paperbid/engine";
import type { AdvanceOptions, ClientStatus, SimClient, WorkspaceInfo } from "./client";

// Talks to the local REST API (apps/web/src/app/api/v1). Contract:
//   GET  /api/v1/state                         -> SimState (current workspace, created if missing)
//   POST /api/v1/commands   {type,payload}     -> CommandResult (includes state)
//   POST /api/v1/advance    {hours}            -> {state}
//   GET  /api/v1/workspaces                    -> WorkspaceInfo[]
//   POST /api/v1/workspaces {name?,seed?}      -> {state}   (creates + activates)
//   PUT  /api/v1/workspaces {state}            -> {state}   (import/replace + activate)
//   POST /api/v1/workspaces/:id/activate       -> {state}
//   DELETE /api/v1/workspaces/:id
const j = async <T>(res: Response): Promise<T> => {
  if (!res.ok) {
    // The API answers errors with {ok:false, error:{code, message, ...}}; show the message.
    const text = await res.text();
    let message = `${res.status} ${text}`;
    try {
      const body = JSON.parse(text) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      // not JSON: keep status + body
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
};
const post = (url: string, body: unknown, method = "POST") =>
  fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export class ServerClient implements SimClient {
  readonly mode = "local" as const;
  private state: SimState | null = null;
  private listeners = new Set<() => void>();
  private statusListeners = new Set<() => void>();
  private status: ClientStatus = { advancing: null, saveError: null };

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
  /** The server saves every change before answering. */
  async flush() {}
  /** Storage is ~/.paperbid on this machine, not browser storage. */
  async storageInfo() {
    return null;
  }

  getState() {
    return this.state;
  }
  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private commit(s: SimState) {
    this.state = s;
    for (const l of this.listeners) l();
  }
  async init() {
    const s = await j<SimState>(await fetch("/api/v1/state", { cache: "no-store" }));
    this.commit(s);
    return s;
  }
  async dispatch<T>(cmd: Command): Promise<CommandResult<T>> {
    const r = await j<CommandResult<T>>(await post("/api/v1/commands", cmd));
    this.commit(r.state);
    return r;
  }
  /** Long jumps go one simulated day per request, so progress shows and Stop works. */
  async advance(hours: number, opts: AdvanceOptions = {}) {
    const total = Math.max(0, Math.floor(hours));
    let done = 0;
    let last = this.state;
    this.setStatus({ advancing: { hoursDone: 0, hoursTotal: total, indeterminate: total <= 24 } });
    try {
      do {
        const step = Math.min(24, total - done);
        const { state } = await j<{ state: SimState }>(await post("/api/v1/advance", { hours: step }));
        this.commit(state);
        last = state;
        done += step;
        this.setStatus({ advancing: { hoursDone: done, hoursTotal: total, indeterminate: total <= 24 } });
      } while (done < total && !opts.signal?.aborted);
    } finally {
      this.setStatus({ advancing: null });
    }
    return last!;
  }
  async listWorkspaces() {
    return j<WorkspaceInfo[]>(await fetch("/api/v1/workspaces", { cache: "no-store" }));
  }
  async createWorkspace(opts?: CreateWorkspaceOptions) {
    const { state } = await j<{ state: SimState }>(await post("/api/v1/workspaces", opts ?? {}));
    this.commit(state);
    return state;
  }
  async load(state: SimState) {
    const r = await j<{ state: SimState }>(await post("/api/v1/workspaces", { state }, "PUT"));
    this.commit(r.state);
    return r.state;
  }
  async switchWorkspace(id: string) {
    const { state } = await j<{ state: SimState }>(await post(`/api/v1/workspaces/${encodeURIComponent(id)}/activate`, {}));
    this.commit(state);
    return state;
  }
  async deleteWorkspace(id: string) {
    await fetch(`/api/v1/workspaces/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
}

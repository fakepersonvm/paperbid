// SimClient: the one interface the UI uses to talk to the simulator.
// - BrowserClient (default, hosted at paperbid.dev): engine runs in the browser, state in IndexedDB.
// - ServerClient (local mode, NEXT_PUBLIC_PAPERBID_MODE=local): engine runs in the Next server,
//   state in ~/.paperbid so the API, CLI and MCP server see the same workspace.
// OWNER: foundation. UI code should use the hooks in ./provider.tsx, not this directly.

import type { Command, CommandResult, CreateWorkspaceOptions, SimState } from "@paperbid/engine";
import type { AdvanceStatus } from "./run-advance";
import type { WorkspaceMeta } from "./persist";

export type { AdvanceStatus, WorkspaceMeta };

/** Background status the shell shows: fast-forward progress and storage problems. */
export interface ClientStatus {
  /** Non-null while a fast-forward runs. */
  advancing: AdvanceStatus | null;
  /** Set when the last save failed (e.g. browser storage full). Cleared by the next good save. */
  saveError: { message: string; quota: boolean } | null;
}

export interface AdvanceOptions {
  /** Stop after the current simulated day; resolves with the state reached so far. */
  signal?: AbortSignal;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  now: string;
}

export interface SimClient {
  readonly mode: "browser" | "local";
  /** Load the current workspace (creating one if none). */
  init(): Promise<SimState>;
  getState(): SimState | null;
  subscribe(listener: () => void): () => void;
  dispatch<T = unknown>(cmd: Command): Promise<CommandResult<T>>;
  /** Fast-forward the sim clock. Long jumps run day by day without freezing the page; progress is
   * published through getStatus()/subscribeStatus(). */
  advance(hours: number, opts?: AdvanceOptions): Promise<SimState>;
  getStatus(): ClientStatus;
  subscribeStatus(listener: () => void): () => void;
  /** Resolves when every change is persisted (browser: IndexedDB writes are debounced). */
  flush(): Promise<void>;
  /** Stored size per workspace (browser mode only; local mode returns null). */
  storageInfo(): Promise<{ workspaces: WorkspaceMeta[]; usage: number | null; quota: number | null } | null>;
  listWorkspaces(): Promise<WorkspaceInfo[]>;
  /** Create a fresh workspace and make it current. */
  createWorkspace(opts?: CreateWorkspaceOptions): Promise<SimState>;
  /** Replace current workspace with a full state (import, scenario load). */
  load(state: SimState): Promise<SimState>;
  switchWorkspace(id: string): Promise<SimState>;
  deleteWorkspace(id: string): Promise<void>;
}

export const isLocalMode = () => process.env.NEXT_PUBLIC_PAPERBID_MODE === "local";

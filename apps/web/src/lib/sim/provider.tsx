"use client";
// React bindings for the simulator. Wrap the app in <SimProvider>, then:
//   const { state, ready, dispatch, advance, query } = useSim();
//   const campaigns = useSimSelector(s => s.meta.campaigns);
// dispatch() resolves to a CommandResult; on !ok show result.error (platform-shaped message).
// OWNER: foundation.

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { query as engineQuery, type Command, type CommandResult, type SimState } from "@paperbid/engine";
import { isLocalMode, type AdvanceOptions, type ClientStatus, type SimClient } from "./client";
import { BrowserClient } from "./browser-client";
import { ServerClient } from "./server-client";

const Ctx = createContext<SimClient | null>(null);

export function SimProvider({ children }: { children: ReactNode }) {
  const [client] = useState<SimClient>(() => (isLocalMode() ? new ServerClient() : new BrowserClient()));
  useEffect(() => {
    client.init().catch(console.error);
  }, [client]);
  return <Ctx.Provider value={client}>{children}</Ctx.Provider>;
}

export function useSimClient(): SimClient {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSim must be used inside <SimProvider>");
  return c;
}

export function useSimState(): SimState | null {
  const c = useSimClient();
  return useSyncExternalStore(
    (l) => c.subscribe(l),
    () => c.getState(),
    () => null,
  );
}

const NO_STATUS: ClientStatus = { advancing: null, saveError: null };

/** Fast-forward progress and save problems (re-renders only when they change). */
export function useClientStatus(): ClientStatus {
  const c = useSimClient();
  return useSyncExternalStore(
    (l) => c.subscribeStatus(l),
    () => c.getStatus(),
    () => NO_STATUS,
  );
}

/** Select a slice. Re-renders when the state object changes. */
export function useSimSelector<T>(select: (s: SimState) => T): T | undefined {
  const s = useSimState();
  return useMemo(() => (s ? select(s) : undefined), [s]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useSim() {
  const client = useSimClient();
  const state = useSimState();
  return {
    client,
    state,
    ready: state !== null,
    dispatch: <T = unknown,>(cmd: Command): Promise<CommandResult<T>> => client.dispatch<T>(cmd),
    /** Fast-forward; long jumps run day by day (progress via useClientStatus) and can be stopped with opts.signal. */
    advance: (hours: number, opts?: AdvanceOptions) => client.advance(hours, opts),
    /** Run an engine query against the current state (null until ready). */
    query: <T = unknown,>(name: string, params?: unknown): T | null => (state ? engineQuery<T>(state, name, params) : null),
  };
}

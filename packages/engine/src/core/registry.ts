// Late-bound command lookup, so core systems (workspace.ts) can delegate to a platform command
// without importing systems.ts (which would be a circular import). engine.ts installs the lookup.
import type { CommandDef } from "./types.ts";

let lookup: ((type: string) => CommandDef | undefined) | null = null;

export function setCommandLookup(fn: (type: string) => CommandDef | undefined): void {
  lookup = fn;
}

export function findCommand(type: string): CommandDef | undefined {
  return lookup?.(type);
}

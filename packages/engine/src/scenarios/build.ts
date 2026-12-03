// OWNER: scenarios team.
// Builds a scenario world from a ScenarioDef: a blank world dated `historyDays` before the learner's start,
// the setup steps (commands as the "scenario" actor + simulated days), then the clock runs to `startAt`.

import { addHours, type ISODateTime } from "../core/time.ts";
import type { SimState } from "../core/types.ts";
import { blankWorld, worldAdvance, worldCommand, worldQuery } from "./runtime.ts";
import type { ScenarioDef, SetupWorld } from "./types.ts";

export class SetupError extends Error {}

/** Replace "$name" (whole string) and "${name}" (inside strings) with refs. */
export function substitute(value: unknown, refs: Record<string, string>): unknown {
  if (typeof value === "string") {
    if (/^\$[A-Za-z0-9_.-]+$/.test(value)) {
      const k = value.slice(1);
      if (!(k in refs)) throw new SetupError(`Unknown setup ref: ${value}`);
      return refs[k];
    }
    return value.replace(/\$\{([A-Za-z0-9_.-]+)\}/g, (_, k: string) => {
      if (!(k in refs)) throw new SetupError(`Unknown setup ref: \${${k}}`);
      return refs[k]!;
    });
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, refs));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, refs)]));
  return value;
}

function pick(data: unknown, path: string): unknown {
  let cur = data;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function setupWorld(state: SimState, refs: Record<string, string>): SetupWorld {
  const w: SetupWorld = {
    state,
    refs,
    cmd<T>(type: string, payload?: unknown): T {
      const r = worldCommand<T>(state, type, substitute(payload ?? {}, refs), "scenario");
      if (!r.ok) throw new SetupError(`Setup command ${type} failed: ${r.error?.message} (${r.error?.field ?? r.error?.code})`);
      return r.data as T;
    },
    tryCmd<T>(type: string, payload?: unknown) {
      const r = worldCommand<T>(state, type, substitute(payload ?? {}, refs), "scenario");
      return { ok: r.ok, data: r.data, error: r.error ? { code: r.error.code, message: r.error.message } : undefined };
    },
    q<T>(name: string, params?: unknown): T {
      return worldQuery<T>(state, name, substitute(params ?? {}, refs));
    },
    advanceHours(h: number) {
      worldAdvance(state, h);
    },
    advanceDays(d: number) {
      worldAdvance(state, d * 24);
    },
    ref(name: string) {
      const v = refs[name];
      if (v === undefined) throw new SetupError(`Unknown setup ref: ${name}`);
      return v;
    },
  };
  return w;
}

export interface BuiltWorld {
  state: SimState;
  refs: Record<string, string>;
}

/** Build the world for a scenario. Deterministic for (def, seed). */
export function buildScenarioWorld(def: ScenarioDef, opts: { id: string; name: string; settings: SimState["settings"]; seed?: number }): BuiltWorld {
  const seed = opts.seed ?? def.setup.seed;
  const startAt = def.setup.startAt;
  const historyStart: ISODateTime = addHours(startAt, -24 * def.setup.historyDays);
  const state = blankWorld({ id: opts.id, name: opts.name, seed, start: historyStart, settings: { ...opts.settings, chaosLevel: 0, reportingDelay: true } });
  const refs: Record<string, string> = {};
  const w = setupWorld(state, refs);
  w.cmd("brand.addFictional", { templateId: def.brandTemplateId });
  refs.brand = def.brandTemplateId;
  if (def.setup.quietMarket) {
    const market = state.brands[def.brandTemplateId]?.market;
    if (market) {
      market.quiet = true;
      market.events = [];
    }
  }
  for (const step of def.setup.steps) {
    if ("cmd" in step) {
      const data = w.cmd(step.cmd, step.payload);
      for (const [name, path] of Object.entries(step.save ?? {})) {
        const v = pick(data, path);
        if (typeof v !== "string") throw new SetupError(`Setup ${step.cmd}: result has no string at "${path}" for ref ${name}`);
        refs[name] = v;
      }
    } else if ("advanceHours" in step) w.advanceHours(step.advanceHours);
    else if ("advanceDays" in step) w.advanceDays(step.advanceDays);
    else step.run(w);
    if (state.now > startAt) throw new SetupError(`Setup for ${def.id} runs past startAt (${state.now} > ${startAt})`);
  }
  const remaining = Math.round((Date.parse(startAt) - Date.parse(state.now)) / 3_600_000);
  if (remaining > 0) worldAdvance(state, remaining);
  state.settings.chaosLevel = def.setup.chaosLevel ?? 0;
  state.settings.reportingDelay = opts.settings.reportingDelay;
  return { state, refs };
}

// Core, platform-agnostic types. See docs/ARCHITECTURE.md.
// This file is owned by the foundation. Platform teams extend their own state
// types in meta/types.ts and google/types.ts.

import type { z } from "zod";
import type { Rng } from "./rng.ts";
import type { ISODate, ISODateTime } from "./time.ts";
import type { MetaState } from "../meta/types.ts";
import type { GoogleState } from "../google/types.ts";
import type { Brand } from "../market/types.ts";
import type { ScenarioRun } from "../scenarios/types.ts";
import type { ChaosState } from "../chaos/types.ts";

export type Platform = "meta" | "google";
export type Actor = "user" | "api" | "mcp" | "cli" | "system" | "scenario";

/** A simulated ad account. Paper money lives here. */
export interface AdAccount {
  id: string; // meta: "act_1234567890", google: "123-456-7890"
  platform: Platform;
  name: string;
  currency: "USD";
  /** IANA time zone, e.g. "America/Chicago". Budget days, pacing hours, dayparting, reporting dates
   * and billing days follow it (core/clock.ts). Can't be changed after creation. */
  timezone: string;
  /** Zone the simulator uses for this account's days: set to `timezone` at creation. Accounts saved
   * before per-account time zones had none and always ran on UTC days; loading migrates them to an
   * explicit "Etc/UTC" for both fields (core/migrate.ts, schema 2). Only hand-built in-memory states
   * can still lack it, and zoneOf() reads those as UTC. */
  clockZone?: string;
  brandId: string;
  status: "active" | "disabled" | "unsettled" | "pending_review" | "closed";
  /** Remaining paper money. Spend draws this down; at 0 delivery stops. */
  balance: number;
  /** Lifetime spent. */
  amountSpent: number;
  /** Optional account spending limit (Meta "account spending limit"). */
  spendCap: number | null;
  createdAt: ISODateTime;
}

/** Free-form metric bag. Common keys: impressions, reach, clicks, link_clicks,
 * spend, conversions, conversion_value, video_views, leads, installs. */
export type Metrics = Record<string, number>;

/** One reporting row: one entity, one day, optionally one breakdown segment.
 * Stored as final "truth"; reporting delay/attribution lag is applied at read time
 * via `availableAt` / per-platform reporting logic. */
export interface StatRow {
  date: ISODate;
  platform: Platform;
  accountId: string;
  campaignId: string;
  groupId?: string; // ad set / ad group / asset group
  adId?: string;
  /** Extra entity keys, e.g. keywordId, searchTerm, productId, assetId. */
  keys?: Record<string, string>;
  /** Breakdown segment, e.g. {age:"25-34", gender:"female"} or {device:"mobile"}. */
  segment?: Record<string, string>;
  metrics: Metrics;
  /** When this row (or its delayed part) becomes visible to reporting. */
  availableAt?: ISODateTime;
}

export interface LogEntry {
  seq: number;
  at: ISODateTime; // sim time
  actor: Actor;
  type: string; // command type
  payload: unknown;
  ok: boolean;
  error?: SimError;
  /** Ids created/affected, for activity history. */
  refs?: string[];
}

export interface Notification {
  id: string;
  at: ISODateTime;
  platform: Platform | "system";
  accountId?: string;
  severity: "info" | "success" | "warning" | "error";
  title: string;
  body?: string;
  /** e.g. {kind:"ad", id:"..."} so UI can deep-link. */
  ref?: { kind: string; id: string };
  read: boolean;
}

export interface Settings {
  /** 0 off, 1 realistic (default), 2 rough day, 3 chaos. Drives transient errors and UI glitches. */
  chaosLevel: 0 | 1 | 2 | 3;
  /** Model reporting delays and attribution lag. */
  reportingDelay: boolean;
  /** Learner-facing hints/tooltips. */
  coaching: boolean;
}

export interface SimState {
  /** 2 since explicit account zones (core/migrate.ts). Saved 1s are migrated on load. */
  schemaVersion: 1 | 2 | 3;
  id: string;
  name: string;
  seed: number;
  /** Sim clock (always on the hour). */
  now: ISODateTime;
  startedAt: ISODateTime;
  accounts: Record<string, AdAccount>;
  brands: Record<string, Brand>;
  meta: MetaState;
  google: GoogleState;
  chaos: ChaosState;
  stats: StatRow[];
  log: LogEntry[];
  notifications: Notification[];
  scenario: ScenarioRun | null;
  settings: Settings;
  /** Monotonic counters for id generation etc. Use ctx.nextId(). */
  counters: Record<string, number>;
}

/** Errors are shaped like the real platforms' so learners see familiar messages. */
export interface SimError {
  /** Stable machine code, e.g. "invalid_parameter", "budget_too_low", "policy_rejected", "transient". */
  code: string;
  /** Message as the platform would show it, e.g. "(#100) Invalid parameter". */
  message: string;
  /** Optional real-platform code, e.g. Meta error_subcode or Google Ads error enum. */
  platformCode?: number | string;
  /** Field path the error is about, for inline form errors. */
  field?: string;
  /** Short title for UI dialogs. */
  title?: string;
  /** Transient errors succeed if retried. */
  transient?: boolean;
  /** For transient errors: suggested wait before retrying (real time; the sim has no wall clock). */
  retryAfterSeconds?: number;
}

export class SimFailure extends Error {
  readonly error: SimError;
  constructor(error: SimError) {
    super(error.message);
    this.error = error;
  }
}

/** Throw from a command handler to reject with a platform-shaped error. */
export function fail(error: SimError): never {
  throw new SimFailure(error);
}

export interface Command {
  type: string;
  payload?: unknown;
  actor?: Actor;
}

export interface CommandResult<T = unknown> {
  ok: boolean;
  state: SimState;
  data?: T;
  error?: SimError;
}

/** Context handed to command handlers and ticks. */
export interface Ctx {
  now: ISODateTime;
  rng: Rng;
  actor: Actor;
  /** Next integer for a counter key (per workspace, deterministic). */
  nextId(key: string): number;
  notify(n: Omit<Notification, "id" | "at" | "read">): void;
  /** Ids this command touched (shown in activity history). */
  ref(id: string): void;
}

export interface CommandDef<S extends z.ZodType = z.ZodType, R = unknown> {
  type: string; // namespaced: "meta.campaign.create", "google.keyword.add", "account.create"
  description: string;
  schema: S;
  /** Mutate `draft` in place. Return data for the caller. Use fail() to reject. */
  handler(draft: SimState, payload: z.infer<S>, ctx: Ctx): R;
}

export interface QueryDef<S extends z.ZodType = z.ZodType, R = unknown> {
  name: string; // "meta.insights", "google.searchTerms"
  description: string;
  schema: S;
  /** Pure read. Never mutate state. */
  handler(state: SimState, params: z.infer<S>): R;
}

export interface TickWindow {
  from: ISODateTime; // inclusive, on the hour
  to: ISODateTime; // exclusive, from + 1h
  /** True when `from` is 00:00 UTC, i.e. a new workspace (UTC) day starts. Per-account local days:
   * core/clock.ts localWindow() / accountDayStart(). */
  dayStart: boolean;
}

/** A simulation subsystem (platform, chaos, scenarios, ...). */
export interface SimSystem {
  id: string;
  /** Called once when a workspace is created. Set up this system's slice of state. */
  init?(draft: SimState, ctx: Ctx): void;
  commands?: CommandDef[];
  queries?: QueryDef[];
  /** Called for every simulated hour, in system order. Keep it cheap. */
  tick?(draft: SimState, ctx: Ctx, window: TickWindow): void;
  /** Optionally reject a user/api command with a transient, platform-shaped error before it runs
   * (chaos system). Must be deterministic via ctx.rng. Return null to let it through. */
  injectFailure?(state: SimState, cmd: Command, ctx: Ctx): SimError | null;
  /** Called right after `account.create` succeeds (inside the same command), so a platform can
   * set up its per-account records immediately (e.g. Meta Business portfolio and Page). */
  onAccountCreated?(draft: SimState, ctx: Ctx, accountId: string): void;
  /** Called right after `account.addFunds` succeeds (inside the same command), e.g. so Meta can
   * record a prepaid "Funds added" transaction. */
  onFundsAdded?(draft: SimState, ctx: Ctx, accountId: string, amount: number): void;
}

export const defineCommand = <S extends z.ZodType, R>(def: CommandDef<S, R>): CommandDef =>
  def as unknown as CommandDef;
export const defineQuery = <S extends z.ZodType, R>(def: QueryDef<S, R>): QueryDef =>
  def as unknown as QueryDef;

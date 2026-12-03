// Workspace-level commands: ad accounts, paper money, settings, notifications.

import { z } from "zod";
import { hash } from "./rng.ts";
import { defineCommand, defineQuery, fail, type SimSystem } from "./types.ts";
import { findCommand } from "./registry.ts";
import { isIanaTimeZone } from "./time.ts";

const platform = z.enum(["meta", "google"]);

export { isIanaTimeZone };

/** Ad account time zone when neither the request nor the brand names one. */
export const DEFAULT_ACCOUNT_TIMEZONE = "America/Chicago";

function accountId(platformName: "meta" | "google", seed: number, n: number): string {
  const h = hash(seed, platformName, n);
  if (platformName === "meta") return `act_${1_000_000_000_000_000 + (h % 899_999_999) * 1000 + n}`;
  const d = String(1_000_000_000 + (h % 8_999_999_999)).slice(0, 10);
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6, 10)}`;
}

export const workspaceSystem: SimSystem = {
  id: "workspace",
  commands: [
    defineCommand({
      type: "workspace.rename",
      description: "Rename the workspace.",
      schema: z.object({ name: z.string().min(1).max(100) }),
      handler(draft, p) {
        draft.name = p.name;
      },
    }),
    defineCommand({
      type: "account.create",
      description: "Create a simulated ad account funded with paper money.",
      schema: z.object({
        platform,
        name: z.string().min(1).max(100),
        brandId: z.string(),
        startingFunds: z.number().positive().max(10_000_000).default(10_000),
        timezone: z
          .string()
          .refine(isIanaTimeZone, "Choose a valid time zone, e.g. America/Chicago")
          .optional()
          .describe("IANA time zone of the ad account (can't be changed later). Daily budgets reset, pacing and ad schedules run, reporting dates (today / yesterday) and billing days follow this zone's midnight, DST included. Default: the brand's time zone, else America/Chicago."),
      }),
      handler(draft, p, ctx) {
        if (!draft.brands[p.brandId]) fail({ code: "not_found", field: "brandId", message: `Brand ${p.brandId} does not exist.` });
        const id = accountId(p.platform, draft.seed, ctx.nextId(`account:${p.platform}`));
        const brandTz = draft.brands[p.brandId]!.identity?.timezone;
        const timezone = p.timezone ?? (brandTz && isIanaTimeZone(brandTz) ? brandTz : DEFAULT_ACCOUNT_TIMEZONE);
        draft.accounts[id] = {
          id,
          platform: p.platform,
          name: p.name,
          currency: "USD",
          timezone,
          clockZone: timezone,
          brandId: p.brandId,
          status: "active",
          balance: p.startingFunds,
          amountSpent: 0,
          spendCap: null,
          createdAt: draft.now,
        };
        ctx.ref(id);
        return { id };
      },
    }),
    defineCommand({
      type: "account.addFunds",
      description: "Add paper money to an ad account.",
      schema: z.object({ accountId: z.string(), amount: z.number().positive().max(10_000_000) }),
      handler(draft, p) {
        const acct = draft.accounts[p.accountId] ?? fail({ code: "not_found", message: `Ad account ${p.accountId} not found.` });
        acct.balance += p.amount;
        if (acct.status === "unsettled") acct.status = "active";
        return { balance: acct.balance };
      },
    }),
    defineCommand({
      type: "account.update",
      description:
        "Rename an ad account or set its account spending limit (null removes it). On Meta accounts spendCap is the same as meta.adAccount.setSpendingLimit (action change/remove): at least $100 and no lower than what's been spent since the last reset, with the usual 90%/100% notifications.",
      schema: z.object({
        accountId: z.string(),
        name: z.string().min(1).max(100).optional(),
        spendCap: z.number().positive().nullable().optional(),
      }),
      handler(draft, p, ctx) {
        const acct = draft.accounts[p.accountId] ?? fail({ code: "not_found", message: `Ad account ${p.accountId} not found.` });
        if (p.name !== undefined) acct.name = p.name;
        if (p.spendCap !== undefined && acct.platform === "meta") {
          // One source of truth for Meta's limit: route through the platform command.
          const def = findCommand("meta.adAccount.setSpendingLimit");
          if (def) {
            const payload = p.spendCap === null ? { accountId: p.accountId, action: "remove" } : { accountId: p.accountId, action: "change", amount: p.spendCap };
            def.handler(draft, def.schema.parse(payload), ctx);
            return;
          }
        }
        if (p.spendCap !== undefined) {
          if (p.spendCap !== null && p.spendCap < acct.amountSpent)
            fail({ code: "invalid_parameter", field: "spendCap", message: "Your account spending limit can't be lower than the amount you've already spent." });
          acct.spendCap = p.spendCap;
        }
      },
    }),
    defineCommand({
      type: "settings.update",
      description: "Change simulator settings (chaos level, reporting delay, coaching).",
      schema: z.object({
        chaosLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
        reportingDelay: z.boolean().optional(),
        coaching: z.boolean().optional(),
      }),
      handler(draft, p) {
        Object.assign(draft.settings, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)));
      },
    }),
    defineCommand({
      type: "notifications.markRead",
      description: "Mark notifications read (all when ids omitted).",
      schema: z.object({ ids: z.array(z.string()).optional() }),
      handler(draft, p) {
        for (const n of draft.notifications) if (!p.ids || p.ids.includes(n.id)) n.read = true;
      },
    }),
  ],
  queries: [
    defineQuery({
      name: "workspace.summary",
      description: "Workspace clock, accounts and balances.",
      schema: z.object({}),
      handler(state) {
        return {
          id: state.id,
          name: state.name,
          now: state.now,
          startedAt: state.startedAt,
          accounts: Object.values(state.accounts),
          unread: state.notifications.filter((n) => !n.read).length,
          settings: state.settings,
        };
      },
    }),
    defineQuery({
      name: "workspace.activity",
      description: "Activity history (command log), newest first.",
      schema: z.object({ limit: z.number().int().positive().max(1000).default(100), platform: platform.optional() }),
      handler(state, p) {
        return state.log
          .filter((l) => !p.platform || l.type.startsWith(p.platform + "."))
          .slice(-p.limit)
          .reverse();
      },
    }),
  ],
  tick(draft, _ctx, w) {
    // Account-level billing guardrails. Platform delivery must check canSpend() before spending.
    if (!w.dayStart) return;
    for (const a of Object.values(draft.accounts)) {
      if (a.status === "active" && a.balance <= 0) a.status = "unsettled";
    }
  },
};

/** How much more an account may spend right now (balance and spend cap). Platforms MUST respect this. */
export function spendableBudget(acct: { balance: number; spendCap: number | null; amountSpent: number; status: string }): number {
  if (acct.status !== "active") return 0;
  const capRoom = acct.spendCap === null ? Infinity : Math.max(0, acct.spendCap - acct.amountSpent);
  return Math.max(0, Math.min(acct.balance, capRoom));
}

/** Record spend against an account. Platforms call this whenever they spend. */
export function chargeAccount(acct: { balance: number; amountSpent: number; status: string }, amount: number) {
  acct.balance = Math.round((acct.balance - amount) * 100) / 100;
  acct.amountSpent = Math.round((acct.amountSpent + amount) * 100) / 100;
  if (acct.balance <= 0) acct.status = "unsettled";
}

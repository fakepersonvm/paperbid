// OWNER: google-delivery. Google Ads notification-bell alerts (customer.alerts), bounded and de-duplicated per day.

import type { Ctx, SimState } from "../../core/types.ts";
import { googleId } from "../model.ts";
import { SIM_LIMITS } from "../spec/limits.ts";
import type { GoogleAccountAlert } from "../types.ts";
import { customerRt } from "./util.ts";
import { accountDate } from "../../core/clock.ts";

const counterCtx = (draft: SimState) => ({
  nextId(key: string) {
    const n = (draft.counters[key] ?? 0) + 1;
    draft.counters[key] = n;
    return n;
  },
});

export function pushAlert(draft: SimState, customerId: string, a: Omit<GoogleAccountAlert, "id" | "at" | "dismissed">): void {
  const c = draft.google.customers[customerId];
  if (!c) return;
  c.alerts.unshift({ ...a, id: googleId(counterCtx(draft), "alert"), at: draft.now, dismissed: false });
  if (c.alerts.length > SIM_LIMITS.maxAlerts) c.alerts.length = SIM_LIMITS.maxAlerts;
}

/** Alert + notification at most once per `everyDays` for the same key. Returns true when sent. */
export function alertOnce(
  draft: SimState,
  ctx: Ctx,
  customerId: string,
  key: string,
  everyDays: number,
  a: Omit<GoogleAccountAlert, "id" | "at" | "dismissed">,
  severity: "info" | "success" | "warning" | "error",
): boolean {
  const rt = customerRt(draft, customerId);
  const today = accountDate(draft, customerId);
  const last = rt.alertsSent[key];
  if (last && (Date.parse(today) - Date.parse(last)) / 86_400_000 < everyDays) return false;
  rt.alertsSent[key] = today;
  pushAlert(draft, customerId, a);
  ctx.notify({ platform: "google", accountId: customerId, severity, title: a.title, body: a.body, ref: a.ref });
  return true;
}

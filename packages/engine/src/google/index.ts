// OWNER: google-spec. Wires the Google Ads system together.
//   commands  -> ./commands/index.ts  (google-commands team)
//   queries   -> ./commands/index.ts googleCommandQueries (entity reads) + ./reporting/index.ts googleQueries (delivery team)
//   tick      -> ./delivery/index.ts  (google-delivery team)
// Contract: ./types.ts (entity model), ./spec/** (platform constants), ./model.ts (shared helpers), docs/platforms/google.md.
import type { SimSystem } from "../core/types.ts";
import { googleCommandQueries, googleCommands } from "./commands/index.ts";
import { googleTick } from "./delivery/index.ts";
import { googleQueries } from "./reporting/index.ts";
import { emptyGoogleState } from "./model.ts";

export const googleSystem: SimSystem = {
  id: "google",
  init(draft) {
    draft.google = emptyGoogleState();
  },
  commands: googleCommands,
  queries: [...googleCommandQueries, ...googleQueries],
  tick(draft, ctx, window) {
    // Workspaces saved before the full Google model existed only had {campaigns: {}}; upgrade them in place.
    if ((draft.google as { version?: number }).version !== 1) draft.google = { ...emptyGoogleState(), ...(draft.google as object) } as typeof draft.google;
    // Financial services verification decisions (command sets resolvesAt).
    for (const c of Object.values(draft.google.customers)) {
      const v = c.financialServicesVerification;
      if (v?.status === "UNDER_REVIEW" && v.resolvesAt <= window.to) {
        v.status = "VERIFIED";
        ctx.notify({ platform: "google", accountId: c.id, severity: "success", title: "Financial services verification complete", body: `${v.legalName} is verified to advertise financial services in ${v.countries.join(", ")}. Appeal or edit ads that were disapproved for "Financial services verification".`, ref: { kind: "account", id: c.id } });
      }
    }
    googleTick(draft, ctx, window);
  },
};

export type * from "./types.ts";
export * as googleSpec from "./spec/index.ts";
export * as googleModel from "./model.ts";
// Read raw Google StatRows the way reports do (implied metrics, conversion lag, impression share delay).
export { visibleMetrics, reportedConversionShare } from "./reporting/index.ts";
export { expandRollups } from "./delivery/stats.ts";

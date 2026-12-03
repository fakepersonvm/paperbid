// OWNER: meta-spec. Wires the Meta system together. Stage-2 teams fill:
//   ./commands/index.ts  (metaCommands, metaCommandQueries)  - commands team
//   ./delivery/index.ts  (metaTick)                          - delivery team
//   ./reporting/index.ts (metaQueries)                       - delivery team
import type { SimSystem } from "../core/types.ts";
import { metaCommands, metaCommandQueries } from "./commands/index.ts";
import { metaTick } from "./delivery/index.ts";
import { metaQueries } from "./reporting/index.ts";
import { emptyMetaState, ensureMetaAccount, metaAccountIds, recordPrepaidFunding } from "./model.ts";

export const metaSystem: SimSystem = {
  id: "meta",
  init(draft, ctx) {
    draft.meta = emptyMetaState();
    // Workspaces normally start with no accounts; this covers imported/scenario states.
    for (const id of metaAccountIds(draft)) ensureMetaAccount(draft, ctx, id);
  },
  onAccountCreated(draft, ctx, accountId) {
    if (draft.accounts[accountId]?.platform === "meta") ensureMetaAccount(draft, ctx, accountId);
  },
  onFundsAdded(draft, ctx, accountId, amount) {
    const s = draft.meta.accounts[accountId];
    if (s && draft.accounts[accountId]?.platform === "meta") recordPrepaidFunding(draft, ctx, s, amount);
  },
  commands: metaCommands,
  queries: [...metaCommandQueries, ...metaQueries],
  tick(draft, ctx, window) {
    // Bootstrap Business portfolio / Page / Instagram account / settings for accounts created
    // since the last tick (account.create lives in the workspace system). Cheap when nothing is new.
    for (const id of metaAccountIds(draft)) if (!draft.meta.accounts[id]) ensureMetaAccount(draft, ctx, id);
    metaTick(draft, ctx, window);
  },
};

export * from "./model.ts";
export type * from "./types.ts";
export * as metaSpec from "./spec/index.ts";
// Read helpers the web app needs: the Results metric an ad set optimizes for, and the full policy
// review outcome (findings with coachingHint) behind an ad's stored review decision.
export { resultMetricFor, valueMetricFor } from "./delivery/profile.ts";
export { metaReviewOutcome } from "./commands/review.ts";
export { adSetResultLabel } from "./reporting/columns.ts";

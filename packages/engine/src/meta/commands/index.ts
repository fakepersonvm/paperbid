// OWNER: meta commands team. Entry point for all Meta command handlers and the structural/read
// queries the commands team owns (see docs/platforms/meta.md, "Command catalog" and "Query
// catalog"). metaSystem in ../index.ts imports metaCommands and metaCommandQueries from here.
import type { CommandDef, QueryDef } from "../../core/types.ts";
import { structureCommands } from "./structure.ts";
import { accountCommands } from "./account.ts";
import { audienceCommands } from "./audiences.ts";
import { eventsCommands } from "./events.ts";
import { catalogCommands } from "./catalogs.ts";
import { leadCommands } from "./leads.ts";
import { makeToolCommands } from "./tools.ts";
import { metaCommandQueries as queries } from "./queries.ts";
import { apiObjectCommands, apiObjectQueries } from "./api-objects.ts";

const byType = new Map<string, CommandDef>();

export const metaCommands: CommandDef[] = [
  ...structureCommands,
  ...accountCommands,
  ...audienceCommands,
  ...eventsCommands,
  ...catalogCommands,
  ...leadCommands,
  ...apiObjectCommands,
  ...makeToolCommands((type) => byType.get(type)),
];
for (const c of metaCommands) byType.set(c.type, c);

/** Read queries owned by the commands team (entity lists, drafts, validation, assets, leads, ...). */
export const metaCommandQueries: QueryDef[] = [...queries, ...apiObjectQueries];

// Helpers other Meta teams may import read-only.
export { estimateTargetingSize } from "./audience-size.ts";
export { revealDueMetaReviews, metaReviewOutcome, submitForReview, buildReviewInput } from "./review.ts";
export { productSetItems } from "./catalogs.ts";
export { buildAdPreview, describeChanges } from "./queries.ts";
export { validateBatch } from "./core.ts";

// OWNER: google-commands. Entry point for all Google Ads commands (docs/platforms/google.md §3 "Command catalog")
// and the entity read queries owned by the commands team (§4.1), exported as googleCommandQueries.
// google/index.ts merges googleCommandQueries with the delivery team's googleQueries.
import type { CommandDef, QueryDef } from "../../core/types.ts";
import { accountCommands } from "./account.ts";
import { budgetCommands } from "./budgets.ts";
import { campaignCommands } from "./campaigns.ts";
import { adGroupCommands } from "./ad-groups.ts";
import { keywordCommands } from "./keywords.ts";
import { adCommands } from "./ads.ts";
import { assetCommands } from "./assets.ts";
import { pmaxCommands } from "./pmax.ts";
import { audienceCommands } from "./audiences.ts";
import { conversionCommands } from "./conversions.ts";
import { merchantCommands } from "./merchant.ts";
import { experimentCommands } from "./experiments.ts";
import { recommendationCommands } from "./recommendations.ts";
import { policyCommands } from "./policy.ts";
import { keywordPlanCommands } from "./keyword-plans.ts";
import { changeHistoryCommands } from "./change-history.ts";
import { googleCommandQueries as queries } from "./queries.ts";
import { biddingAdjustmentCommands, biddingAdjustmentQueries } from "./bidding-adjustments.ts";
import { localServicesCommands, localServicesQueries } from "./local-services.ts";

export const googleCommands: CommandDef[] = [
  ...accountCommands,
  ...budgetCommands,
  ...campaignCommands,
  ...adGroupCommands,
  ...keywordCommands,
  ...adCommands,
  ...assetCommands,
  ...pmaxCommands,
  ...audienceCommands,
  ...conversionCommands,
  ...merchantCommands,
  ...experimentCommands,
  ...recommendationCommands,
  ...policyCommands,
  ...keywordPlanCommands,
  ...changeHistoryCommands,
  ...biddingAdjustmentCommands,
  ...localServicesCommands,
];

/** Read queries owned by the commands team (entity lists/details, settings, change history). */
export const googleCommandQueries: QueryDef[] = [...queries, ...biddingAdjustmentQueries, ...localServicesQueries];

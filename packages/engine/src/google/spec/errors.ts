// OWNER: google-spec. Error catalog shaped like Google Ads API errors (`<CATEGORY>.<ENUM>`), with the message the
// Google Ads web UI shows inline. Use googleFail(key, ...) from model.ts in command handlers.
// Sources: SOURCES.apiErrors, SOURCES.budgetErrorApi, and the per-enum reference pages under
// developers.google.com/google-ads/api/reference/rpc/v26/. Verified 2026-11.
// `enumVerified: false` marks codes the sim coins where Google's exact enum wasn't confirmed; keep the category real.
// 2026-11-30 (google-features): re-checked against the v22 enum references (CampaignBudgetErrorEnum, CampaignErrorEnum,
// BiddingErrorEnum, AdErrorEnum, AssetErrorEnum, ...); entries now marked verified use the real enum value. Note that
// several budget rules are CampaignError values in the API (CANNOT_CHANGE_BUDGET_PERIOD, END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET,
// DURATION_TOO_LONG_FOR_TOTAL_BUDGET, CAMPAIGN_CANNOT_USE_SHARED_BUDGET), not CampaignBudgetError.

export interface GoogleErrorSpec {
  /** Google Ads API error category, e.g. "BUDGET_ERROR". */
  category: string;
  /** Enum value, e.g. "MONEY_AMOUNT_TOO_SMALL". */
  code: string;
  /** SimError.code (generic, stable across platforms). */
  simCode: "invalid_parameter" | "not_found" | "duplicate" | "limit_exceeded" | "budget_too_low" | "policy_rejected" | "not_allowed" | "immutable" | "permission_denied" | "transient" | "account_inactive";
  /** Message shown inline / in dialogs in the Google Ads UI. `{x}` placeholders are filled from params. */
  message: string;
  /** Short dialog title. */
  title?: string;
  transient?: boolean;
  enumVerified: boolean;
}

const e = (category: string, code: string, simCode: GoogleErrorSpec["simCode"], message: string, enumVerified = true, extra: Partial<GoogleErrorSpec> = {}): GoogleErrorSpec => ({
  category,
  code,
  simCode,
  message,
  enumVerified,
  ...extra,
});

export const GOOGLE_ERRORS = {
  // --- generic field validation
  REQUIRED: e("FIELD_ERROR", "REQUIRED", "invalid_parameter", "Required field"),
  REQUIRED_NONEMPTY_LIST: e("FIELD_ERROR", "REQUIRED_NONEMPTY_LIST", "invalid_parameter", "Add at least one {thing}"),
  IMMUTABLE_FIELD: e("FIELD_ERROR", "IMMUTABLE_FIELD", "immutable", "This setting can't be changed after the {entity} is created"),
  INVALID_VALUE: e("FIELD_ERROR", "INVALID_VALUE", "invalid_parameter", "Enter a valid value"),
  VALUE_MUST_BE_UNSET: e("FIELD_ERROR", "VALUE_MUST_BE_UNSET", "invalid_parameter", "This field must be empty for this campaign type"),
  TOO_LONG: e("STRING_LENGTH_ERROR", "TOO_LONG", "invalid_parameter", "Too long. Use {max} characters or fewer"),
  TOO_SHORT: e("STRING_LENGTH_ERROR", "TOO_SHORT", "invalid_parameter", "Too short"),
  EMPTY: e("STRING_LENGTH_ERROR", "EMPTY", "invalid_parameter", "Required field"),
  TOO_LOW: e("RANGE_ERROR", "TOO_LOW", "invalid_parameter", "Enter a value of at least {min}"),
  TOO_HIGH: e("RANGE_ERROR", "TOO_HIGH", "invalid_parameter", "Enter a value of {max} or less"),
  TOO_FEW: e("COLLECTION_SIZE_ERROR", "TOO_FEW", "invalid_parameter", "Add at least {min} {thing}"),
  TOO_MANY: e("COLLECTION_SIZE_ERROR", "TOO_MANY", "limit_exceeded", "You can add up to {max} {thing}"),
  DUPLICATE_ELEMENT: e("LIST_OPERATION_ERROR", "DUPLICATE_VALUES", "duplicate", "Duplicate {thing} aren't allowed"),
  RESOURCE_NOT_FOUND: e("MUTATE_ERROR", "RESOURCE_NOT_FOUND", "not_found", "The requested {entity} couldn't be found"),
  OPERATION_NOT_PERMITTED_FOR_CONTEXT: e("OPERATION_ACCESS_DENIED_ERROR", "OPERATION_NOT_PERMITTED_FOR_CONTEXT", "not_allowed", "This action isn't available for this {entity}"),
  OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE: e("OPERATION_ACCESS_DENIED_ERROR", "OPERATION_NOT_PERMITTED_FOR_REMOVED_RESOURCE", "not_allowed", "You can't edit a removed {entity}"),
  ACCOUNT_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "ACCOUNT_LIMIT", "limit_exceeded", "You've reached the limit of {max} {thing} for this account"),
  CAMPAIGN_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "CAMPAIGN_LIMIT", "limit_exceeded", "You've reached the limit of {max} {thing} for this campaign"),
  ADGROUP_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "ADGROUP_LIMIT", "limit_exceeded", "You've reached the limit of {max} {thing} for this ad group"),
  RSA_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "ADGROUP_LIMIT", "limit_exceeded", "Ad groups can have up to 3 enabled responsive search ads. Pause or remove an ad to add a new one."),
  INVALID_URL: e("URL_FIELD_ERROR", "INVALID_URL", "invalid_parameter", "Enter a valid URL"),
  MISSING_PROTOCOL: e("URL_FIELD_ERROR", "MISSING_PROTOCOL", "invalid_parameter", "URL must start with http:// or https://"),
  DESTINATION_NOT_WORKING: e("POLICY_FINDING_ERROR", "POLICY_FINDING", "policy_rejected", "Destination not working: Your final URL returns an error", true, { title: "Policy violation" }),
  INVALID_DATE: e("DATE_ERROR", "INVALID_FIELD_VALUES_IN_DATE", "invalid_parameter", "Enter a valid date"),
  DATE_IN_PAST: e("CAMPAIGN_ERROR", "CANNOT_SET_DATE_TO_PAST", "invalid_parameter", "Start date can't be in the past"),
  END_BEFORE_START: e("CAMPAIGN_ERROR", "START_DATE_AFTER_END_DATE", "invalid_parameter", "End date must be after start date"),
  DATE_RANGE_INVALID: e("DATE_ERROR", "DATE_RANGE_MINIMUM_DATE_LATER_THAN_MAXIMUM_DATE", "invalid_parameter", "End date must be after start date"),

  // --- customer / account
  CUSTOMER_NOT_ENABLED: e("AUTHORIZATION_ERROR", "CUSTOMER_NOT_ENABLED", "account_inactive", "This account isn't active. Fix billing or account issues to make changes.", true, { title: "Account not active" }),
  CUSTOMER_NOT_FOUND: e("AUTHORIZATION_ERROR", "USER_PERMISSION_DENIED", "not_found", "Google Ads account {id} wasn't found or you don't have access"),
  ACCOUNT_SUSPENDED: e("ACCOUNT_BUDGET_ERROR", "CUSTOMER_SUSPENDED", "account_inactive", "Your account is suspended. Ads won't run until the suspension is resolved.", false, { title: "Account suspended" }),
  TIME_ZONE_IMMUTABLE: e("FIELD_ERROR", "IMMUTABLE_FIELD", "immutable", "You can't change the time zone after the account is created"),
  ACCESS_DUPLICATE_USER: e("CUSTOMER_USER_ACCESS_ERROR", "INVALID_USER_ID", "duplicate", "This person already has access to this account", false),
  LAST_ADMIN: e("CUSTOMER_USER_ACCESS_ERROR", "LAST_ADMIN_USER_OF_SERVING_CUSTOMER", "not_allowed", "You can't remove the only admin of this account"),

  // --- budgets
  BUDGET_DUPLICATE_NAME: e("BUDGET_ERROR", "DUPLICATE_NAME", "duplicate", "A shared budget with this name already exists"),
  BUDGET_TOO_SMALL: e("BUDGET_ERROR", "MONEY_AMOUNT_TOO_SMALL", "budget_too_low", "Enter a budget of at least {min}"),
  BUDGET_TOO_LARGE: e("BUDGET_ERROR", "MONEY_AMOUNT_TOO_LARGE", "invalid_parameter", "Enter a smaller budget"),
  BUDGET_NOT_MULTIPLE: e("BUDGET_ERROR", "NON_MULTIPLE_OF_MINIMUM_CURRENCY_UNIT", "invalid_parameter", "Budget must be a multiple of $0.01"),
  BUDGET_IN_USE: e("BUDGET_ERROR", "CAMPAIGN_BUDGET_IN_USE", "not_allowed", "This budget is used by active campaigns. Move those campaigns to another budget first."),
  BUDGET_REMOVED: e("BUDGET_ERROR", "CAMPAIGN_BUDGET_REMOVED", "not_allowed", "This budget has been removed"),
  IMPLICIT_BUDGET_MULTIPLE_CAMPAIGNS: e("BUDGET_ERROR", "CANNOT_USE_IMPLICITLY_SHARED_CAMPAIGN_BUDGET_WITH_MULTIPLE_CAMPAIGNS", "not_allowed", "A campaign's own budget can't be shared. Create a shared budget instead."),
  SHARED_BUDGET_NOT_ALLOWED: e("CAMPAIGN_ERROR", "CAMPAIGN_CANNOT_USE_SHARED_BUDGET", "not_allowed", "{type} campaigns can't use shared budgets"),
  TOTAL_BUDGET_NOT_ALLOWED: e("BUDGET_ERROR", "CAMPAIGN_BUDGET_PERIOD_NOT_AVAILABLE", "not_allowed", "Campaign total budgets aren't available for {type} campaigns"),
  TOTAL_BUDGET_TYPE_IMMUTABLE: e("CAMPAIGN_ERROR", "CANNOT_CHANGE_BUDGET_PERIOD", "immutable", "You can't switch between a daily budget and a campaign total budget after the campaign is created"),
  TOTAL_BUDGET_DURATION: e("CAMPAIGN_ERROR", "DURATION_TOO_LONG_FOR_TOTAL_BUDGET", "invalid_parameter", "Campaigns with a total budget must run between {min} and {max} days"),
  TOTAL_BUDGET_NEEDS_END_DATE: e("CAMPAIGN_ERROR", "END_DATE_TIME_REQUIRED_FOR_TOTAL_BUDGET", "invalid_parameter", "Add an end date to use a campaign total budget"),
  TOTAL_BUDGET_BELOW_SPEND: e("BUDGET_ERROR", "MONEY_AMOUNT_LESS_THAN_CURRENT_SPEND", "budget_too_low", "Your total budget can't be lower than what this campaign has already spent ({spent})", false),

  // --- bidding
  BID_TOO_SMALL: e("BIDDING_ERROR", "BID_TOO_SMALL", "invalid_parameter", "Enter a bid of at least $0.01"),
  BID_TOO_BIG: e("BIDDING_ERROR", "BID_TOO_BIG", "invalid_parameter", "Enter a smaller bid"),
  BID_FRACTIONAL: e("BIDDING_ERROR", "BID_TOO_MANY_FRACTIONAL_DIGITS", "invalid_parameter", "Bids can have at most 2 decimal places"),
  BID_STRATEGY_NOT_SUPPORTED: e("BIDDING_ERROR", "INVALID_ANONYMOUS_BIDDING_STRATEGY_TYPE", "not_allowed", "{strategy} isn't available for {type} campaigns"),
  ENHANCED_CPC_REMOVED: e("BIDDING_ERROR", "ENHANCED_CPC_NOT_AVAILABLE", "not_allowed", "Enhanced CPC is no longer available for Search and Display campaigns. Use Manual CPC or a Smart Bidding strategy.", false),
  TARGET_REQUIRED: e("BIDDING_ERROR", "BIDDING_STRATEGY_TARGET_REQUIRED", "invalid_parameter", "Enter a target {target}", false),
  DUPLICATE_NAME: e("BIDDING_ERROR", "DUPLICATE_NAME", "duplicate", "A {thing} with this name already exists", false),
  BID_STRATEGY_DUPLICATE_NAME: e("BIDDING_STRATEGY_ERROR", "DUPLICATE_NAME", "duplicate", "A bid strategy with this name already exists"),
  BID_STRATEGY_TYPE_IMMUTABLE: e("BIDDING_STRATEGY_ERROR", "CANNOT_CHANGE_BIDDING_STRATEGY_TYPE", "immutable", "You can't change the type of a portfolio bid strategy. Create a new one instead."),
  BID_STRATEGY_IN_USE: e("BIDDING_STRATEGY_ERROR", "CANNOT_REMOVE_ASSOCIATED_STRATEGY", "not_allowed", "This bid strategy is used by campaigns. Change their bidding first."),
  PORTFOLIO_NOT_ALLOWED: e("BIDDING_ERROR", "CANNOT_ATTACH_BIDDING_STRATEGY_TO_CAMPAIGN", "not_allowed", "Portfolio bid strategies aren't available for {type} campaigns"),
  AD_GROUP_TARGET_WITHOUT_SMART_BIDDING: e("BIDDING_ERROR", "CANNOT_SET_AD_GROUP_TARGET_WITHOUT_SMART_BIDDING", "not_allowed", "Ad group targets require a Smart Bidding strategy on the campaign", false),
  BID_MODIFIER_RANGE: e("CRITERION_ERROR", "INVALID_CRITERION_BID_MODIFIER_VALUE", "invalid_parameter", "Enter a bid adjustment between -90% and +900%", false),

  // --- campaigns
  CAMPAIGN_DUPLICATE_NAME: e("CAMPAIGN_ERROR", "DUPLICATE_CAMPAIGN_NAME", "duplicate", "A campaign with this name already exists. Enter a unique name."),
  CAMPAIGN_REMOVED_IMMUTABLE: e("CAMPAIGN_ERROR", "CANNOT_MODIFY_REMOVED_CAMPAIGN", "not_allowed", "Removed campaigns can't be edited"),
  CAMPAIGN_TYPE_IMMUTABLE: e("FIELD_ERROR", "IMMUTABLE_FIELD", "immutable", "You can't change the campaign type after the campaign is created"),
  SMART_CAMPAIGN_CREATION_FAILED: e("SMART_CAMPAIGN_ERROR", "CREATION_FAILED", "not_allowed", "New Smart campaigns can no longer be created"),
  CAMPAIGN_TYPE_NOT_CREATABLE: e("CAMPAIGN_ERROR", "OPERATION_NOT_PERMITTED_FOR_CONTEXT", "not_allowed", "New {type} campaigns can no longer be created", false),
  PMAX_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "ACCOUNT_LIMIT", "limit_exceeded", "You've reached the limit of 100 Performance Max campaigns for this account"),
  MISSING_SHOPPING_SETTING: e("CAMPAIGN_ERROR", "MISSING_SHOPPING_SETTING", "invalid_parameter", "Select a Merchant Center account to create a Shopping campaign"),
  MERCHANT_NOT_LINKED: e("CAMPAIGN_ERROR", "SHOPPING_INVALID_MERCHANT", "not_allowed", "Link a Merchant Center account to this Google Ads account first", false),
  START_DATE_IMMUTABLE: e("CAMPAIGN_ERROR", "CANNOT_MODIFY_START_DATE_IF_ALREADY_STARTED", "immutable", "You can't change the start date of a campaign that has already started"),
  NETWORK_NOT_ALLOWED: e("CAMPAIGN_ERROR", "INCOMPATIBLE_CAMPAIGN_FIELD", "not_allowed", "This network setting isn't available for {type} campaigns"),
  AI_MAX_REQUIRES_TEXT_CUSTOMIZATION: e("CAMPAIGN_ERROR", "AI_MAX_FINAL_URL_EXPANSION_REQUIRES_TEXT_CUSTOMIZATION", "invalid_parameter", "Final URL expansion requires text customization to be on", false),
  AI_MAX_URL_EXCLUSIONS_REQUIRE_EXPANSION: e("CAMPAIGN_ERROR", "AI_MAX_URL_EXCLUSIONS_REQUIRE_FINAL_URL_EXPANSION", "invalid_parameter", "URL exclusions require text customization and Final URL expansion to be on", false),
  DEMAND_GEN_DISPLAY_CAMPAIGN_LEVEL: e("OPERATION_ACCESS_DENIED_ERROR", "OPERATION_NOT_PERMITTED_FOR_CONTEXT", "not_allowed", "Display can't be turned off at the campaign level for Demand Gen. Use ad group channel controls."),
  DEMAND_GEN_NO_CHANNEL: e("AD_GROUP_ERROR", "DEMAND_GEN_AD_GROUP_REQUIRES_CHANNEL", "invalid_parameter", "Select at least one channel for this ad group", false),
  CONVERSION_GOAL_REQUIRED: e("CAMPAIGN_CONVERSION_GOAL_ERROR", "NO_BIDDABLE_GOAL", "invalid_parameter", "Select at least one conversion goal to bid for conversions", false),
  APP_SCHEDULE_NOT_ALLOWED: e("CAMPAIGN_CRITERION_ERROR", "CANNOT_ADD_CRITERION_TYPE", "not_allowed", "App campaigns don't support ad scheduling", false),
  EXPERIMENT_CAMPAIGN_LOCKED: e("CAMPAIGN_ERROR", "CANNOT_MODIFY_FOR_TRIAL_CAMPAIGN", "not_allowed", "This campaign is part of a running experiment. Edit it from Experiments."),

  // --- ad groups
  AD_GROUP_DUPLICATE_NAME: e("AD_GROUP_ERROR", "DUPLICATE_ADGROUP_NAME", "duplicate", "An ad group with this name already exists in this campaign"),
  AD_GROUP_TYPE_NOT_ALLOWED: e("AD_GROUP_ERROR", "AD_GROUP_TYPE_NOT_VALID_FOR_ADVERTISING_CHANNEL_TYPE", "not_allowed", "This ad group type isn't valid for {type} campaigns"),
  AD_GROUPS_NOT_ALLOWED: e("AD_GROUP_ERROR", "CANNOT_ADD_ADGROUP_OF_TYPE_DSA_TO_CAMPAIGN_WITHOUT_DSA_SETTING", "not_allowed", "Performance Max campaigns use asset groups instead of ad groups", false),

  // --- keywords & criteria
  KEYWORD_TOO_LONG: e("CRITERION_ERROR", "KEYWORD_TEXT_TOO_LONG", "invalid_parameter", "Keyword is too long. Use 80 characters or fewer."),
  KEYWORD_TOO_MANY_WORDS: e("CRITERION_ERROR", "KEYWORD_HAS_TOO_MANY_WORDS", "invalid_parameter", "Keywords can have at most 10 words"),
  KEYWORD_INVALID_CHARS: e("CRITERION_ERROR", "KEYWORD_HAS_INVALID_CHARS", "invalid_parameter", "Keyword contains invalid characters: {chars}"),
  KEYWORD_EMPTY: e("CRITERION_ERROR", "INVALID_KEYWORD_TEXT", "invalid_parameter", "Enter a keyword"),
  KEYWORD_DUPLICATE: e("AD_GROUP_CRITERION_ERROR", "DUPLICATE_KEYWORD", "duplicate", "This keyword already exists in the ad group: {keyword}", false),
  KEYWORDS_NOT_ALLOWED: e("CRITERION_ERROR", "CANNOT_ADD_CRITERIA_TYPE", "not_allowed", "{type} campaigns don't use keywords"),
  CRITERION_NOT_ALLOWED: e("CRITERION_ERROR", "CANNOT_ADD_CRITERIA_TYPE", "not_allowed", "This targeting type isn't available for {type} campaigns"),
  TARGET_AND_EXCLUDE: e("CRITERION_ERROR", "CANNOT_TARGET_AND_EXCLUDE", "invalid_parameter", "You can't target and exclude the same {thing}"),
  AD_SCHEDULE_OVERLAP: e("CRITERION_ERROR", "AD_SCHEDULE_TIME_INTERVALS_OVERLAP", "invalid_parameter", "Ad schedule time periods can't overlap"),
  AD_SCHEDULE_TOO_MANY: e("CRITERION_ERROR", "AD_SCHEDULE_EXCEEDED_INTERVALS_PER_DAY_LIMIT", "limit_exceeded", "You can add up to 6 time periods per day"),
  AD_SCHEDULE_INVALID: e("CRITERION_ERROR", "AD_SCHEDULE_INVALID_TIME_INTERVAL", "invalid_parameter", "End time must be after start time"),
  PROXIMITY_RADIUS: e("CRITERION_ERROR", "INVALID_PROXIMITY_RADIUS", "invalid_parameter", "Radius must be between 1 and 500 miles (800 km)"),
  INVALID_PLACEMENT: e("CRITERION_ERROR", "INVALID_PLACEMENT_URL", "invalid_parameter", "Enter a valid website, YouTube channel, video or app"),
  KEYWORD_POLICY: e("POLICY_VIOLATION_ERROR", "POLICY_ERROR", "policy_rejected", "This keyword may violate the {policy} policy", true, { title: "Policy violation" }),
  NEGATIVE_LIST_DUPLICATE_NAME: e("SHARED_SET_ERROR", "DUPLICATE_NAME", "duplicate", "A list with this name already exists"),
  NEGATIVE_LIST_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "ACCOUNT_LIMIT", "limit_exceeded", "You can have up to 20 negative keyword lists"),
  SHARED_SET_TYPE_MISMATCH: e("CAMPAIGN_SHARED_SET_ERROR", "SHARED_SET_ACCESS_DENIED", "not_allowed", "This list can't be applied to this campaign", false),

  // --- ads
  RSA_HEADLINE_COUNT: e("COLLECTION_SIZE_ERROR", "TOO_FEW", "invalid_parameter", "Add at least 3 headlines"),
  RSA_HEADLINE_MAX: e("COLLECTION_SIZE_ERROR", "TOO_MANY", "limit_exceeded", "You can add up to 15 headlines"),
  RSA_DESCRIPTION_COUNT: e("COLLECTION_SIZE_ERROR", "TOO_FEW", "invalid_parameter", "Add at least 2 descriptions"),
  RSA_DESCRIPTION_MAX: e("COLLECTION_SIZE_ERROR", "TOO_MANY", "limit_exceeded", "You can add up to 4 descriptions"),
  HEADLINE_TOO_LONG: e("STRING_LENGTH_ERROR", "TOO_LONG", "invalid_parameter", "Headline is too long. Use 30 characters or fewer."),
  DESCRIPTION_TOO_LONG: e("STRING_LENGTH_ERROR", "TOO_LONG", "invalid_parameter", "Description is too long. Use 90 characters or fewer."),
  PATH_TOO_LONG: e("STRING_LENGTH_ERROR", "TOO_LONG", "invalid_parameter", "Path is too long. Use 15 characters or fewer."),
  PATH2_WITHOUT_PATH1: e("AD_ERROR", "CANNOT_SET_PATH2_WITHOUT_PATH1", "invalid_parameter", "Add text to the first path field before the second"),
  DUPLICATE_HEADLINE: e("AD_ERROR", "DUPLICATE_ASSETS", "duplicate", "Headlines must be unique", false),
  PIN_INVALID: e("ASSET_LINK_ERROR", "INVALID_PINNED_FIELD", "invalid_parameter", "This text can't be pinned to that position"),
  ALL_POSITIONS_PINNED_WARNING: e("AD_ERROR", "TOO_MANY_PINNED_ASSETS", "invalid_parameter", "Unpinned headlines won't show because every position is pinned", false),
  EXCESSIVE_CAPITALIZATION: e("POLICY_FINDING_ERROR", "POLICY_FINDING", "policy_rejected", "Capitalization: Avoid using all capital letters (Editorial)", true, { title: "Policy violation" }),
  EXCESSIVE_PUNCTUATION: e("POLICY_FINDING_ERROR", "POLICY_FINDING", "policy_rejected", "Punctuation and symbols: Avoid repeated or unnecessary punctuation, like !!! (Editorial)", true, { title: "Policy violation" }),
  EXCLAMATION_IN_HEADLINE: e("POLICY_FINDING_ERROR", "POLICY_FINDING", "policy_rejected", "Punctuation and symbols: Exclamation marks aren't allowed in headlines (Editorial)", true, { title: "Policy violation" }),
  POLICY_FINDING: e("POLICY_FINDING_ERROR", "POLICY_FINDING", "policy_rejected", "Your ad may violate the {policy} policy. You can submit it for review or edit it.", true, { title: "Policy violation" }),
  AD_TYPE_NOT_ALLOWED: e("AD_ERROR", "INVALID_AD_TYPE", "not_allowed", "This ad type can't be added to this ad group"),
  CALL_AD_DEPRECATED: e("AD_ERROR", "CANNOT_CREATE_DEPRECATED_ADS", "not_allowed", "Call ads can no longer be created. Add a call asset to a responsive search ad instead (existing call ads stop serving in February 2027).", false),
  EXPANDED_TEXT_AD_DEPRECATED: e("AD_ERROR", "CANNOT_CREATE_DEPRECATED_ADS", "not_allowed", "Expanded text ads can no longer be created or edited. Create a responsive search ad instead."),
  AD_IMMUTABLE_FIELD: e("AD_ERROR", "CANNOT_MODIFY_AD", "immutable", "Ads can't be edited in place; saving creates a new ad"),

  // --- assets & asset groups
  ASSET_DUPLICATE: e("ASSET_ERROR", "DUPLICATE_ASSET", "duplicate", "This asset already exists"),
  ASSET_TEXT_TOO_LONG: e("STRING_LENGTH_ERROR", "TOO_LONG", "invalid_parameter", "{field} is too long. Use {max} characters or fewer."),
  ASSET_TYPE_NOT_ALLOWED: e("ASSET_LINK_ERROR", "FIELD_TYPE_INCOMPATIBLE_WITH_CAMPAIGN_TYPE", "not_allowed", "{assetType} assets aren't available for {type} campaigns"),
  SITELINK_DESCRIPTIONS_PAIR: e("ASSET_ERROR", "SITELINK_DESCRIPTION_REQUIRED", "invalid_parameter", "Enter both description lines or leave both empty", false),
  SNIPPET_VALUES: e("ASSET_ERROR", "TOO_FEW_STRUCTURED_SNIPPET_VALUES", "invalid_parameter", "Add at least 3 values", false),
  PRICE_ITEMS: e("ASSET_ERROR", "TOO_FEW_PRICE_OFFERINGS", "invalid_parameter", "Add between 3 and 8 price items", false),
  PROMOTION_DISCOUNT: e("ASSET_ERROR", "PROMOTION_MISSING_DISCOUNT", "invalid_parameter", "Enter a percent discount or a monetary discount", false),
  LEAD_FORM_PRIVACY: e("ASSET_ERROR", "LEAD_FORM_MISSING_PRIVACY_POLICY", "invalid_parameter", "Enter your privacy policy URL", false),
  IMAGE_TOO_SMALL: e("IMAGE_ERROR", "IMAGE_TOO_SMALL", "invalid_parameter", "Image is too small. Minimum size is {min}."),
  IMAGE_ASPECT_RATIO: e("IMAGE_ERROR", "INVALID_ASPECT_RATIO", "invalid_parameter", "Image aspect ratio must be {ratio}"),
  IMAGE_FILE_TOO_LARGE: e("IMAGE_ERROR", "FILE_TOO_LARGE", "invalid_parameter", "Image file must be 5,120 KB or smaller"),
  IMAGE_FORMAT: e("IMAGE_ERROR", "INVALID_IMAGE", "invalid_parameter", "Use a JPG or PNG image"),
  ASSET_GROUP_HEADLINES: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_HEADLINE_ASSET", "invalid_parameter", "Add at least 3 headlines"),
  ASSET_GROUP_LONG_HEADLINES: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_LONG_HEADLINE_ASSET", "invalid_parameter", "Add at least 1 long headline"),
  ASSET_GROUP_DESCRIPTIONS: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_DESCRIPTION_ASSET", "invalid_parameter", "Add at least 2 descriptions"),
  ASSET_GROUP_SHORT_DESCRIPTION: e("ASSET_GROUP_ERROR", "SHORT_DESCRIPTION_REQUIRED", "invalid_parameter", "Add a description of 60 characters or fewer"),
  ASSET_GROUP_SHORT_HEADLINE: e("ASSET_GROUP_ERROR", "HEADLINE_REQUIRED", "invalid_parameter", "Add a headline of 15 characters or fewer", false),
  ASSET_GROUP_BUSINESS_NAME: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_BUSINESS_NAME_ASSET", "invalid_parameter", "Add a business name"),
  ASSET_GROUP_MARKETING_IMAGE: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_MARKETING_IMAGE_ASSET", "invalid_parameter", "Add at least 1 landscape image"),
  ASSET_GROUP_SQUARE_IMAGE: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_SQUARE_MARKETING_IMAGE_ASSET", "invalid_parameter", "Add at least 1 square image"),
  ASSET_GROUP_LOGO: e("ASSET_GROUP_ERROR", "NOT_ENOUGH_LOGO_ASSET", "invalid_parameter", "Add at least 1 logo"),
  ASSET_GROUP_DUPLICATE_NAME: e("ASSET_GROUP_ERROR", "DUPLICATE_NAME", "duplicate", "An asset group with this name already exists in this campaign"),
  ASSET_GROUP_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "CAMPAIGN_LIMIT", "limit_exceeded", "Performance Max campaigns can have up to 100 asset groups"),
  SEARCH_THEME_LIMIT: e("RESOURCE_COUNT_LIMIT_EXCEEDED_ERROR", "LIMIT", "limit_exceeded", "You can add up to 50 search themes per asset group", false),
  LISTING_GROUP_INVALID_TREE: e("ASSET_GROUP_LISTING_GROUP_FILTER_ERROR", "TREE_WAS_INVALID_BEFORE_MUTATION", "invalid_parameter", "Listing group tree is invalid: every subdivision needs an \"Everything else\" unit"),
  LISTING_GROUP_DEPTH: e("ASSET_GROUP_LISTING_GROUP_FILTER_ERROR", "TREE_TOO_DEEP", "limit_exceeded", "Listing groups can be subdivided up to 7 levels"),
  LISTING_GROUP_DUPLICATE: e("ASSET_GROUP_LISTING_GROUP_FILTER_ERROR", "MULTIPLE_LISTING_DIMENSION_TYPES_PER_LEVEL", "invalid_parameter", "All listing groups under one subdivision must use the same dimension"),

  // --- audiences, conversions, experiments, recommendations
  USER_LIST_DUPLICATE_NAME: e("USER_LIST_ERROR", "NAME_ALREADY_USED", "duplicate", "A segment with this name already exists"),
  CUSTOMER_MATCH_NOT_ELIGIBLE: e("USER_LIST_ERROR", "ADVERTISER_NOT_ON_ALLOWLIST_FOR_USING_UPLOADED_DATA", "not_allowed", "Your account isn't eligible to use Customer Match yet"),
  CUSTOMER_DATA_TERMS: e("USER_LIST_ERROR", "ADVERTISER_TOS_NOT_ACCEPTED", "not_allowed", "Accept the Customer data terms to upload customer data"),
  MEMBERSHIP_DURATION: e("USER_LIST_ERROR", "INVALID_MEMBERSHIP_LIFE_SPAN", "invalid_parameter", "Membership duration must be between 1 and 540 days", false),
  CONVERSION_DUPLICATE_NAME: e("CONVERSION_ACTION_ERROR", "DUPLICATE_NAME", "duplicate", "A conversion action with this name already exists"),
  CONVERSION_WINDOW: e("RANGE_ERROR", "TOO_HIGH", "invalid_parameter", "Conversion window must be between {min} and {max} days"),
  CONVERSION_TAG_NOT_INSTALLED: e("CONVERSION_ACTION_ERROR", "TAG_NOT_INSTALLED", "not_allowed", "Install the Google tag on your website first", false),
  EXPERIMENT_DUPLICATE_NAME: e("EXPERIMENT_ERROR", "DUPLICATE_EXPERIMENT_NAME", "duplicate", "An experiment with this name already exists"),
  EXPERIMENT_START_PAST: e("EXPERIMENT_ERROR", "START_DATE_BEFORE_TODAY", "invalid_parameter", "Start date can't be before today"),
  EXPERIMENT_END_BEFORE_START: e("EXPERIMENT_ERROR", "END_DATE_BEFORE_START_DATE", "invalid_parameter", "End date must be after start date"),
  EXPERIMENT_CAMPAIGN_IN_USE: e("EXPERIMENT_ERROR", "CANNOT_CREATE_EXPERIMENT_CAMPAIGN_WITH_SHARED_BUDGET", "not_allowed", "Campaigns with shared budgets can't be used in experiments"),
  EXPERIMENT_BAD_STATUS: e("EXPERIMENT_ERROR", "STATUS_TRANSITION_INVALID", "not_allowed", "This experiment can't be changed in its current status"),
  RECOMMENDATION_NOT_ACTIVE: e("RECOMMENDATION_ERROR", "RECOMMENDATION_INVALIDATED", "not_allowed", "This recommendation is no longer available"),
  LABEL_DUPLICATE_NAME: e("LABEL_ERROR", "DUPLICATE_NAME", "duplicate", "A label with this name already exists"),

  // --- merchant center
  MC_PRODUCT_INVALID: e("MERCHANT_CENTER", "INVALID_PRODUCT", "invalid_parameter", "Invalid value [{attribute}]", false),
  MC_OFFER_ID_DUPLICATE: e("MERCHANT_CENTER", "DUPLICATE_OFFER_ID", "duplicate", "An item with this ID already exists in this data source", false),
  MC_NOT_FOUND: e("MERCHANT_CENTER", "NOT_FOUND", "not_found", "Merchant Center account {id} not found", false),
  MC_REVIEW_COOLDOWN: e("MERCHANT_CENTER", "REVIEW_COOLDOWN", "not_allowed", "You can request another review after {date}", false),

  // --- billing
  BILLING_NO_PAYMENT_METHOD: e("BILLING_SETUP_ERROR", "PAYMENTS_ACCOUNT_INELIGIBLE", "not_allowed", "Add a payment method to publish your campaign", false, { title: "Billing setup required" }),
  BILLING_PREPAY_TOO_SMALL: e("BILLING_SETUP_ERROR", "INVALID_PAYMENT_AMOUNT", "invalid_parameter", "Enter a payment of at least $10.00", false),

  // --- transient
  TRANSIENT: e("INTERNAL_ERROR", "TRANSIENT_ERROR", "transient", "An internal error has occurred. Please retry your request.", true, { transient: true, title: "Something went wrong" }),
  QUOTA: e("QUOTA_ERROR", "RESOURCE_EXHAUSTED", "transient", "Too many requests. Retry in 30 seconds.", true, { transient: true }),
  CONCURRENT_MODIFICATION: e("DATABASE_ERROR", "CONCURRENT_MODIFICATION", "transient", "Multiple requests were attempting to modify the same resource at once. Retry the request.", true, { transient: true }),
} as const satisfies Record<string, GoogleErrorSpec>;

export type GoogleErrorKey = keyof typeof GOOGLE_ERRORS;

/** "BUDGET_ERROR.MONEY_AMOUNT_TOO_SMALL" style code for SimError.platformCode. */
export function platformCode(key: GoogleErrorKey): string {
  const s = GOOGLE_ERRORS[key];
  return `${s.category}.${s.code}`;
}

/** Fill `{placeholders}`. */
export function formatErrorMessage(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

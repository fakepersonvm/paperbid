// OWNER: meta-spec. Error message templates for Meta commands.
//
// Shape: { code, message, title?, field?, platformCode? } (core SimError).
// - `message` reads like Ads Manager's inline error / dialog copy. API actors (api, mcp, cli) see the
//   same text prefixed "(#<platformCode>) " the way the Marketing API formats errors; commands use
//   metaError() in model.ts which applies that prefix automatically based on ctx.actor.
// - platformCode: Meta Graph API error code. 100 = Invalid parameter, 2 = service unavailable,
//   17 / 80004 = rate limit, 200 = permissions, 190 = token. Subcodes here are simulated.
// Sources (verified 2026-11):
// - Graph API error handling https://developers.facebook.com/docs/graph-api/guides/error-handling
// - Marketing API error codes https://developers.facebook.com/docs/marketing-api/error-reference
// - Ads Manager copy observed in the product and Meta Business Help Center articles cited in the
//   other spec files (budgets, special ad categories, review).

export interface MetaErrorTemplate {
  code: string;
  title: string;
  message: string;
  platformCode: number;
}

const e = (code: string, title: string, message: string, platformCode = 100): MetaErrorTemplate => ({ code, title, message, platformCode });

export const META_ERRORS = {
  // Generic
  invalidParameter: e("invalid_parameter", "Invalid parameter", "Invalid parameter"),
  notFound: e("not_found", "Object not found", "Unsupported get request. Object with ID '{id}' does not exist, cannot be loaded due to missing permissions, or does not support this operation."),
  deleted: e("deleted", "This object was deleted", "This {level} has been deleted and can't be edited."),
  archived: e("archived", "This object was archived", "This {level} has been archived. Archived {level}s can't be edited."),
  permission: e("permission_denied", "Permissions error", "You don't have permission to perform this action on this ad account.", 200),
  rateLimit: e("rate_limited", "Too many calls", "There have been too many calls to this ad account. Wait a bit and try again.", 80004),
  serviceUnavailable: e("transient", "Something went wrong", "Service temporarily unavailable", 2),
  wrongAccount: e("invalid_parameter", "Invalid parameter", "The {kind} doesn't belong to this ad account."),
  wrongPlatform: e("invalid_parameter", "Invalid parameter", "Ad account {id} is not a Meta ad account."),

  // Account / billing
  accountDisabled: e("account_disabled", "Ad account disabled", "Your ad account is disabled. You can't create or edit ads while it's disabled."),
  accountUnsettled: e("account_unsettled", "Payment required", "Your ad account has an outstanding balance. Pay your balance to keep running ads."),
  noPaymentMethod: e("no_payment_method", "Add a payment method", "Add a payment method to your ad account before you publish your ads."),
  spendingLimitTooLow: e("invalid_parameter", "Spending limit too low", "Your account spending limit must be at least {min} and can't be lower than the amount you've already spent."),

  // Names
  nameRequired: e("invalid_parameter", "Name required", "Please enter {a:level} name."),
  nameTooLong: e("invalid_parameter", "Name too long", "{Level} names can't be longer than {max} characters."),

  // Campaign
  objectiveRequired: e("invalid_parameter", "Choose an objective", "Choose a campaign objective to continue."),
  objectiveImmutable: e("invalid_parameter", "Objective can't be changed", "You can't change the objective of a published campaign. Create a new campaign or duplicate this one instead."),
  specialAdCountryRequired: e("invalid_parameter", "Select a country", "Select the country where your ads will run for this special ad category."),
  specialAdCategoryImmutable: e("invalid_parameter", "Special ad category can't be changed", "Special ad categories can't be changed after a campaign is published."),
  cboBudgetRequired: e("invalid_parameter", "Enter a budget", "Enter a campaign budget to use Advantage+ campaign budget."),
  adSetBudgetWithCbo: e("invalid_parameter", "Budget is set at the campaign level", "Ad set budgets can't be used when Advantage+ campaign budget is on."),
  adSetBudgetRequired: e("invalid_parameter", "Enter a budget", "Enter a daily or lifetime budget for your ad set."),
  budgetTypeMismatch: e("invalid_parameter", "Budget type can't be changed", "You can't switch between a daily and lifetime budget after the {level} has been published."),

  // Budget and bidding
  budgetTooLow: e("budget_too_low", "Budget too low", "Your daily budget must be at least {min}.", 100),
  lifetimeBudgetTooLow: e("budget_too_low", "Budget too low", "Your lifetime budget must be at least {min} for the number of days your ad set is scheduled to run."),
  budgetBelowSpent: e("invalid_parameter", "Budget too low", "Your budget can't be lower than the amount already spent ({spent})."),
  lifetimeNeedsEndDate: e("invalid_parameter", "End date required", "An end date is required for ad sets and campaigns with a lifetime budget."),
  endBeforeStart: e("invalid_parameter", "Invalid schedule", "The end date you've selected is before the start date. Choose an end date that's after the start date."),
  endInPast: e("invalid_parameter", "Invalid schedule", "The end date you've selected is in the past."),
  bidAmountRequired: e("invalid_parameter", "Enter an amount", "Enter a {label} to use this bid strategy."),
  roasOutOfRange: e("invalid_parameter", "Invalid ROAS goal", "Enter a ROAS goal between 0.01 and 1,000."),
  bidStrategyNotAllowed: e("invalid_parameter", "Bid strategy unavailable", "{strategy} isn't available for the performance goal you selected."),
  roasNeedsValue: e("invalid_parameter", "ROAS goal unavailable", 'ROAS goal is only available when your performance goal is "Maximize value of conversions."'),
  daypartingNeedsLifetime: e("invalid_parameter", "Ad scheduling unavailable", "You can only schedule ads to run at certain times of day when you use a lifetime budget."),
  budgetScheduleOverlap: e("invalid_parameter", "Overlapping schedule", "Scheduled budget periods can't overlap."),
  spendLimitsExceedBudget: e("invalid_parameter", "Spend limits too high", "The total of your ad set minimum spend limits can't be more than your campaign budget."),

  // Ad set setup
  goalNotAllowed: e("invalid_parameter", "Performance goal unavailable", "This performance goal isn't available for the objective and conversion location you selected."),
  conversionLocationNotAllowed: e("invalid_parameter", "Conversion location unavailable", "This conversion location isn't available for your campaign objective."),
  datasetRequired: e("invalid_parameter", "Select a dataset", "Select a dataset to track conversions on your website."),
  conversionEventRequired: e("invalid_parameter", "Select a conversion event", "Choose a conversion event for your ad set to optimize for."),
  pageRequired: e("invalid_parameter", "Select a Page", "Select a Facebook Page to run your ads."),
  appRequired: e("invalid_parameter", "Select an app", "Select the app you want to promote."),
  catalogRequired: e("invalid_parameter", "Select a catalog", "Select a catalog to use Advantage+ catalog ads."),
  productSetRequired: e("invalid_parameter", "Select a product set", "Choose a product set to show items from your catalog."),
  locationRequired: e("invalid_parameter", "Add a location", "Add at least one location to your audience."),
  ageRange: e("invalid_parameter", "Invalid age", "Minimum age must be between 18 and 65, and can't be higher than the maximum age."),
  advantageAgeMin: e("invalid_parameter", "Invalid age", "With Advantage+ audience, you can set a minimum age control of up to 25."),
  audienceTooNarrow: e("audience_too_narrow", "Audience too narrow", "Your audience is too narrow. Broaden your targeting to reach more people."),
  detailedExclusionsRemoved: e("invalid_parameter", "Exclusions unavailable", "Detailed targeting exclusions are no longer available. Use custom audience exclusions instead."),
  customAudienceNotReady: e("invalid_parameter", "Audience not ready", "The audience '{name}' is too small or still being populated and can't be used yet."),
  lookalikeInSpecialCategory: e("invalid_parameter", "Lookalikes unavailable", "Lookalike audiences aren't available for ads in a special ad category."),
  placementsRequired: e("invalid_parameter", "Select placements", "Select at least one placement."),
  placementFormatMismatch: e("invalid_parameter", "Placement unavailable", "{placement} doesn't support the format of one or more of your ads."),
  tooManyAdSets: e("limit_reached", "Limit reached", "You've reached the maximum number of ad sets for this campaign."),
  beneficiaryRequired: e("invalid_parameter", "Beneficiary and payer required", "Enter the beneficiary and payer for ad sets that reach people in the European Union."),

  // Ads / creative
  identityRequired: e("invalid_parameter", "Select a Facebook Page", "Your ad must be associated with a Facebook Page."),
  mediaRequired: e("invalid_parameter", "Add media", "Your ad needs an image or video."),
  carouselCards: e("invalid_parameter", "Add more cards", "Carousel ads need between 2 and 10 cards."),
  flexibleMedia: e("invalid_parameter", "Too much media", "Flexible ads can have up to 10 images and videos."),
  textTooLong: e("invalid_parameter", "Text too long", "{field} can't be longer than {max} characters."),
  tooManyTextOptions: e("invalid_parameter", "Too many options", "You can add up to {max} {field} options."),
  urlRequired: e("invalid_parameter", "Enter a website URL", "Enter the website URL people will go to when they click your ad."),
  urlInvalid: e("invalid_parameter", "Invalid URL", "Enter a valid URL, like https://www.example.com."),
  leadFormRequired: e("invalid_parameter", "Select an instant form", "Create or select an instant form for your ad."),
  ctaNotAllowed: e("invalid_parameter", "Call to action unavailable", "The call to action '{cta}' isn't available for this destination."),
  tooManyAds: e("limit_reached", "Ad limit reached", "You can't have more than 50 ads in an ad set. Archive or delete ads to add more."),
  mediaNotFound: e("not_found", "Media not found", "We couldn't find this image or video in your media library."),
  mediaTooLarge: e("invalid_parameter", "File too large", "Images can be up to 30 MB. Simulated uploads must be smaller than 200 KB."),
  imageTooSmall: e("invalid_parameter", "Image too small", "Your image must be at least 600 pixels wide."),
  videoProcessing: e("invalid_parameter", "Video still processing", "Your video is still processing. Try again when it's ready."),
  postNotFound: e("not_found", "Post unavailable", "The post you selected is no longer available."),
  appealNotAllowed: e("invalid_parameter", "Can't request review", "You can only request another review for rejected ads."),

  // Drafts / publish
  nothingToPublish: e("invalid_parameter", "Nothing to publish", "There are no drafts to publish."),
  publishBlocked: e("publish_blocked", "Fix errors before publishing", "{count} {noun} need your attention before you can publish."),
  parentNotPublished: e("invalid_parameter", "Publish the campaign first", "You need to publish the {parent} before you can publish this {level}."),

  // Audiences
  audienceTooSmall: e("invalid_parameter", "Audience too small", "Your audience must have at least 100 people."),
  lookalikeSourceTooSmall: e("invalid_parameter", "Source too small", "Your source audience must contain at least 100 people from a single country."),
  retentionTooLong: e("invalid_parameter", "Invalid retention", "Retention can be up to {max} days for this source."),
  audienceLimit: e("limit_reached", "Audience limit reached", "You've reached the limit of 500 custom audiences for this ad account."),
  audienceInUse: e("invalid_parameter", "Audience in use", "This audience is being used in active ad sets. Remove it from those ad sets before deleting it."),
  termsRequired: e("invalid_parameter", "Accept the terms", "Accept the Custom Audience terms to continue."),

  // Events Manager
  datasetNotConnected: e("invalid_parameter", "Dataset not connected", "This dataset isn't connected to the ad account. Connect it in Events Manager or Business settings."),
  customConversionLimit: e("limit_reached", "Limit reached", "You can create up to 100 custom conversions per ad account."),
  domainInvalid: e("invalid_parameter", "Invalid domain", "Enter a valid domain, like example.com."),

  // Catalog
  productInvalid: e("invalid_parameter", "Item has errors", "Item '{id}' is missing required fields: {fields}."),
  catalogEmpty: e("invalid_parameter", "Catalog is empty", "Your catalog doesn't have any items. Add items before creating catalog ads."),

  // Lead forms
  formQuestionsRequired: e("invalid_parameter", "Add questions", "Add at least one question to your form."),
  privacyPolicyRequired: e("invalid_parameter", "Add a privacy policy", "Add a link to your privacy policy."),
  formPublishedImmutable: e("invalid_parameter", "Form can't be edited", "Published forms can't be edited. Duplicate the form to make changes."),

  // Experiments / rules
  experimentNeedsCells: e("invalid_parameter", "Add test versions", "A/B tests need at least 2 versions and can have up to 5."),
  experimentDuration: e("invalid_parameter", "Invalid duration", "Tests must run for at least 1 day and no longer than 30 days."),
  experimentEntityInUse: e("invalid_parameter", "Already in a test", "One or more of the selected campaigns or ad sets is already part of a test."),
  ruleConditionsRequired: e("invalid_parameter", "Add conditions", "Add at least one condition to your rule."),
} as const satisfies Record<string, MetaErrorTemplate>;

export type MetaErrorKey = keyof typeof META_ERRORS;

// OWNER: policy-chaos team. Types for the enforcement ledger stored at `state.chaos.policy`.
import type { Platform } from "../core/types.ts";
import type { ISODateTime } from "../core/time.ts";
import type { PolicyFinding, ReviewResolution } from "./types.ts";

export type AccountEnforcementStatus =
  | "good_standing"
  | "warning" // Meta: ads rejected recently; Google: policy warning issued
  | "at_risk" // Meta: "Your ad account is at risk of being restricted"
  | "on_hold" // Google: strike account hold (3 or 7 days)
  | "restricted" // Meta: ad account restricted from advertising (disabled)
  | "suspended"; // Google: account suspended

export interface PolicyViolationRecord {
  reviewId: string;
  platform: Platform;
  policyId: string;
  policyName: string;
  at: ISODateTime;
  enforcement: PolicyFinding["enforcement"];
  falsePositive: boolean;
  overturned: boolean;
  /** Google: this was the policy's one-time warning (doesn't count as a strike). */
  warning?: boolean;
  ref?: { kind: string; id: string };
}

export interface AccountReviewRecord {
  requestedAt: ISODateTime;
  resolveAt: ISODateTime;
  /** Pre-rolled outcome (deterministic); revealed at resolveAt. */
  willReinstate: boolean;
  status: "pending" | "reinstated" | "upheld";
}

export interface AccountPolicyRecord {
  accountId: string;
  platform: Platform;
  status: AccountEnforcementStatus;
  violations: PolicyViolationRecord[];
  /** Google strikes currently counted (0-3). */
  strikes: number;
  /** Google account hold end (minimum hold; it also needs the strike acknowledged). */
  holdUntil?: ISODateTime;
  /** Google: the current strike has been acknowledged (required to lift a hold). */
  strikeAcknowledged?: boolean;
  /** When restricted/suspended, the policy that caused it. */
  reason?: string;
  /** True when the engine disabled AdAccount.status (so a reinstatement re-enables it). */
  disabledByPolicy?: boolean;
  /** Policy ids that already received a Google warning (first strike-eligible violation). */
  warnedPolicies: string[];
  review?: AccountReviewRecord;
  /** Number of denied account reviews (Meta allows one; Google a few). */
  reviewsDenied: number;
  updatedAt: ISODateTime;
}

export interface AppealRecord {
  id: string;
  platform: Platform;
  accountId: string;
  reviewId: string;
  ref?: { kind: string; id: string };
  submittedAt: ISODateTime;
  resolveAt: ISODateTime;
  status: "pending" | "resolved";
  /** Pre-rolled resolution (deterministic); apply it once status is "resolved". */
  resolution: ReviewResolution;
  /** Set by takeResolvedAppeals() once the platform has applied the result. */
  consumed: boolean;
}

export interface PolicyLedger {
  accounts: Record<string, AccountPolicyRecord>;
  appeals: AppealRecord[];
}

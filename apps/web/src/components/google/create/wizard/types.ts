// Shared props for new-campaign wizard steps. OWNER: google ui-create.
import type { GoogleContext } from "../hooks";
import type { DraftIssue, WizardDraft } from "../lib/wizard";

export interface StepProps {
  d: WizardDraft;
  set(patch: Partial<WizardDraft>): void;
  ctx: GoogleContext;
  issues: DraftIssue[];
}

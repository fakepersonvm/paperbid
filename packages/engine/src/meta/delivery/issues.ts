// OWNER: meta delivery team. Delivery-owned issues on entities (Delivery column tooltip / Actions).
// Each team only adds/removes issues with its own `source`; delivery uses "delivery" (and "review"
// for ad review outcomes, which delivery reveals).

import type { MetaIssue } from "../types.ts";

type WithIssues = { issues: MetaIssue[] };

/** Add or replace a delivery issue by code (keeps createdAt when the issue already exists). */
export function setIssue(entity: WithIssues, issue: MetaIssue) {
  const i = entity.issues.findIndex((x) => x.code === issue.code && x.source === issue.source);
  if (i >= 0) {
    const prev = entity.issues[i]!;
    if (prev.message === issue.message && prev.severity === issue.severity && JSON.stringify(prev.fix) === JSON.stringify(issue.fix)) return;
    entity.issues[i] = { ...issue, createdAt: prev.createdAt };
  } else entity.issues.push(issue);
}

export function clearIssue(entity: WithIssues, code: string, source: MetaIssue["source"] = "delivery") {
  if (!entity.issues.some((x) => x.code === code && x.source === source)) return;
  entity.issues = entity.issues.filter((x) => !(x.code === code && x.source === source));
}

export function hasIssue(entity: WithIssues, code: string, source: MetaIssue["source"] = "delivery") {
  return entity.issues.some((x) => x.code === code && x.source === source);
}

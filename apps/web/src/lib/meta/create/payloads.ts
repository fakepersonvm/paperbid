// OWNER: meta ui-create. Payload hygiene for draft saves (pure, unit-tested in flow.test.ts).
import { CREATIVE_ENHANCEMENTS, type MetaLevel } from "./engine.ts";

/** The commands' zod schemas use enum-keyed records for creative.enhancements and
 * creative.placementCustomizations, which zod 4 treats as exhaustive. Send every enhancement key
 * (false when off) and omit an empty placementCustomizations map so partial creatives validate. */
export function sanitizeChanges(level: MetaLevel, changes: Record<string, unknown>): Record<string, unknown> {
  if (level !== "ad" || !changes.creative || typeof changes.creative !== "object") return changes;
  const cr = { ...(changes.creative as Record<string, unknown>) };
  const enh = (cr.enhancements ?? {}) as Record<string, boolean | undefined>;
  cr.enhancements = Object.fromEntries(CREATIVE_ENHANCEMENTS.map((e) => [e.id, !!enh[e.id]]));
  const pc = cr.placementCustomizations as Record<string, unknown> | undefined;
  if (!pc || Object.keys(pc).length === 0) delete cr.placementCustomizations;
  return { ...changes, creative: cr };
}

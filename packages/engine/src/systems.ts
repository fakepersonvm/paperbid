// OWNER: foundation. Order matters: ticks run in this order every simulated hour.
import type { SimSystem } from "./core/types.ts";
import { workspaceSystem } from "./core/workspace.ts";
import { marketSystem } from "./market/index.ts";
import { chaosSystem } from "./chaos/index.ts";
import { metaSystem } from "./meta/index.ts";
import { googleSystem } from "./google/index.ts";
import { scenariosSystem } from "./scenarios/index.ts";

export const SYSTEMS: SimSystem[] = [
  workspaceSystem,
  marketSystem,
  chaosSystem,
  metaSystem,
  googleSystem,
  scenariosSystem,
];

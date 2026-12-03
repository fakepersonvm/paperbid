// OWNER: scenarios team. Full seed sweep, shard 2 of 8 (npm run test:sweep). See sweep.ts.
import { FULL_SWEEP_SEEDS, sweep } from "./sweep.ts";

sweep(FULL_SWEEP_SEEDS, [1, 8]);

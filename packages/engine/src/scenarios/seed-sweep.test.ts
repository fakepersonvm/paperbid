// OWNER: scenarios team. Fast seed sweep (5 seeds, every scenario) in `npm test`. The full 30-seed sweep is
// `npm run test:sweep` (packages/engine/src/scenarios/sweep). See sweep/sweep.ts.
import { SWEEP_SEEDS, sweep } from "./sweep/sweep.ts";

export { SWEEP_SEEDS };

sweep(SWEEP_SEEDS);

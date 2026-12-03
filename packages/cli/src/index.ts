// @paperbid/cli public API (used by tests and the bin wrapper).
export { buildProgram, main, defaultIO, CLI_VERSION, type CliIO } from "./program.ts";
export { buildPayload, parseAdvanceArg, CliError } from "./args.ts";
export { planServe, findMonorepoRoot } from "./serve.ts";

// Process entry: run the CLI with process.argv and exit with its code.
import { main } from "./program.ts";

const code = await main(process.argv.slice(2));
// Long-running commands (serve, mcp) never resolve; everything else exits here.
process.exitCode = code;

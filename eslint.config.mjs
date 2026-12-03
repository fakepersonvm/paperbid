// Root ESLint config: lints the TypeScript packages (engine, store, cli, mcp) and, scoped to
// apps/web, reuses the web app's own Next.js config, so `npx eslint <any file>` from the repo root
// and `npm run lint` (inside apps/web) agree.
//   npm run lint            web app + every package
//   npx eslint packages     packages only
import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import webConfig from "./apps/web/eslint.config.mjs";

export default defineConfig([
  globalIgnores(["**/node_modules/**", "**/dist/**", "**/.next/**", "**/.next-local/**", "**/.next-npm/**", "**/.next-dev/**", "packages/cli/publish/**", "**/coverage/**", "tests/e2e/test-results/**", "playwright-report/**"]),
  {
    files: ["packages/**/*.{ts,mts,js,mjs}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { console: "readonly", process: "readonly", structuredClone: "readonly", setTimeout: "readonly", clearTimeout: "readonly", URL: "readonly", Buffer: "readonly", TextEncoder: "readonly", TextDecoder: "readonly", AbortController: "readonly", fetch: "readonly", Response: "readonly", Request: "readonly", Headers: "readonly" },
    },
    rules: {
      // Engine contract (docs/ARCHITECTURE.md): erasable syntax only, type-only imports marked.
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports", fixStyle: "inline-type-imports", disallowTypeAnnotations: false }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      // Tests and catalog plumbing use `any` deliberately in places; keep it visible, not fatal.
      "@typescript-eslint/no-explicit-any": "warn",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    // Determinism (docs/ARCHITECTURE.md principle 4): the engine uses ctx.rng / ctx.now only.
    files: ["packages/engine/src/**/*.ts"],
    ignores: ["packages/engine/src/**/*.test.ts", "packages/engine/src/demo.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Use ctx.rng (deterministic) in the engine." },
        { object: "Date", property: "now", message: "Use ctx.now / state.now (sim time) in the engine." },
      ],
    },
  },
  {
    basePath: "apps/web",
    extends: [webConfig],
  },
  {
    // eslint-config-next resolves the app from the working directory; point it at apps/web.
    files: ["apps/web/**"],
    settings: { next: { rootDir: "apps/web/" } },
  },
]);

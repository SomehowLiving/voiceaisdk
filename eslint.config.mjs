import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    ".cloudflare/**",
    "build/**",
    "next-env.d.ts",
    // The SDK package has its own TypeScript config and tests.
    "packages/**",
  ]),
]);

export default eslintConfig;

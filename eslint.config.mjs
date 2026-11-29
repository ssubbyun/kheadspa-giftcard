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
    "build/**",
    "next-env.d.ts",
    // Firebase & Agent artifacts:
    ".firebase-public/**",
    ".firebase/**",
    "functions/lib/**",
    "functions/node_modules/**",
    ".agents/reports/**",
    ".agents/skills/clone-any-website/**",
    "main-site/**",
    "voice-bridge/**",
    "mobile-pos/**",
  ]),
]);

export default eslintConfig;

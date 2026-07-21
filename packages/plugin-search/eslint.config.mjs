import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Flat ESLint config for @floatboat/nexus-plugin-search.
 *
 * Implements the engineering-hygiene guardrail from the product strategy report
 * (N7: eslint + prettier, "59 any 入 CI"). `no-explicit-any` is enforced as an
 * error so no new `any` escapes can be merged — the package currently has zero.
 *
 * Uses typescript-eslint's `recommended` (not `recommendedTypeChecked`) so no
 * tsconfig project resolution is required; strict typing is already guaranteed
 * by `tsconfig.base.json` (`strict: true`) and `tsc --noEmit` in CI.
 */
export default tseslint.config(
  {
    ignores: ["dist/**", "node_modules/**", "coverage/**"]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module"
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }
      ],
      "@typescript-eslint/no-empty-object-type": "off"
    }
  }
);

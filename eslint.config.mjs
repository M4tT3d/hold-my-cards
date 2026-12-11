import pluginRouter from "@tanstack/eslint-plugin-router";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...pluginRouter.configs["flat/react-recommended"],
  {
    files: ["**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    extends: [tseslint.configs.recommended],
    // languageOptions: {
    //   globals: {
    //     ...globals.browser,
    //     ...globals.node,
    //     __DEV__: "readonly",
    //     __dirname: "readonly",
    //     __filename: "readonly",
    //   },
    // },
  },
  eslintConfigPrettier,
  {
    ignores: ["routeTree.gen.ts", "prettier.config.mjs", "eslint.config.mjs"],
  },
]);

// Flat ESLint config (ESLint v9+). Run: npm install && npm run lint
// Lints the estimator core. view.mjs runs in the browser (DOM + Chart global);
// the CLI scripts run in Node. We declare the right globals for each.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/**", "vendor/**", "dist/**"] },

  js.configs.recommended,

  {
    // CLI / model code (Node)
    files: ["estimator/**/*.mjs"],
    ignores: ["estimator/view.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      "no-unused-vars": "warn",
    },
  },

  {
    // Browser animation engine (DOM + Chart.js global)
    files: ["estimator/view.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser, Chart: "readonly" },
    },
    rules: {
      "no-unused-vars": "warn",
    },
  },
];

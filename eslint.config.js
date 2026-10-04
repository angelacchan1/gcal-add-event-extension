const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["node_modules/", "*.zip"] },
  js.configs.recommended,
  {
    // Extension code: runs in the browser with Chrome extension APIs.
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
        ...globals.webextensions,
        module: "readonly",
        require: "readonly",
      },
    },
    rules: {
      eqeqeq: ["error", "always"],
      "no-var": "error",
      "prefer-const": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-implicit-globals": "error",
    },
  },
  {
    // The service worker has its own isolated global scope, so top-level declarations are fine there.
    files: ["src/background.js"],
    rules: { "no-implicit-globals": "off" },
  },
  {
    // Tests and tooling: Node.js.
    files: ["tests/**/*.js", "eslint.config.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "commonjs", globals: globals.node },
  },
];

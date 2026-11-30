const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  // site/assets/parser is a generated copy of src/lib (scripts/sync-site-parser.js), checked as src/lib.
  {
    ignores: [
      "node_modules/",
      "vendor/",
      "site/downloads/",
      "site/assets/parser/",
      "test-results/",
      "design_handoff/",
      "playwright-report/",
      "*.zip",
    ],
  },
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
    // The OCR page uses the bundled Tesseract.js, loaded by a <script> tag before it.
    files: ["src/offscreen/ocr.js"],
    languageOptions: { globals: { Tesseract: "readonly" } },
  },
  {
    // The landing site: a plain browser script.
    files: ["site/**/*.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "script", globals: globals.browser },
  },
  {
    // The usage server: a Cloudflare Worker (an ES module with web-standard globals).
    files: ["server/**/*.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "module", globals: globals.serviceworker },
    rules: { eqeqeq: ["error", "always"], "prefer-const": "error" },
  },
  {
    // Tests and tooling: Node.js.
    files: ["tests/**/*.js", "scripts/**/*.js", "eslint.config.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "commonjs", globals: globals.node },
  },
  {
    // Playwright callbacks execute in the browser; their fixtures run in Node.
    files: ["tests/e2e/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];

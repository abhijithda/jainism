// eslint.config.js — The project's lint rules (`npm run lint`). Kept small on purpose: it catches real mistakes
// (unused code, empty catch blocks, accidental globals, loose equality) rather than arguing about style.
// Formatting is covered by .editorconfig.

const js = require('@eslint/js');
const globals = require('globals');

const rules = {
    'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', varsIgnorePattern: '^_' }],
    'no-empty': ['error', { allowEmptyCatch: false }],   // a catch needs a comment or a real handler: say why it is safe to ignore
    eqeqeq: ['error', 'always', { null: 'ignore' }],
    'prefer-const': 'error',
    'no-var': 'error',
    'no-shadow': ['error', { builtinGlobals: false, hoist: 'functions' }],
    'no-implicit-globals': 'error',
    'no-throw-literal': 'error',
};

module.exports = [
    { ignores: ['node_modules/**', 'coverage/**', 'images/**', 'assets/**', 'test-results/**', 'playwright-report/**'] },
    js.configs.recommended,

    // The site: native ES modules in the browser.
    { files: ['src/**/*.js'], languageOptions: { sourceType: 'module', globals: { ...globals.browser } }, rules },
    // A few modules also expose a CommonJS shim so Jest can require() them.
    { files: ['src/**/*.js'], languageOptions: { globals: { module: 'readonly' } } },

    // The service worker.
    { files: ['sw.js'], languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } }, rules: { ...rules, 'no-implicit-globals': 'off' } },   // a service worker is a classic script: its top-level names are its own scope

    // Node scripts and config files. (Short local names like `main` repeat across a CLI's functions, so no-shadow is off here.)
    { files: ['scripts/**/*.js', '*.config.js', 'babel.config.js'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.es2022, ...globals.browser } }, rules: { ...rules, 'no-shadow': 'off' } },   // browser globals: some scripts run code inside a page (Playwright)
    // The Cloudflare Worker is an ES module.
    { files: ['proxy/worker.js'], languageOptions: { sourceType: 'module', globals: { ...globals.serviceworker, ...globals.es2022 } }, rules },
    { files: ['proxy/*.test.js'], languageOptions: { sourceType: 'commonjs' } },

    // Tests (Jest) and end-to-end tests (Playwright). Most are CommonJS; the ones next to the ES modules in src/ may use import.
    { files: ['**/*.test.js', 'test/**/*.js'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.jest, ...globals.browser } }, rules: { ...rules, 'no-shadow': 'off' } },
    { files: ['src/**/*.test.js'], languageOptions: { sourceType: 'module' } },
];

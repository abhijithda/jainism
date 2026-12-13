#!/usr/bin/env node
// gen-shortcuts-doc.js — Writes docs/SHORTCUTS.md from the table in src/core/shortcuts.js.
//
//   npm run docs:shortcuts            writes the file
//   npm run docs:shortcuts -- --check exits 1 (and writes nothing) when the file is out of date
//
// The table is the only place a shortcut is described; the "?" list in the app and this file are generated from it.
// (The src module is an ES module for the browser; the CLI loads it with import(), Node 22, like study-report.js.)
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'SHORTCUTS.md');

async function main() {
    const { renderDocMarkdown, validateTable } = await import(pathToFileURL(path.join(ROOT, 'src', 'core', 'shortcuts.js')).href);
    const problems = validateTable();
    if (problems.length) {
        console.error('The shortcuts table has problems:\n- ' + problems.join('\n- '));
        process.exit(1);
    }
    const text = renderDocMarkdown();
    if (process.argv.includes('--check')) {
        const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
        if (current !== text) { console.error('docs/SHORTCUTS.md is out of date. Run: npm run docs:shortcuts'); process.exit(1); }
        console.log('docs/SHORTCUTS.md is up to date.');
        return;
    }
    fs.writeFileSync(OUT, text);
    console.log('Wrote docs/SHORTCUTS.md');
}

main().catch(err => { console.error(err); process.exit(1); });

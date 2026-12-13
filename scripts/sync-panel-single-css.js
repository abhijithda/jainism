#!/usr/bin/env node
// scripts/sync-panel-single-css.js — keeps the one-page layout beside a side panel in step with the phone layout.
//
// book-view.css has a phone block (`@media screen and (max-width: 700px) { ... }`) that lays the book out as ONE page.
// The Ask AI and Study panels need the same layout on a wide window when the open panel leaves too little room for two pages
// (core/panel-layout.js sets body.panel-single). CSS cannot reuse a media block under a class, so this script copies the phone
// block to the end of the file with `body.panel-single` in place of `body`, replacing the previous copy.
//
//   node scripts/sync-panel-single-css.js          rewrite the copy in src/views/book/book-view.css
//   node scripts/sync-panel-single-css.js --check  only check (exit 1 when the copy is out of date)
//
// Run it after changing the phone block. src/views/book/book-view-panel-css.test.js fails when the copy is stale.

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'src', 'views', 'book', 'book-view.css');
const PHONE = '@media screen and (max-width: 700px) {';
const DYNAMIC = 'body:not([data-paper-size="a4"]):not([data-paper-size="a3"])';
const MARK = '/* \u2500\u2500 One page beside a side panel';
const HEADER = `${MARK} \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
   When a side panel (Ask AI or Study) is open and leaves too little room for two pages, Dynamic paper size shows ONE page, laid
   out exactly like the phone block above (core/panel-layout.js sets body.panel-single, book-view.js pagesPerSpread()
   shows one page for it). This block is that one, selector by selector, with \`body.panel-single\` in place of
   \`body\`: it is generated from it (node scripts/sync-panel-single-css.js) and a unit test
   (book-view-panel-css.test.js) fails if the two drift apart. A4 / A3 never get it: they keep the real-paper
   two-page spread. */`;

/** The text between the braces of the at-rule that starts at `open`. */
function bodyOf(css, open) {
    const start = css.indexOf(open);
    if (start < 0) throw new Error(`not found in book-view.css: ${open}`);
    let depth = 0;
    for (let i = start; i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) return css.slice(start + open.length, i);
    }
    throw new Error('unbalanced braces in book-view.css');
}

/** The css with the panel-single copy rebuilt from the phone block and placed at the end. */
function sync(css) {
    const cut = css.indexOf(MARK);
    const base = (cut >= 0 ? css.slice(0, cut) : css).replace(/\s+$/, '');
    const phone = bodyOf(base, PHONE);
    if (!phone.includes(DYNAMIC)) throw new Error('the phone block no longer has Dynamic-only selectors to copy');
    const mirrored = phone.split(DYNAMIC).join(DYNAMIC.replace('body:not', 'body.panel-single:not'));
    return `${base}\n\n${HEADER}\n@media screen {${mirrored}}\n`;
}

if (require.main === module) {
    const css = fs.readFileSync(FILE, 'utf8');
    const next = sync(css);
    if (process.argv.includes('--check')) {
        if (next !== css) { console.error('book-view.css: the panel-single copy is out of date; run node scripts/sync-panel-single-css.js'); process.exit(1); }
        console.log('book-view.css: the panel-single copy is up to date');
    } else {
        if (next === css) console.log('book-view.css: already up to date');
        else { fs.writeFileSync(FILE, next); console.log('book-view.css: panel-single copy rewritten'); }
    }
}

module.exports = { sync, bodyOf };

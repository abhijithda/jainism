// The phone layout (one page, @media max-width 700px) is repeated in book-view.css under `body.panel-single`, for the
// side panel (Ask AI or Study) beside the book. Two copies can drift apart, so this test rebuilds the second from the first and
// compares them: change the phone block and this fails until the copy is updated
// (node scripts/sync-panel-single-css.js rewrites it).
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, 'book-view.css'), 'utf8');
const PHONE = '@media screen and (max-width: 700px) {';
const MIRROR = '@media screen {';
const DYNAMIC = 'body:not([data-paper-size="a4"]):not([data-paper-size="a3"])';

/** The rules between the braces of the at-rule that starts at `open` (and runs to the end of the file or its closing brace). */
function bodyOf(open, from = 0) {
    const start = css.indexOf(open, from);
    expect(start).toBeGreaterThan(-1);
    let depth = 0;
    for (let i = start; i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) return css.slice(start + open.length, i);
    }
    throw new Error('unbalanced braces after ' + open);
}

test('the panel-single block is the phone block with body.panel-single in place of body', () => {
    const phone = bodyOf(PHONE);
    const mirror = bodyOf(MIRROR, css.indexOf('One page beside a side panel'));
    expect(phone).toContain(DYNAMIC);
    expect(mirror).toBe(phone.split(DYNAMIC).join(DYNAMIC.replace('body:not', 'body.panel-single:not')));
});

test('every rule in the panel-single block is for Dynamic paper size only (A4 / A3 never get one page)', () => {
    const mirror = bodyOf(MIRROR, css.indexOf('One page beside a side panel'));
    const selectors = mirror.split('\n').filter(l => /^\s*body\./.test(l));
    expect(selectors.length).toBeGreaterThan(10);
    selectors.forEach(l => expect(l).toMatch(/^\s*body\.panel-single:not\(\[data-paper-size="a4"\]\):not\(\[data-paper-size="a3"\]\)/));
});

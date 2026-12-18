/**
 * tokens.css is the single source of colour (see the note at its top). These tests keep it honest:
 *   - the two dark blocks are identical and light/dark define the same tokens,
 *   - dark never reaches print (it lives only inside @media screen),
 *   - every var(--token) the stylesheets read is defined somewhere,
 *   - the stylesheets don't grow new raw colours (a short, explained allowlist is the exception),
 *   - the main text/background pairs are readable (WCAG AA) in both themes.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..');
const read = f => fs.readFileSync(f, 'utf8');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

function cssFiles(dir = SRC, out = []) {
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) cssFiles(full, out);
        else if (name.endsWith('.css')) out.push(full);
    }
    return out;
}

function jsFiles(dir = SRC, out = []) {
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) jsFiles(full, out);
        else if (name.endsWith('.js') && !name.endsWith('.test.js')) out.push(full);
    }
    return out;
}

const TOKENS = stripComments(read(path.join(__dirname, 'tokens.css')));

/** Splits CSS text into its top-level blocks: [{ head, body }]. */
function topLevelBlocks(css) {
    const blocks = [];
    let depth = 0, start = 0, headEnd = 0;
    for (let i = 0; i < css.length; i++) {
        if (css[i] === '{') { if (depth === 0) headEnd = i; depth++; }
        else if (css[i] === '}') {
            depth--;
            if (depth === 0) { blocks.push({ head: css.slice(start, headEnd).trim(), body: css.slice(headEnd + 1, i) }); start = i + 1; }
        }
    }
    return blocks;
}

function declarations(body) {
    const vars = {};
    for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
    return vars;
}

const blocks = topLevelBlocks(TOKENS);
const rootBlock = blocks.find(b => b.head === ':root');
const screenBlock = blocks.find(b => b.head === '@media screen');
const light = declarations(rootBlock.body);
const explicitDark = topLevelBlocks(screenBlock.body).find(b => b.head === ':root[data-theme="dark"]');
const autoWrap = topLevelBlocks(screenBlock.body).find(b => b.head === '@media (prefers-color-scheme: dark)');
const autoDark = topLevelBlocks(autoWrap.body).find(b => b.head === ':root:not([data-theme="light"]):not([data-theme="dark"])');
const dark = declarations(explicitDark.body);
const darkAuto = declarations(autoDark.body);

describe('tokens.css structure', () => {
    test('has a light :root and one @media screen block, nothing else', () => {
        expect(blocks.map(b => b.head)).toEqual([':root', '@media screen']);
    });

    test('dark by choice and dark by device are the same set of values', () => {
        expect(darkAuto).toEqual(dark);
    });

    test('light and dark define exactly the same tokens', () => {
        expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    });

    test('dark values exist only inside @media screen, so print is always light', () => {
        expect(rootBlock.body).not.toMatch(/prefers-color-scheme|data-theme/);
        expect(TOKENS.indexOf('data-theme="dark"')).toBeGreaterThan(TOKENS.indexOf('@media screen'));
        expect(TOKENS.indexOf('prefers-color-scheme')).toBeGreaterThan(TOKENS.indexOf('@media screen'));
        expect(explicitDark.body).toMatch(/color-scheme:\s*dark/);
        expect(rootBlock.body).toMatch(/color-scheme:\s*light/);
    });

    test('an explicit Light choice is never overridden by a dark device', () => {
        expect(autoDark.head).toContain(':not([data-theme="light"])');
    });
});

describe('every token a stylesheet reads exists', () => {
    const defined = new Set();
    const used = new Map();
    // Custom properties that JavaScript sets on elements while the page runs (core/media.js and friends).
    for (const file of jsFiles()) {
        for (const m of read(file).matchAll(/setProperty\(\s*['"]--([a-z0-9-]+)['"]/g)) defined.add(m[1]);
    }
    for (const file of cssFiles()) {
        const css = stripComments(read(file));
        for (const m of css.matchAll(/(?<![\w-])--([a-z0-9-]+)\s*:/g)) defined.add(m[1]);
        for (const m of css.matchAll(/var\(\s*--([a-z0-9-]+)\s*(,)?/g)) {
            if (m[2]) continue; // has a fallback
            if (!used.has(m[1])) used.set(m[1], path.relative(SRC, file));
        }
    }
    test('no var(--x) points at something undefined', () => {
        const missing = [...used].filter(([name]) => !defined.has(name)).map(([name, file]) => `${name} (${file})`);
        expect(missing).toEqual([]);
    });
});

describe('no raw colours outside tokens.css', () => {
    // Colours that stay literal on purpose: widgets that are dark in both themes (the video modal, the keyboard
    // help chips, the image-placeholder box) and one-off accents. Anything else belongs in tokens.css.
    const ALLOWED = {
        'core/video-modal.css':   ['#111', '#000', '#9fd3ff'],
        'core/shortcuts.css':     ['#2b2118', '#4a3b2e', '#8a7660', '#e8c9a0'],
        'core/media.css':         ['#000', '#2b3a47', '#cfd8dc'],
    };
    for (const file of cssFiles()) {
        const rel = path.relative(SRC, file).split(path.sep).join('/');
        if (rel === 'core/tokens.css') continue;
        test(rel, () => {
            const found = [...new Set([...stripComments(read(file)).matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(m => m[0].toLowerCase()))];
            const extra = found.filter(c => !(ALLOWED[rel] || []).includes(c));
            expect(extra).toEqual([]);
        });
    }
});

describe('no raw colour names (white, black) outside tokens.css', () => {
    // The hex test above can't see these. Each one is deliberate:
    //  - the QR tile stays white in every theme so codes keep scanning; the toggle knob and the white text on the
    //    video overlay are white on a coloured or dark fill in both themes;
    //  - the print blocks force white paper and black ink, because print is always light.
    const ALLOWED = {
        'core/media.css':             ['color: white', 'background: white'],
        'header/header.css':          ['background-color: white'],
        'views/book/book-view.css':   ['background: white !important', 'background: white !important'],
        'views/scroll/scroll-view.css': ['color: black', 'border-color: black'],
    };
    const NOT_COLOURS = /^(font|content|transition|will|mask|-webkit-mask)/;   // mask-image uses black as an alpha stop
    for (const file of cssFiles()) {
        const rel = path.relative(SRC, file).split(path.sep).join('/');
        if (rel === 'core/tokens.css') continue;
        test(rel, () => {
            const css = stripComments(read(file));
            const found = [];
            for (const m of css.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]*)/g)) {
                const [, prop, value] = m;
                if (NOT_COLOURS.test(prop)) continue;
                if (/(?<![\w-])(white|black)(?![\w-])/.test(value.replace(/var\([^)]*\)/g, ''))) found.push(`${prop}: ${value.trim()}`);
            }
            expect(found.sort()).toEqual([...(ALLOWED[rel] || [])].sort());
        });
    }
});

// ── Contrast ─────────────────────────────────────────────────────────────────
function rgb(value) {
    let h = value.trim();
    const m = h.match(/^rgba?\(([^)]+)\)$/);
    let out;
    if (m) out = m[1].split(',').slice(0, 3).map(Number);
    else {
        h = h.replace('#', '');
        if (h.length === 3) h = h.split('').map(c => c + c).join('');
        if (h.length !== 6) throw new Error(`tokens.test.js reads #rgb and #rrggbb only, not "${value}"`);
        out = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
    }
    // A colour this helper can't read (a name, a percentage, a var()) must fail loudly, not give a wrong ratio.
    if (out.length !== 3 || out.some(Number.isNaN)) throw new Error(`tokens.test.js can't read the colour "${value}"`);
    return out;
}
const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [text token, background token]: text that people read, on the surface it is drawn on.
const PAIRS = [
    ['ink', 'page'], ['ink', 'surface'], ['ink', 'surface-soft'], ['ink', 'surface-sunk'],
    ['ink-2', 'surface'], ['ink-2', 'surface-soft'],
    ['muted', 'surface'], ['muted', 'page'], ['muted', 'surface-soft'],
    ['accent', 'surface'], ['accent', 'page'], ['accent-ink', 'accent-soft'], ['accent-ink', 'surface'],
    ['on-fill', 'accent-fill'], ['on-fill', 'accent-fill-hover'], ['on-fill', 'info-fill'],
    ['on-solid', 'solid'], ['on-solid', 'solid-hover'],
    ['link', 'surface'], ['link', 'info-soft'],
    ['warn-ink', 'warn-soft'], ['warn-ink', 'surface'],
    ['danger-ink', 'danger-soft'], ['danger-ink', 'surface'], ['danger', 'surface'],
    ['ink', 'mark'], ['ink', 'mark-strong'], ['ink', 'shloka'], ['ink', 'shloka-soft'], ['ink', 'paper-tint'],
    ['mantra-ink', 'mantra'], ['ink', 'mantra'],
    ['paper-ink', 'paper'], ['paper-ink', 'paper-2'], ['paper-muted', 'paper'], ['paper-muted', 'paper-2'], ['brand', 'paper'], ['brand', 'surface'],
    ['on-brand', 'brand-fill'],
];
for (const [name, set] of [['light', light], ['dark', dark]]) {
    describe(`contrast, ${name} theme (WCAG AA, 4.5:1)`, () => {
        test.each(PAIRS)('%s on %s', (fg, bg) => {
            expect(ratio(set[fg], set[bg])).toBeGreaterThanOrEqual(4.5);
        });
    });
}

const fs = require('fs');
const path = require('path');
const S = require('./shortcuts');
const { ESC_RANK } = require('./esc-layers');
const { createActions } = require('./shortcut-actions');
const { KNOWN_LANGS } = require('./langs');

const E = (o) => ({ handler: 'engine', needs: null, help: false, owner: null, group: 'Anywhere', label: 'x', action: 'x', context: 'page', ...o });

describe('the real table', () => {
    test('has no problems: no shared key where both are active, nothing the browser owns', () => {
        expect(S.validateTable()).toEqual([]);
    });

    test('every engine entry names an action that shortcut-actions.js really has', () => {
        const actions = createActions({ doc: document, openAsk() {}, openStudy() {}, closeStudy() {}, peekHeader() {}, openHelp() {}, toast() {} });
        for (const e of S.SHORTCUTS.filter(x => x.handler === 'engine')) {
            expect([e.id, typeof actions[e.action]]).toEqual([e.id, 'function']);
        }
    });

    test('every key the app already used is in it, so nothing new can collide with it', () => {
        const has = (keys, context) => S.SHORTCUTS.some(e => e.keys === keys && e.context === context);
        ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', '+', '-', '0'].forEach(k => expect([k, has(k, 'book')]).toEqual([k, true]));
        expect(has('Enter', 'page-box')).toBe(true);
        expect(has('Enter', 'ask-box')).toBe(true);
        ['ArrowUp', 'ArrowDown', 'Enter', 'Mod+Enter'].forEach(k => expect([k, has(k, 'search-box')]).toEqual([k, true]));
        ['ArrowLeft', 'ArrowRight', 'Home'].forEach(k => expect([k, has(k, 'resize-handle')]).toEqual([k, true]));
        expect(has('Tab', 'video-modal')).toBe(true);
        expect(has('Escape', 'always')).toBe(true);
        expect(has('Mod+Enter', 'study-answer')).toBe(true);
    });

    test('the keys that were agreed are there', () => {
        const keys = S.SHORTCUTS.filter(e => e.handler === 'engine').map(e => e.keys).sort();
        expect(keys).toEqual(['/', ',', '?', 'a', 'f', 's', 'g b', 'g h', 'g s', 'j', 'k', 'r', 't a c', 't a l', 't a o', 't l e n', 't l h i', 't l k n', 't q', 't r', 't s', 't t a', 't t d', 't t l', 't v'].sort());
    });

    test('a plain character is never used inside a text box; only modifier combinations and named keys are', () => {
        for (const e of S.SHORTCUTS) {
            if (S.CONTEXTS[e.context].typing) expect([e.id, S.isPlainCharacter(e.keys)]).toEqual([e.id, false]);
        }
    });

    test('docs/SHORTCUTS.md is generated from the table and is up to date (run: npm run docs:shortcuts)', () => {
        const file = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'SHORTCUTS.md'), 'utf8');
        expect(file).toBe(S.renderDocMarkdown());
    });

    test('the doc lists every entry and every rejected key', () => {
        const doc = S.renderDocMarkdown();
        S.SHORTCUTS.forEach(e => expect(doc).toContain(e.label));
        S.REJECTED_KEYS.forEach(r => expect(doc).toContain(r.keys));
        S.IGNORED_WHEN.forEach(t => expect(doc).toContain(t));
        S.ESC_ORDER.forEach(o => expect(doc).toContain(o.text));
    });

    test('ESC_ORDER names real ranks, in the order Esc closes things', () => {
        const ranks = S.ESC_ORDER.map(o => ESC_RANK[o.rank]);
        ranks.forEach((r, i) => expect([S.ESC_ORDER[i].rank, typeof r]).toEqual([S.ESC_ORDER[i].rank, 'number']));
        expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
        expect(S.ESC_ORDER).toHaveLength(Object.keys(ESC_RANK).length);
    });

    test('the "?" list is generated from the table: groups, shared rows and key chips', () => {
        const groups = S.helpRows({ ai: true, study: true });
        expect(groups.map(g => g.title)).toEqual(['Anywhere', 'Book view', 'Scroll view', 'While typing']);
        const rows = Object.fromEntries(groups.flatMap(g => g.rows).map(r => [r.id, r]));
        expect(rows.search.keys).toEqual([['/']]);
        expect(rows['ai-engine']).toMatchObject({ prefix: ['T', 'A'], keys: [['C'], ['L'], ['O']] });
        expect(rows['toggle-study'].keys).toEqual([['T', 'S']]);
        expect(rows.lang).toMatchObject({ prefix: ['T', 'L'], keys: [['KN'], ['EN'], ['HI']], label: 'Turn a language on or off' });
        expect(rows['card-jump']).toMatchObject({ prefix: null, keys: [['J'], ['K']] });
        expect(rows['card-read'].keys).toEqual([['R']]);
        expect(rows['pages-ends'].keys).toEqual([['Home'], ['End']]);
        expect(rows.go).toMatchObject({ prefix: ['G'], keys: [['H'], ['B'], ['S']], label: 'Go to Home, Book view or Scroll view' });
        expect(rows.zoom.keys).toEqual([['+'], ['−'], ['0']]);
        expect(rows['pages-arrows'].keys).toEqual([['←'], ['→']]);
        expect(rows['search-ask'].keys).toEqual([['Ctrl', 'Enter']]);
        expect(rows['study-submit'].keys).toEqual([['Ctrl', 'Enter']]);
    });

    test('a feature that is off greys its rows out in the list', () => {
        const rows = Object.fromEntries(S.helpRows({ ai: false, study: false }).flatMap(g => g.rows).map(r => [r.id, r]));
        expect(rows.ask).toMatchObject({ available: false, note: 'off in Settings' });
        expect(rows.study).toMatchObject({ available: false });
        expect(rows.search.available).toBe(true);
        expect(rows['toggle-study'].available).toBe(true);     // turning it on must always be possible
    });

    test('hints for tooltips come from the same table', () => {
        expect(S.hintFor('search')).toBe('/');
        expect(S.hintFor('ask')).toBe('A');
        expect(S.hintFor('fullscreen')).toBe('F');
        expect(S.hintFor('toggle-study')).toBe('T S');
        expect(S.hintFor('go-home')).toBe('G H');
        expect(S.hintFor('go-book')).toBe('G B');
        expect(S.hintFor('go-scroll')).toBe('G S');
        expect(S.hintFor('study-submit')).toBe('Ctrl+Enter');
        expect(S.hintFor('nothing')).toBe('');
    });
});

describe('validateTable catches mistakes', () => {
    const only = (table, re) => S.validateTable(table).filter(p => re.test(p));

    test('two entries with the same key in the same context', () => {
        expect(only([E({ id: 'a', keys: 'x' }), E({ id: 'b', keys: 'X' })], /both use/)).toHaveLength(1);
    });

    test('the same key in "page" and "book", which are active together', () => {
        expect(only([E({ id: 'a', keys: 'x', context: 'page' }), E({ id: 'b', keys: 'x', context: 'book' })], /both use/)).toHaveLength(1);
    });

    test('the same key in contexts that are never active together is fine', () => {
        expect(S.validateTable([E({ id: 'a', keys: 'Enter', context: 'ask-box', handler: 'component', owner: 'x.js' }), E({ id: 'b', keys: 'Enter', context: 'page-box', handler: 'component', owner: 'y.js' })])).toEqual([]);
    });

    test('"always" collides with everything', () => {
        expect(only([E({ id: 'a', keys: 'Escape', context: 'always', handler: 'esc-layers', owner: 'e.js' }), E({ id: 'b', keys: 'Escape', context: 'ask-box', handler: 'component', owner: 'x.js' })], /both use/)).toHaveLength(1);
    });

    test('a sequence whose start is also a key could never finish', () => {
        expect(only([E({ id: 'a', keys: 't' }), E({ id: 'b', keys: 't s' })], /could never finish/)).toHaveLength(1);
        expect(only([E({ id: 'a', keys: 't a' }), E({ id: 'b', keys: 't a c' })], /could never finish/)).toHaveLength(1);
    });

    test.each([
        ['Mod+T', 'new tab'], ['Mod+W', 'close tab'], ['Mod+[', 'Back on a Mac'], ['Mod+]', 'Forward'], ['Mod+0', 'browser zoom'],
        ['Mod++', 'browser zoom'], ['Mod+-', 'browser zoom'], ['Mod+F', 'find'], ['Mod+L', 'address bar'], ['Mod+Shift+T', 'reopen tab'],
        ['Alt+ArrowLeft', 'Back'], ['F5', 'reload'], ['F11', 'full screen'], ['F1', 'help'], ['Alt+s', 'access keys'], ['Mod+Alt+x', 'AltGr'],
    ])('%s is refused (%s)', (keys) => {
        expect(only([E({ id: 'a', keys, context: 'study-answer' })], /owns/).length).toBeGreaterThan(0);
    });

    test('Mod+Enter is allowed: the browser does not own it', () => {
        expect(S.validateTable([E({ id: 'a', keys: 'Mod+Enter', context: 'study-answer', handler: 'component', owner: 'x.js' })])).toEqual([]);
    });

    test('a plain character inside a text box is refused (it must reach the box)', () => {
        expect(only([E({ id: 'a', keys: 'x', context: 'search-box' })], /text box/)).toHaveLength(1);
        expect(only([E({ id: 'a', keys: 'Enter', context: 'search-box', handler: 'component', owner: 'x.js' })], /text box/)).toHaveLength(0);
    });

    test('a sequence cannot use modifiers', () => {
        expect(only([E({ id: 'a', keys: 'Mod+t s' })], /sequence cannot use modifiers/)).toHaveLength(1);
    });

    test('missing pieces are named', () => {
        expect(S.validateTable([E({ id: 'a', keys: 'x', action: undefined })]).join()).toMatch(/names no action/);
        expect(S.validateTable([E({ id: 'a', keys: 'x', context: 'nowhere' })]).join()).toMatch(/unknown context/);
        expect(S.validateTable([E({ id: 'a', keys: 'x', group: 'Nope' })]).join()).toMatch(/unknown group/);
        expect(S.validateTable([E({ id: 'a', keys: 'x', label: '' })]).join()).toMatch(/no label/);
        expect(S.validateTable([E({ id: 'a', keys: 'x', handler: 'component' })]).join()).toMatch(/does not say which file/);
        expect(S.validateTable([E({ id: 'a', keys: 'x' }), E({ id: 'a', keys: 'y' })]).join()).toMatch(/share the id/);
        expect(S.validateTable([E({ id: 'a', keys: 'x', needs: 'weather' })]).join()).toMatch(/unknown feature/);
    });
});

describe('reading keys', () => {
    const key = (k, extra = {}) => ({ key: k, code: '', ...extra });

    test('letters are case-insensitive; named keys stay as they are', () => {
        expect(S.eventToken(key('A'))).toBe('a');
        expect(S.eventToken(key('a'))).toBe('a');
        expect(S.eventToken(key('?'))).toBe('?');
        expect(S.eventToken(key('Enter'))).toBe('Enter');
    });

    test('on a Kannada layout a letter shortcut falls back to the physical key', () => {
        expect(S.eventToken(key('ಸ', { code: 'KeyS' }))).toBe('s');
        expect(S.eventToken(key('ಅ', { code: 'KeyA' }))).toBe('a');
        expect(S.eventToken(key('ಫ', { code: 'KeyF' }))).toBe('f');
    });

    test('the comma falls back to the Comma key; "/" and "?" never fall back (their place differs between layouts)', () => {
        expect(S.eventToken(key('ಂ', { code: 'Comma' }))).toBe(',');
        expect(S.eventToken(key('य', { code: 'Slash' }))).toBe('य');
    });

    test('a layout that already produces the Latin letter is taken at its word (AZERTY: the A key makes "q")', () => {
        expect(S.eventToken(key('q', { code: 'KeyA' }))).toBe('q');
    });

    test('no key, no token', () => {
        expect(S.eventToken({})).toBeNull();
        expect(S.eventToken(null)).toBeNull();
    });
});

describe('matching sequences', () => {
    const ctx = ['page'];

    test('a single key runs; a prefix waits; a wrong key matches nothing', () => {
        expect(S.matchToken('s', [], ctx)).toMatchObject({ kind: 'run', entry: { id: 'study' } });
        expect(S.matchToken('t', [], ctx)).toEqual({ kind: 'pending', pending: ['t'] });
        expect(S.matchToken('s', ['t'], ctx)).toMatchObject({ kind: 'run', entry: { id: 'toggle-study' } });
        expect(S.matchToken('x', ['t'], ctx)).toEqual({ kind: 'none' });
        expect(S.matchToken('z', [], ctx)).toEqual({ kind: 'none' });
    });

    test('T A waits for the choice, and C, L or O decide', () => {
        expect(S.matchToken('a', ['t'], ctx)).toEqual({ kind: 'pending', pending: ['t', 'a'] });
        expect(S.matchToken('c', ['t', 'a'], ctx).entry.id).toBe('ai-cloud');
        expect(S.matchToken('l', ['t', 'a'], ctx).entry.id).toBe('ai-local');
        expect(S.matchToken('o', ['t', 'a'], ctx).entry.id).toBe('ai-off');
        expect(S.matchToken('s', ['t', 'a'], ctx)).toEqual({ kind: 'none' });
    });

    test('G then H, B or S goes to Home, Book view or Scroll view; S after G is not Study', () => {
        expect(S.matchToken('g', [], ctx)).toEqual({ kind: 'pending', pending: ['g'] });
        expect(S.matchToken('h', ['g'], ctx).entry.id).toBe('go-home');
        expect(S.matchToken('b', ['g'], ctx).entry.id).toBe('go-book');
        expect(S.matchToken('s', ['g'], ctx).entry.id).toBe('go-scroll');
        expect(S.matchToken('x', ['g'], ctx)).toEqual({ kind: 'none' });
        expect(S.continuations(['g'], ctx).map(c => `${c.token}:${c.label}`)).toEqual(['h:Home', 'b:Book view', 's:Scroll view']);
        expect(S.chipHead(['g'])).toBe('G…');
    });

    test('keys that other code handles are not the engine\'s', () => {
        expect(S.matchToken('ArrowLeft', [], ['page', 'book'])).toEqual({ kind: 'none' });
        expect(S.matchToken('+', [], ['page', 'book'])).toEqual({ kind: 'none' });
        expect(S.matchToken('Escape', [], ctx)).toEqual({ kind: 'none' });
    });

    test('the hint after T lists what can follow, Ask AI first; after T A it lists the three engines', () => {
        expect(S.continuations(['t'], ctx).map(c => `${c.token}:${c.label}`)).toEqual(['a:Ask AI', 's:Study', 'r:Read ticks', 'v:Videos', 'q:QR codes', 't:Theme', 'l:Languages']);
        expect(S.continuations(['t', 'a'], ctx).map(c => c.token)).toEqual(['c', 'l', 'o']);
        expect(S.continuations(['t', 't'], ctx).map(c => `${c.token}:${c.label}`)).toEqual(['a:Auto (follows your device)', 'd:Dark', 'l:Light']);
        expect(S.chipHead(['t', 't'])).toBe('Theme:');
        expect(S.continuations(['t', 'a'], ctx)[0].label).toMatch(/sends your question to a server/);
        expect(S.continuations(['t', 'a'], ctx)[1].label).toMatch(/downloads a model/);
        expect(S.chipHead(['t'])).toBe('T…');
        expect(S.chipHead(['t', 'a'])).toBe('Ask AI:');
    });
});

describe('language keys', () => {
    test('every language in langs.js has its keys T L + code, and the key cap, hint name and docs say the same', () => {
        for (const lang of KNOWN_LANGS) {
            const e = S.SHORTCUTS.find(x => x.arg === lang.code);
            expect([lang.code, !!e]).toEqual([lang.code, true]);
            expect(e.keys).toBe(`t l ${lang.code[0]} ${lang.code[1]}`);
            expect(e.cap).toBe(lang.code.toUpperCase());
            expect(e.chip).toBe(lang.label);
        }
        expect(S.SHORTCUTS.filter(x => x.action === 'toggleLang')).toHaveLength(KNOWN_LANGS.length);
    });

    test('the hint after T L shows each code as ONE key cap; after the first letter only that language is left, with its typed letter counted', () => {
        expect(S.continuations(['t', 'l'], ['page'])).toEqual([
            { token: 'k', cap: 'KN', typed: 0, label: 'ಕನ್ನಡ' },
            { token: 'e', cap: 'EN', typed: 0, label: 'English' },
            { token: 'h', cap: 'HI', typed: 0, label: 'हिन्दी' },
        ]);
        expect(S.continuations(['t', 'l', 'k'], ['page'])).toEqual([{ token: 'n', cap: 'KN', typed: 1, label: 'ಕನ್ನಡ' }]);
        expect(S.chipHead(['t', 'l'])).toBe('Languages:');
        expect(S.chipHead(['t', 'l', 'k'])).toBe('Languages:');
    });

    test('T L K N runs; a wrong letter does not', () => {
        expect(S.matchToken('l', ['t'], ['page'])).toEqual({ kind: 'pending', pending: ['t', 'l'] });
        expect(S.matchToken('k', ['t', 'l'], ['page'])).toEqual({ kind: 'pending', pending: ['t', 'l', 'k'] });
        expect(S.matchToken('n', ['t', 'l', 'k'], ['page']).entry.id).toBe('lang-kn');
        expect(S.matchToken('i', ['t', 'l', 'h'], ['page']).entry.id).toBe('lang-hi');
        expect(S.matchToken('x', ['t', 'l'], ['page'])).toEqual({ kind: 'none' });
        expect(S.matchToken('i', ['t', 'l', 'k'], ['page'])).toEqual({ kind: 'none' });
    });

    test('a cap must be the last two keys written together', () => {
        const base = { handler: 'engine', action: 'x', group: 'Anywhere', label: 'x', context: 'page', needs: null };
        expect(S.validateTable([{ ...base, id: 'a', keys: 't l k n', cap: 'KN' }])).toEqual([]);
        expect(S.validateTable([{ ...base, id: 'a', keys: 't l k n', cap: 'KE' }]).join()).toMatch(/key cap/);
        expect(S.validateTable([{ ...base, id: 'a', keys: 'k n', cap: 'KN' }]).join()).toMatch(/key cap/);
    });

    test('the chips of a capped entry end in the cap; docs and list use them', () => {
        const kn = S.SHORTCUTS.find(e => e.id === 'lang-kn');
        expect(S.entryChips(kn)).toEqual([['T'], ['L'], ['KN']]);
        expect(S.renderDocMarkdown()).toContain('`T then L then KN`');
    });
});

describe('scroll view and book view keys', () => {
    test('J, K and R are active only in Scroll view', () => {
        expect(S.matchToken('j', [], ['page'])).toEqual({ kind: 'none' });
        expect(S.matchToken('r', [], ['page'])).toEqual({ kind: 'none' });
        expect(S.matchToken('j', [], ['page', 'scroll']).entry.id).toBe('card-next');
        expect(S.matchToken('k', [], ['page', 'scroll']).entry.id).toBe('card-prev');
        expect(S.matchToken('r', [], ['page', 'scroll']).entry.id).toBe('card-read');
        expect(S.matchToken('j', [], ['page', 'book'])).toEqual({ kind: 'none' });
    });

    test('R and the sequence T R do not get in each other\'s way', () => {
        expect(S.matchToken('t', [], ['page', 'scroll'])).toEqual({ kind: 'pending', pending: ['t'] });
        expect(S.matchToken('r', ['t'], ['page', 'scroll']).entry.id).toBe('toggle-read');
    });

    test('Home and End are listed for the book, and a `book` key must not repeat a `page` key', () => {
        const home = S.SHORTCUTS.find(e => e.id === 'page-first');
        expect(home).toMatchObject({ keys: 'Home', context: 'book', handler: 'component' });
        const clash = [{ ...S.SHORTCUTS.find(e => e.id === 'search'), keys: 'j' }, S.SHORTCUTS.find(e => e.id === 'card-next')];
        expect(S.validateTable(clash).join()).toMatch(/both use/);
    });

    test('Esc: a list inside a menu is its own, innermost-first step', () => {
        expect(S.ESC_ORDER.map(o => o.rank)).toEqual(expect.arrayContaining(['SUBMENU']));
        const order = S.ESC_ORDER.map(o => o.rank);
        expect(order.indexOf('SUBMENU')).toBeLessThan(order.indexOf('MENU'));
        expect(order.indexOf('SEARCH')).toBeLessThan(order.indexOf('SUBMENU'));
    });
});

describe('showing keys', () => {
    test('names for chips', () => {
        expect(S.displayToken('a')).toBe('A');
        expect(S.displayToken('ArrowLeft')).toBe('←');
        expect(S.displayToken('-')).toBe('−');
        expect(S.displayToken('PageDown')).toBe('PgDn');
        expect(S.displayStep('Mod+Enter')).toEqual(['Ctrl', 'Enter']);
        expect(S.displayToken('/')).toBe('/');
    });

    test('notation: plus keys and modifiers', () => {
        expect(S.parseStep('+')).toMatchObject({ mod: false, key: '+' });
        expect(S.parseStep('Mod++')).toMatchObject({ mod: true, key: '+' });
        expect(S.parseStep('Mod+Shift+t')).toMatchObject({ mod: true, shift: true, key: 't' });
        expect(S.normalizeStep('Mod+Enter')).toBe('mod+enter');
        expect(S.stepsOf('t a c')).toEqual(['t', 'a', 'c']);
    });
});

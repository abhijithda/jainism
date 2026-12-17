const M = require('./sync-merge');
const { loadSettings } = require('../core/settings');

beforeEach(() => localStorage.clear());

describe('defaults', () => {
    test('DEFAULT_PREFS matches what settings.js gives a new reader', () => {
        const s = loadSettings();
        M.SYNCED_PREFS.forEach(k => expect(M.DEFAULT_PREFS[k]).toEqual(s[k]));
    });
});

describe('mergeDocs', () => {
    const doc = (read = {}, study = {}, prefs = {}) => ({ v: 1, read, study, prefs });
    const d = { kn: 'x' };

    test('ticks from two devices are unioned', () => {
        const m = M.mergeDocs(doc({ a: [1, 5] }), doc({ b: [1, 6] }));
        expect(Object.keys(m.read).sort()).toEqual(['a', 'b']);
    });
    test('a newer un-tick beats an older tick, and the other way round', () => {
        expect(M.mergeDocs(doc({ a: [1, 5] }), doc({ a: [0, 9] })).read.a).toEqual([0, 9]);
        expect(M.mergeDocs(doc({ a: [0, 3] }), doc({ a: [1, 9] })).read.a).toEqual([1, 9]);
    });
    test('a tick from before sync (time 0) never beats an explicit un-tick, but is kept otherwise', () => {
        expect(M.mergeDocs(doc({ a: [1, 0] }), doc({ a: [0, 2] })).read.a).toEqual([0, 2]);
        expect(M.mergeDocs(doc({ a: [1, 0] }), doc()).read.a).toEqual([1, 0]);
    });
    test('on an exact tie, read wins; study "again" wins', () => {
        expect(M.mergeDocs(doc({ a: [0, 4] }), doc({ a: [1, 4] })).read.a[0]).toBe(1);
        const m = M.mergeDocs(doc({}, { q: { status: 'got', desc: d, t: 4 } }), doc({}, { q: { status: 'again', desc: d, t: 4 } }));
        expect(m.study.q.status).toBe('again');
    });
    test('is symmetric', () => {
        const a = doc({ a: [1, 5], b: [0, 2] }, { q: { status: 'got', desc: d, t: 4 } }, { fontScale: [1.2, 3] });
        const b = doc({ a: [0, 5], c: [1, 1] }, { q: { status: 'again', desc: d, t: 4 } }, { fontScale: [1.4, 3] });
        expect(M.docsEqual(M.mergeDocs(a, b), M.mergeDocs(b, a))).toBe(true);
    });
    test('prefs: newer wins per setting', () => {
        const m = M.mergeDocs(doc({}, {}, { fontScale: [1.2, 3], qrs: [false, 9] }), doc({}, {}, { fontScale: [1.4, 5] }));
        expect(m.prefs.fontScale).toEqual([1.4, 5]);
        expect(m.prefs.qrs).toEqual([false, 9]);
    });
    test('garbage from Drive is dropped, not trusted', () => {
        expect(M.isValidPref('langs', ['kn', 'en', 'hi'])).toBe(false);   // the picker allows at most two
        expect(M.isValidPref('langs', ['kn', 'kn'])).toBe(false);          // no duplicates
        expect(M.isValidPref('langs', [])).toBe(false);
        const m = M.mergeDocs(null, { read: { a: [2, 1], b: 'x', c: [1, -3] }, study: { q: { status: 'hax', desc: d, t: 1 } }, prefs: { fontScale: [99, 1], evil: [1, 1], paperSize: ['a9', 1] } });
        expect(m).toEqual({ v: 2, read: {}, study: {}, answers: {}, prefs: {} });
        expect(M.mergeDocs('nope', undefined)).toEqual({ v: 2, read: {}, study: {}, answers: {}, prefs: {} });
    });
});

describe('localDoc / applyDocToLocal', () => {
    test('legacy data (no times) travels with time 0; un-ticks leave tombstones', () => {
        localStorage.setItem('readBlocks', JSON.stringify(['a', 'b']));
        const meta = M.stampRead(M.emptyMeta(), 'z', 7);
        const doc = M.localDoc(localStorage, meta);
        expect(doc.read).toEqual({ a: [1, 0], b: [1, 0], z: [0, 7] });
    });
    test('applying a merged doc stores ticks, skips unknown ids, reports what changed', () => {
        localStorage.setItem('readBlocks', JSON.stringify(['a']));
        const merged = { v: 1, read: { a: [1, 0], b: [1, 5], gone: [1, 5], c: [0, 6] }, study: {}, prefs: {} };
        const res = M.applyDocToLocal(merged, localStorage, M.emptyMeta(), { isKnownId: id => id !== 'gone' });
        expect(JSON.parse(localStorage.getItem('readBlocks')).sort()).toEqual(['a', 'b']);
        expect(res.changed).toEqual({ read: true, study: false, answers: false });
        expect(res.meta.read).toEqual({ b: 5, c: 6 });
        expect(M.applyDocToLocal(merged, localStorage, res.meta, { isKnownId: id => id !== 'gone' }).changed.read).toBe(false);
    });
    test('an un-tick from another device removes the tick here', () => {
        localStorage.setItem('readBlocks', JSON.stringify(['a', 'b']));
        M.applyDocToLocal({ read: { a: [0, 9], b: [1, 0] } }, localStorage, M.emptyMeta());
        expect(JSON.parse(localStorage.getItem('readBlocks'))).toEqual(['b']);
    });
    test('study log keeps time order (newest last) and the 500 cap', () => {
        const study = {};
        for (let i = 0; i < 510; i++) study[`q${i}`] = { status: 'got', desc: { n: i }, t: i + 1 };
        M.applyDocToLocal({ study }, localStorage, M.emptyMeta());
        const keys = Object.keys(JSON.parse(localStorage.getItem('studyLog')));
        expect(keys).toHaveLength(500);
        expect(keys[0]).toBe('q10');
        expect(keys[499]).toBe('q509');
    });
});

describe('settings sync', () => {
    test('only explicitly changed settings travel, and device-only ones never do', () => {
        const meta = M.stampPrefs(M.emptyMeta(), ['fontScale', 'offline', 'aiEngine'], 5);
        expect(Object.keys(meta.prefs)).toEqual(['fontScale']);
        localStorage.setItem('settings', JSON.stringify({ fontScale: 1.3, offline: true }));
        expect(M.localDoc(localStorage, meta).prefs).toEqual({ fontScale: [1.3, 5] });
    });
    test('first sign-in adopts non-default settings made before sync, once', () => {
        localStorage.setItem('settings', JSON.stringify({ fontScale: 1.3, qrs: true }));
        const meta = M.adoptLegacyPrefs(M.emptyMeta(), loadSettings(), 50);
        expect(meta.prefs).toEqual({ fontScale: 50 });
        expect(M.adoptLegacyPrefs(meta, loadSettings(), 99).prefs).toEqual({ fontScale: 50 });
    });
    test('newerPrefs lists only what differs and is newer; applyPrefs writes it', () => {
        const doc = { prefs: { fontScale: [1.5, 9], qrs: [true, 9] } };
        const meta = M.stampPrefs(M.emptyMeta(), ['fontScale'], 3);
        expect(M.newerPrefs(doc, meta, loadSettings())).toEqual({ fontScale: 1.5 });
        const next = M.applyPrefs(doc, meta);
        expect(loadSettings().fontScale).toBe(1.5);
        expect(next.prefs.fontScale).toBe(9);
    });
});

describe('typed answers', () => {
    const tryAt = (at, text, status = 'got') => ({ at, text, status });
    const entry = (tries, extra = {}) => ({ kind: 'compare', title: 'Deva vs Loka', desc: { type: 'compare', a: 'x', b: 'y' }, tries, ...extra });

    test('a document from Drive is cleaned: bad answers, bad tries and a bad `cleared` are dropped', () => {
        const doc = M.normalizeDoc({ answers: {
            ok: entry([tryAt(1, 'typed')], { cleared: 5 }),
            noTries: { kind: 'compare', title: 't' },
            badKind: { kind: 'zzz', title: 't', tries: [] },
            mixed: entry([tryAt(2, 'fine'), { at: 'x', text: 'no', status: 'got' }, { at: 3, text: 'no', status: 'maybe' }], { cleared: 'later' }),
        } });
        expect(Object.keys(doc.answers).sort()).toEqual(['mixed', 'ok']);
        expect(doc.answers.mixed.tries).toHaveLength(1);
        expect(doc.answers.mixed.cleared).toBeUndefined();
        expect(doc.answers.ok.cleared).toBe(5);
    });

    test('an older document without answers is still valid', () => {
        const doc = M.normalizeDoc({ v: 1, read: { a: [1, 4] }, study: {}, prefs: {} });
        expect(doc.answers).toEqual({});
        expect(doc.read.a).toEqual([1, 4]);
    });

    test('local answers travel in the document, and the same tries on two devices merge into one history', () => {
        localStorage.setItem('studyAnswers', JSON.stringify({ q1: entry([tryAt(1, 'on the phone')]) }));
        const local = M.localDoc(localStorage, M.emptyMeta());
        expect(local.answers.q1.tries[0].text).toBe('on the phone');
        const remote = { v: 2, answers: { q1: entry([tryAt(2, 'on the laptop')]), q2: entry([tryAt(3, 'only there')]) } };
        const merged = M.mergeDocs(local, remote);
        expect(merged.answers.q1.tries.map(t => t.text)).toEqual(['on the phone', 'on the laptop']);
        expect(Object.keys(merged.answers)).toEqual(['q1', 'q2']);
        expect(JSON.stringify(M.mergeDocs(remote, local))).toBe(JSON.stringify(merged));
    });

    test('applying a merged document stores the answers once, and reports that they changed only when they did', () => {
        const merged = M.mergeDocs({ answers: { q1: entry([tryAt(1, 'typed')]) } }, null);
        const res = M.applyDocToLocal(merged, localStorage, M.emptyMeta());
        expect(res.changed.answers).toBe(true);
        expect(JSON.parse(localStorage.getItem('studyAnswers')).q1.tries[0].text).toBe('typed');
        expect(M.applyDocToLocal(merged, localStorage, res.meta).changed.answers).toBe(false);
    });

    test('a deletion on one device wins over older typed text from the other', () => {
        const here = { answers: { q: entry([tryAt(10, '')], { cleared: 50 }) } };
        const there = { answers: { q: entry([tryAt(10, 'still has the text')]) } };
        const merged = M.mergeDocs(here, there);
        expect(merged.answers.q.tries[0].text).toBe('');
        expect(merged.answers.q.cleared).toBe(50);
    });

    test('documents that only differ in the answers are not equal (so a change is uploaded)', () => {
        const a = { answers: { q: entry([tryAt(1, 'x')]) } };
        const b = { answers: { q: entry([tryAt(1, 'y')]) } };
        expect(M.docsEqual(a, b)).toBe(false);
        expect(M.docsEqual(a, JSON.parse(JSON.stringify(a)))).toBe(true);
    });
});

describe('"Keep my typed answers" syncs like the other settings', () => {
    test('it is one of the synced settings, must be a boolean, and the newer change wins', () => {
        expect(M.SYNCED_PREFS).toContain('studyKeepAnswers');
        expect(M.isValidPref('studyKeepAnswers', false)).toBe(true);
        expect(M.isValidPref('studyKeepAnswers', 'no')).toBe(false);
        const merged = M.mergeDocs({ prefs: { studyKeepAnswers: [true, 5] } }, { prefs: { studyKeepAnswers: [false, 9] } });
        expect(merged.prefs.studyKeepAnswers).toEqual([false, 9]);
    });

    test('a value from Drive that is not a boolean is dropped', () => {
        expect(M.normalizeDoc({ prefs: { studyKeepAnswers: ['yes', 3] } }).prefs.studyKeepAnswers).toBeUndefined();
    });

    test('its default is what the settings file gives a new reader (kept in step)', () => {
        expect(M.DEFAULT_PREFS.studyKeepAnswers).toBe(true);
        expect(require('../core/settings.js').loadSettings().studyKeepAnswers).toBe(true);
    });
});

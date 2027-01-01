// core/shortcuts.js — The ONE table of every keyboard shortcut in the app, and the pure logic around it.
//
// Nothing else decides what a key is called, where it works or what the "?" list says: the help dialog
// (shortcuts-ui.js), the key hints in tooltips and docs/SHORTCUTS.md are all generated from SHORTCUTS below, so
// they cannot drift. `npm run docs:shortcuts` rewrites docs/SHORTCUTS.md; a unit test fails when it is out of date,
// when two entries share a key where both are active, or when an entry uses a key combination the browser owns.
//
// This file imports nothing and touches no DOM, so Node (the doc generator) and Jest can load it as it is.
//
// Key notation (the `keys` field):
//   'a'            one plain key (letters are case-insensitive)
//   't a c'        a sequence: press T, then A, then C (each within a short time of the last)
//   'Mod+Enter'    Ctrl on Windows and Linux, Cmd on a Mac, plus the key (Alt and Shift are written the same way)
//   'ArrowLeft'    a named key (the KeyboardEvent.key name)
//
// Entry fields:
//   id        unique name            keys      see above            context   where it is active (CONTEXTS)
//   group     heading in the list    label     what it does          row       entries with the same row share one line in the list
//   handler   'engine'    shortcuts-engine.js runs `action` (single keys and sequences, not while typing)
//             'component' a component handles it itself (owner says which file)
//             'esc-layers' Esc, see esc-layers.js
//   action    for 'engine': the name of the function in shortcut-actions.js
//   needs     'ai' | 'study': greyed out in the list while that feature is off in Settings
//   chip      the short name shown in the "T…" hint after a prefix key
//   cap       the last two keys shown as ONE key cap ('KN' for K then N), in the hint, the list and the docs
//   arg       a value passed to the action (a language code)
//   help      true: shown in the "?" list (false: only in docs/SHORTCUTS.md)
//   owner     the file that handles it, for entries that are not the engine's

export const GROUPS = Object.freeze(['Anywhere', 'Book view', 'Scroll view', 'While typing']);

/**
 * Where a key is active. `typing` contexts are text boxes: only modifier combinations and non-character keys may be
 * used there, because a plain character must reach the box. `page` and `book` can be active at the same time.
 */
export const CONTEXTS = Object.freeze({
    always:         { label: 'Always, even in a dialog or a text box', typing: false },
    page:           { label: 'Anywhere on the page', typing: false },
    book:           { label: 'Book view', typing: false },
    scroll:         { label: 'Scroll view', typing: false },
    'search-box':   { label: 'In the search box', typing: true },
    'ask-box':      { label: 'In the Ask AI question box', typing: true },
    'study-answer': { label: 'In a Study answer box', typing: true },
    'page-box':     { label: 'In the page number box (book view)', typing: true },
    'resize-handle': { label: 'On the Ask panel\'s resize handle', typing: false },
    'video-modal':  { label: 'In the video dialog', typing: false },
});

const PAGE_CONTEXTS = ['page', 'book', 'scroll'];   // `page` is active together with `book` or `scroll`: a key in `page` must not also be used in them

/** True when both contexts can be active at the same moment. */
export function contextsOverlap(a, b) {
    return a === b || a === 'always' || b === 'always' || (PAGE_CONTEXTS.includes(a) && PAGE_CONTEXTS.includes(b));
}

const E = o => Object.freeze({ handler: 'engine', needs: null, chip: null, help: false, owner: null, cap: null, arg: null, ...o });

export const SHORTCUTS = Object.freeze([
    // ── Anywhere ─────────────────────────────────────────────────────────
    E({ id: 'search',      keys: '/', context: 'page', group: 'Anywhere', label: 'Search', action: 'search', help: true }),
    E({ id: 'settings',    keys: ',', context: 'page', group: 'Anywhere', label: 'Settings', action: 'settings', help: true }),
    E({ id: 'ask',         keys: 'a', context: 'page', group: 'Anywhere', label: 'Ask AI: open it and type a question', action: 'ask', needs: 'ai', help: true }),
    E({ id: 'study',       keys: 's', context: 'page', group: 'Anywhere', label: 'Study questions: open the panel', action: 'study', needs: 'study', help: true }),
    E({ id: 'fullscreen',  keys: 'f', context: 'page', group: 'Anywhere', label: 'Full screen on or off', action: 'fullscreen', help: true }),
    E({ id: 'go-home',     keys: 'g h', context: 'page', group: 'Anywhere', row: 'go', label: 'Go to Home, Book view or Scroll view', action: 'goHome', chip: 'Home', help: true }),
    E({ id: 'go-book',     keys: 'g b', context: 'page', group: 'Anywhere', row: 'go', label: 'Go to Home, Book view or Scroll view', action: 'goBook', chip: 'Book view', help: true }),
    E({ id: 'go-scroll',   keys: 'g s', context: 'page', group: 'Anywhere', row: 'go', label: 'Go to Home, Book view or Scroll view', action: 'goScroll', chip: 'Scroll view', help: true }),
    E({ id: 'help',        keys: '?', context: 'page', group: 'Anywhere', label: 'Show this list', action: 'help', help: true }),
    E({ id: 'ai-cloud',    keys: 't a c', context: 'page', group: 'Anywhere', row: 'ai-engine', label: 'Ask AI: Cloud, Local or Off', action: 'aiCloud', chip: 'Cloud (sends your question to a server)', help: true }),
    E({ id: 'ai-local',    keys: 't a l', context: 'page', group: 'Anywhere', row: 'ai-engine', label: 'Ask AI: Cloud, Local or Off', action: 'aiLocal', chip: 'Local (downloads a model)', help: true }),
    E({ id: 'ai-off',      keys: 't a o', context: 'page', group: 'Anywhere', row: 'ai-engine', label: 'Ask AI: Cloud, Local or Off', action: 'aiOff', chip: 'Off', help: true }),
    E({ id: 'toggle-study', keys: 't s', context: 'page', group: 'Anywhere', label: 'Study questions on or off', action: 'toggleStudy', chip: 'Study', help: true }),
    E({ id: 'toggle-read', keys: 't r', context: 'page', group: 'Anywhere', label: 'Read ticks on or off', action: 'toggleReadTicks', chip: 'Read ticks', help: true }),
    E({ id: 'toggle-videos', keys: 't v', context: 'page', group: 'Anywhere', label: 'Videos on or off', action: 'toggleVideos', chip: 'Videos', help: true }),
    E({ id: 'toggle-qrs',  keys: 't q', context: 'page', group: 'Anywhere', label: 'QR codes on or off', action: 'toggleQrs', chip: 'QR codes', help: true }),
    E({ id: 'theme-auto',  keys: 't t a', context: 'page', group: 'Anywhere', row: 'theme', label: 'Theme: Auto, Dark or Light', action: 'themeAuto', chip: 'Auto (follows your device)', help: true }),
    E({ id: 'theme-dark',  keys: 't t d', context: 'page', group: 'Anywhere', row: 'theme', label: 'Theme: Auto, Dark or Light', action: 'themeDark', chip: 'Dark', help: true }),
    E({ id: 'theme-light', keys: 't t l', context: 'page', group: 'Anywhere', row: 'theme', label: 'Theme: Auto, Dark or Light', action: 'themeLight', chip: 'Light', help: true }),
    E({ id: 'lang-kn',     keys: 't l k n', cap: 'KN', arg: 'kn', context: 'page', group: 'Anywhere', row: 'lang', label: 'Turn a language on or off', action: 'toggleLang', chip: 'ಕನ್ನಡ', help: true }),
    E({ id: 'lang-en',     keys: 't l e n', cap: 'EN', arg: 'en', context: 'page', group: 'Anywhere', row: 'lang', label: 'Turn a language on or off', action: 'toggleLang', chip: 'English', help: true }),
    E({ id: 'lang-hi',     keys: 't l h i', cap: 'HI', arg: 'hi', context: 'page', group: 'Anywhere', row: 'lang', label: 'Turn a language on or off', action: 'toggleLang', chip: 'हिन्दी', help: true }),
    E({ id: 'escape',      keys: 'Escape', context: 'always', group: 'Anywhere', label: 'Close the top layer, one step per press', handler: 'esc-layers', owner: 'src/core/esc-layers.js', help: true }),

    // ── Book view (already in the app; listed here so nothing new can collide with them) ──
    E({ id: 'page-prev',   keys: 'ArrowLeft',  context: 'book', group: 'Book view', row: 'pages-arrows', label: 'Previous or next page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'page-next',   keys: 'ArrowRight', context: 'book', group: 'Book view', row: 'pages-arrows', label: 'Previous or next page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'page-up',     keys: 'PageUp',     context: 'book', group: 'Book view', row: 'pages-pg', label: 'Previous or next page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'page-down',   keys: 'PageDown',   context: 'book', group: 'Book view', row: 'pages-pg', label: 'Previous or next page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'zoom-in',     keys: '+', context: 'book', group: 'Book view', row: 'zoom', label: 'Zoom in, out, actual size', handler: 'component', owner: 'src/views/book/book-zoom.js', help: true }),
    E({ id: 'zoom-out',    keys: '-', context: 'book', group: 'Book view', row: 'zoom', label: 'Zoom in, out, actual size', handler: 'component', owner: 'src/views/book/book-zoom.js', help: true }),
    E({ id: 'zoom-actual', keys: '0', context: 'book', group: 'Book view', row: 'zoom', label: 'Zoom in, out, actual size', handler: 'component', owner: 'src/views/book/book-zoom.js', help: true }),
    E({ id: 'page-first',  keys: 'Home', context: 'book', group: 'Book view', row: 'pages-ends', label: 'First or last page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'page-last',   keys: 'End',  context: 'book', group: 'Book view', row: 'pages-ends', label: 'First or last page', handler: 'component', owner: 'src/views/book/book-view.js', help: true }),
    E({ id: 'page-box-go', keys: 'Enter', context: 'page-box', group: 'Book view', label: 'Go to the page typed in the page box', handler: 'component', owner: 'src/views/book/book-view.js' }),

    // ── Scroll view: the current card is the one at the reading line (see core/reading-keys.js) ──
    E({ id: 'card-next',   keys: 'j', context: 'scroll', group: 'Scroll view', row: 'card-jump', label: 'Next or previous card', action: 'cardNext', help: true }),
    E({ id: 'card-prev',   keys: 'k', context: 'scroll', group: 'Scroll view', row: 'card-jump', label: 'Next or previous card', action: 'cardPrev', help: true }),
    E({ id: 'card-read',   keys: 'r', context: 'scroll', group: 'Scroll view', label: 'Mark the current card read or unread', action: 'cardRead', help: true }),

    // ── While typing: only modifier combinations and non-character keys ──
    E({ id: 'ask-send',     keys: 'Enter',     context: 'ask-box', group: 'While typing', label: 'Send a question to Ask AI', handler: 'component', owner: 'src/ai/ai-panel.js', help: true }),
    E({ id: 'search-ask',   keys: 'Mod+Enter', context: 'search-box', group: 'While typing', label: 'Search box: ask this in Ask AI', handler: 'component', owner: 'src/header/omnibox.js', help: true }),
    E({ id: 'study-submit', keys: 'Mod+Enter', context: 'study-answer', group: 'While typing', label: 'Study answer: check or save', handler: 'component', owner: 'src/study/study-panel.js', help: true }),
    E({ id: 'search-down',  keys: 'ArrowDown', context: 'search-box', group: 'While typing', label: 'Search box: next result', handler: 'component', owner: 'src/header/omnibox.js' }),
    E({ id: 'search-up',    keys: 'ArrowUp',   context: 'search-box', group: 'While typing', label: 'Search box: previous result', handler: 'component', owner: 'src/header/omnibox.js' }),
    E({ id: 'search-open',  keys: 'Enter',     context: 'search-box', group: 'While typing', label: 'Search box: open the highlighted result', handler: 'component', owner: 'src/header/omnibox.js' }),
    E({ id: 'resize-left',  keys: 'ArrowLeft',  context: 'resize-handle', group: 'While typing', label: 'Ask panel resize handle: wider', handler: 'component', owner: 'src/ai/ai-panel.js' }),
    E({ id: 'resize-right', keys: 'ArrowRight', context: 'resize-handle', group: 'While typing', label: 'Ask panel resize handle: narrower', handler: 'component', owner: 'src/ai/ai-panel.js' }),
    E({ id: 'resize-home',  keys: 'Home',       context: 'resize-handle', group: 'While typing', label: 'Ask panel resize handle: default width', handler: 'component', owner: 'src/ai/ai-panel.js' }),
    E({ id: 'video-tab',    keys: 'Tab',        context: 'video-modal', group: 'While typing', label: 'Video dialog: Tab stays inside the dialog', handler: 'component', owner: 'src/core/video-modal.js' }),
]);

/** Names for the prefix keys, for the hint that waits for the next key. */
export const PREFIX_LABELS = Object.freeze({ t: 'Turn on or off', 't a': 'Ask AI', 't l': 'Languages', 't t': 'Theme', g: 'Go to' });

/** How long a half-typed sequence waits for its next key (ms). After the first key the hint lists short names; later ones need a decision. */
export const SEQUENCE_TIMEOUT_MS = Object.freeze({ second: 1500, later: 5000 });

/** Why a single key or a sequence is ignored (the engine checks these; docs/SHORTCUTS.md lists them). */
export const IGNORED_WHEN = Object.freeze([
    'you are typing in a text box, an answer box or the search box',
    'Ctrl, Cmd or Alt is held down',
    'you are composing text with an input method (a Kannada keyboard, for example)',
    'the key is held down (key repeat)',
    'a dialog is open (this list, share, video, AI setup)',
    'the "Keyboard shortcuts" switch in Settings is off',
]);

/** Esc, in the order a press closes things (the lowest layer open goes first). `rank` is a key of ESC_RANK in esc-layers.js. */
export const ESC_ORDER = Object.freeze([
    { rank: 'MODAL',         text: 'A dialog: this list, share, video, AI setup. Nothing behind it reacts.' },
    { rank: 'PENDING',       text: 'A half-typed key sequence (the "T…" hint).' },
    { rank: 'PANEL_CONFIRM', text: 'Study panel, focus inside it: a "Delete?" question is cancelled.' },
    { rank: 'PANEL_BOX',     text: 'Study panel, focus inside it: the answer box is left (the typed text stays).' },
    { rank: 'PANEL_FOCUSED', text: 'Ask AI or Study panel, focus inside it: the panel closes.' },
    { rank: 'SEARCH',        text: 'The search results (on a phone: the search bar).' },
    { rank: 'SUBMENU',       text: 'A list inside a menu: the language list in Settings closes before the menu around it.' },
    { rank: 'MENU',          text: 'A menu or popup: Settings, progress, book zoom, account.' },
    { rank: 'PEEK',          text: 'In full screen, a header that / or , brought in hides again.' },
    { rank: 'FULL_SCREEN',   text: 'Full screen is left.' },
    { rank: 'PANEL',         text: 'Ask AI or Study panel, focus elsewhere: the panel closes, only when nothing above was open.' },
]);

/** Keys the app deliberately does not use, and why (also printed in docs/SHORTCUTS.md). */
export const REJECTED_KEYS = Object.freeze([
    { keys: 'Ctrl+[ and Ctrl+]', reason: 'Cmd+[ is Back in Mac browsers, "[" needs AltGr (= Ctrl+Alt) on many layouts, and Ctrl+[ is Esc in some programs.' },
    { keys: 'Ctrl/Cmd with + - 0', reason: 'That is the browser\'s own zoom, which readers with low vision rely on. The book zoom uses the plain keys.' },
    { keys: 'Alt+letter', reason: 'Collides with access keys and with AltGr on many layouts.' },
    { keys: 'F1', reason: 'Browser help in several browsers. "?" opens the list instead.' },
    { keys: 'Letters while typing', reason: 'A plain character must reach the box. Only modifier combinations work in a text box.' },
]);

// ── Combinations the browser (or the OS) owns ────────────────────────────
// Stored normalized (see normalizeStep). The unit test fails if an entry uses one of these.
export const BROWSER_OWNED = Object.freeze(new Set([
    ...'tnwrlfgpsdhjkouacvxzybeqm'.split('').map(k => `mod+${k}`),
    ...'123456789'.split('').map(k => `mod+${k}`),
    'mod+[', 'mod+]', 'mod+0', 'mod++', 'mod+-', 'mod+=', 'mod+tab', 'mod+pageup', 'mod+pagedown',
    'mod+shift+t', 'mod+shift+n', 'mod+shift+w', 'mod+shift+r', 'mod+shift+delete', 'mod+shift+tab',
    'alt+arrowleft', 'alt+arrowright', 'alt+home', 'alt+f4', 'alt+tab',
    'f1', 'f3', 'f5', 'f6', 'f7', 'f10', 'f11', 'f12',
]));

// ── Reading the notation ─────────────────────────────────────────────────

/** 'Mod+Enter' -> { mod: true, alt: false, shift: false, key: 'enter' }. '+' alone and 'Mod++' mean the plus key. */
export function parseStep(step) {
    const m = /^((?:(?:Mod|Alt|Shift)\+)*)(.+)$/.exec(step || '');
    if (!m) return { mod: false, alt: false, shift: false, key: '' };
    const mods = m[1].toLowerCase();
    return { mod: mods.includes('mod+'), alt: mods.includes('alt+'), shift: mods.includes('shift+'), key: m[2].toLowerCase() };
}

/** The steps of a keys string: 't a c' -> ['t','a','c']; 'Mod+Enter' -> ['Mod+Enter']. */
export function stepsOf(keys) { return String(keys).trim().split(/\s+/); }

/** One canonical text for a step, to compare and to look up in BROWSER_OWNED: 'Mod+Enter' -> 'mod+enter'. */
export function normalizeStep(step) {
    const p = parseStep(step);
    return [p.mod && 'mod', p.alt && 'alt', p.shift && 'shift', p.key].filter(Boolean).join('+');
}

/** The first step of the entry that the browser owns (or a rule below forbids), or null. */
export function forbiddenStep(keys) {
    for (const step of stepsOf(keys)) {
        const n = normalizeStep(step);
        const p = parseStep(step);
        if (BROWSER_OWNED.has(n)) return step;
        if (p.alt && p.key.length === 1) return step;      // Alt+letter: access keys, AltGr
        if (p.mod && p.alt) return step;                   // Ctrl+Alt is AltGr on many layouts
    }
    return null;
}

/** True for a plain key with no modifier and a printable character: the kind the typing contexts must not use and the Settings switch controls. */
export function isPlainCharacter(keys) {
    return stepsOf(keys).every(s => { const p = parseStep(s); return !p.mod && !p.alt && p.key.length === 1; });
}

// ── Checking the table ───────────────────────────────────────────────────

/** Everything wrong with a table, as readable sentences ([] when it is fine). The unit test expects []. */
export function validateTable(table = SHORTCUTS) {
    const problems = [];
    const ids = new Set();
    for (const e of table) {
        const where = `"${e.id}" (${e.keys}, ${e.context})`;
        if (!e.id || ids.has(e.id)) problems.push(`Two entries share the id "${e.id}".`);
        ids.add(e.id);
        if (!e.keys || !String(e.keys).trim()) { problems.push(`${where} has no keys.`); continue; }
        if (!CONTEXTS[e.context]) problems.push(`${where} uses an unknown context.`);
        if (!GROUPS.includes(e.group)) problems.push(`${where} is in an unknown group "${e.group}".`);
        if (!e.label) problems.push(`${where} has no label.`);
        if (!['engine', 'component', 'esc-layers'].includes(e.handler)) problems.push(`${where} has an unknown handler.`);
        if (e.handler === 'engine' && !e.action) problems.push(`${where} is run by the engine but names no action.`);
        if (e.handler !== 'engine' && !e.owner) problems.push(`${where} is handled elsewhere but does not say which file.`);
        if (e.needs && !['ai', 'study'].includes(e.needs)) problems.push(`${where} needs an unknown feature "${e.needs}".`);
        const steps = stepsOf(e.keys);
        if (steps.length > 1 && steps.some(s => { const p = parseStep(s); return p.mod || p.alt || p.shift; })) problems.push(`${where}: a sequence cannot use modifiers.`);
        const bad = forbiddenStep(e.keys);
        if (bad) problems.push(`${where} uses "${bad}", which the browser (or AltGr) owns.`);
        if (e.cap) {
            const last2 = steps.slice(-2);
            if (steps.length < 3 || !last2.every(s => s.length === 1) || last2.join('').toUpperCase() !== e.cap) problems.push(`${where}: the key cap "${e.cap}" must be the last two keys written together.`);
        }
        if (CONTEXTS[e.context]?.typing && isPlainCharacter(e.keys)) problems.push(`${where}: a plain character cannot be a shortcut inside a text box.`);
    }
    for (let i = 0; i < table.length; i++) {
        for (let j = i + 1; j < table.length; j++) {
            const a = table[i], b = table[j];
            if (!a.keys || !b.keys || !contextsOverlap(a.context, b.context)) continue;
            const sa = stepsOf(a.keys).map(normalizeStep), sb = stepsOf(b.keys).map(normalizeStep);
            const n = Math.min(sa.length, sb.length);
            if (!sa.slice(0, n).every((s, k) => s === sb[k])) continue;
            if (sa.length === sb.length) problems.push(`"${a.id}" and "${b.id}" both use ${a.keys} where both are active (${a.context} and ${b.context}).`);
            else problems.push(`"${(sa.length < sb.length ? a : b).id}" is the start of "${(sa.length < sb.length ? b : a).id}" where both are active, so it could never finish.`);
        }
    }
    return problems;
}

// ── Matching a key press ─────────────────────────────────────────────────

/**
 * The token for a key press without Ctrl/Cmd/Alt: a letter in lower case, or a named key as is.
 * On a keyboard layout that is not Latin (a Kannada layout), `key` is a Kannada letter, so a letter shortcut falls
 * back to the physical key (KeyA, KeyS...) and the comma to the Comma key. "/" and "?" never fall back: their place differs between layouts.
 */
export function eventToken(e) {
    const k = e && e.key;
    if (typeof k !== 'string' || !k) return null;
    if (k.length === 1) {
        if (/[A-Za-z]/.test(k)) return k.toLowerCase();
        // eslint-disable-next-line no-control-regex -- deliberate: any ASCII character, control codes included
        if (/[\u0000-\u007f]/.test(k)) return k;
        const code = e.code || '';
        const letter = /^Key([A-Z])$/.exec(code);
        if (letter) return letter[1].toLowerCase();
        if (code === 'Comma') return ',';
        return k;
    }
    return k;
}

/** The entries the engine runs that can be active in the given contexts. */
export function engineEntries(contexts, table = SHORTCUTS) {
    return table.filter(e => e.handler === 'engine' && (e.context === 'always' || contexts.includes(e.context)));
}

/**
 * One step of the matcher. `pending` is the tokens already pressed ([] at the start).
 * Returns { kind: 'run', entry } | { kind: 'pending', pending } | { kind: 'none' }.
 */
export function matchToken(token, pending, contexts, table = SHORTCUTS) {
    const tokens = [...pending, token];
    const candidates = engineEntries(contexts, table);
    const exact = candidates.find(e => { const s = stepsOf(e.keys).map(x => x.toLowerCase()); return s.length === tokens.length && s.every((x, i) => x === tokens[i]); });
    if (exact) return { kind: 'run', entry: exact };
    const longer = candidates.some(e => { const s = stepsOf(e.keys).map(x => x.toLowerCase()); return s.length > tokens.length && tokens.every((x, i) => s[i] === x); });
    if (longer) return { kind: 'pending', pending: tokens };
    return { kind: 'none' };
}

/** What can come next after `pending`: [{ token, label }], for the hint that waits for the next key. */
export function continuations(pending, contexts, table = SHORTCUTS) {
    const out = [];
    const seen = new Set();
    for (const e of engineEntries(contexts, table)) {
        const s = stepsOf(e.keys).map(x => x.toLowerCase());
        if (s.length <= pending.length || !pending.every((x, i) => s[i] === x)) continue;
        const token = s[pending.length];
        if (e.cap && pending.length >= s.length - 2) {                  // the two keys of a cap: show the cap, with the letters already typed
            out.push({ token, cap: e.cap, typed: pending.length - (s.length - 2), label: e.chip || e.label });
            continue;
        }
        if (seen.has(token)) continue;
        seen.add(token);
        const leaf = s.length === pending.length + 1;
        out.push({ token, label: leaf ? (e.chip || e.label) : (PREFIX_LABELS[[...pending, token].join(' ')] || e.label) });
    }
    return out;
}

/** The text before the choices in that hint: 'T…' after the first key, 'Ask AI:' after the next. */
export function chipHead(pending) {
    if (pending.length <= 1) return `${displayToken(pending[0] || '')}…`;
    for (let n = pending.length; n >= 2; n--) {                      // the longest named start: after T L K it is still "Languages"
        const name = PREFIX_LABELS[pending.slice(0, n).join(' ')];
        if (name) return `${name}:`;
    }
    return `${displayToken(pending[pending.length - 1])}:`;
}

// ── Showing keys ─────────────────────────────────────────────────────────

const DISPLAY = { arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', pageup: 'PgUp', pagedown: 'PgDn', escape: 'Esc', enter: 'Enter', '-': '−', mod: 'Ctrl' };

/** 'a' -> 'A', 'arrowleft' -> '←', '-' -> '−'. */
export function displayToken(token) {
    const t = String(token).toLowerCase();
    if (DISPLAY[t]) return DISPLAY[t];
    if (t.length === 1 && /[a-z]/.test(t)) return t.toUpperCase();
    return t.length === 1 ? t : t.charAt(0).toUpperCase() + t.slice(1);
}

/** 'Mod+Enter' -> ['Ctrl', 'Enter'], 'a' -> ['A']; one chip per element. */
export function displayStep(step) {
    const p = parseStep(step);
    return [p.mod && 'mod', p.alt && 'alt', p.shift && 'shift', p.key].filter(Boolean).map(displayToken);
}

/** The chips of an entry, one list per key to press: 't s' -> [['T'], ['S']]; a cap joins the last two ('t l k n' -> [['T'], ['L'], ['KN']]). */
export function entryChips(e) {
    const steps = stepsOf(e.keys);
    return e.cap ? [...steps.slice(0, -2).map(displayStep), [e.cap]] : steps.map(displayStep);
}

/** The key to show in a button's tooltip for an entry: its keys as one string, 'A', 'T S', 'Ctrl+Enter'. */
export function hintFor(id, table = SHORTCUTS) {
    const e = table.find(x => x.id === id);
    if (!e) return '';
    return stepsOf(e.keys).map(s => displayStep(s).join('+')).join(' ');
}

/**
 * The "?" list: [{ title, rows: [{ id, label, prefix, keys, available, note }] }], only entries with help: true.
 * `keys` is a list of key groups (each a list of chips). When a row's entries are sequences that share their first keys
 * (T A then C, L or O), `prefix` holds the shared chips and `keys` the endings.
 * @param {{ai?: boolean, study?: boolean}} availability  a feature that is off greys its rows out
 */
export function helpRows(availability = {}, table = SHORTCUTS) {
    const rows = new Map();
    for (const e of table) {
        if (!e.help) continue;
        const rowId = e.row || e.id;
        if (!rows.has(rowId)) rows.set(rowId, { id: rowId, group: e.group, label: e.label, entries: [] });
        rows.get(rowId).entries.push(e);
    }
    return GROUPS.map(title => ({
        title,
        rows: [...rows.values()].filter(r => r.group === title).map(r => {
            const all = r.entries.map(entryChips);        // per entry: a list of steps, each a list of chips
            // The keys the entries start with in common (T A, T L) are written once, then the endings (C L O; KN EN HI).
            let n = 0;
            if (all.length > 1) {
                const shortest = Math.min(...all.map(s => s.length));
                while (n < shortest - 1 && all.every(s => s[n].join('+') === all[0][n].join('+'))) n++;
            }
            const prefix = n ? all[0].slice(0, n).flat() : null;
            const keys = all.map(s => s.slice(n).flat());
            const needs = r.entries.find(e => e.needs)?.needs;
            const available = !needs || availability[needs] !== false;
            return { id: r.id, label: r.label, prefix, keys: keys.map(k => (Array.isArray(k) ? k : [k])), available, note: available ? '' : 'off in Settings' };
        }),
    })).filter(g => g.rows.length);
}

// ── docs/SHORTCUTS.md ────────────────────────────────────────────────────

const esc = s => String(s).replace(/\|/g, '\\|');
const keysText = e => entryChips(e).map(s => s.join('+')).join(' then ');

/** The text of docs/SHORTCUTS.md. `npm run docs:shortcuts` writes it; a unit test checks the file still equals it. */
export function renderDocMarkdown(table = SHORTCUTS) {
    const lines = [];
    lines.push('<!-- Generated by `npm run docs:shortcuts` from src/core/shortcuts.js. Do not edit by hand: change the table and run it again. -->');
    lines.push('# Keyboard shortcuts', '');
    lines.push('Shortcuts are a desktop extra: most readers are on phones, so everything can also be done with the buttons. Press `?` anywhere for this list in the app.', '');
    lines.push('Single keys and sequences (`a`, `s`, `T S`…) work only when none of these is true:', '');
    IGNORED_WHEN.forEach(t => lines.push(`- ${t}`));
    lines.push('', 'Settings → Keyboard shortcuts turns the single keys off (WCAG 2.1.4). That also covers the book zoom keys `+`, `-` and `0`.', '');
    for (const group of GROUPS) {
        const entries = table.filter(e => e.group === group);
        if (!entries.length) continue;
        lines.push(`## ${group}`, '', '| Keys | What it does | Works when |', '| --- | --- | --- |');
        for (const e of entries) {
            const when = [CONTEXTS[e.context]?.label || e.context];
            if (e.needs) when.push(e.needs === 'ai' ? 'Ask AI is on' : 'Study questions are on');
            if (e.owner) when.push(`handled in \`${e.owner}\``);
            lines.push(`| \`${esc(keysText(e))}\` | ${esc(e.label)} | ${esc(when.join('; '))} |`);
        }
        lines.push('');
    }
    lines.push('## Esc does one thing per press', '', 'The lowest of these that is open closes; nothing else reacts to that press. Registered in `src/core/esc-layers.js`.', '');
    ESC_ORDER.forEach((s, i) => lines.push(`${i + 1}. ${s.text}`));
    lines.push('', '## Sequences', '', 'After `T` (or `T A`) a small hint lists what can come next. It waits a moment, and Esc cancels it. `T A` then `C`, `L` or `O` chooses Cloud, Local or Off, so nothing is sent or downloaded until a key is pressed.', '');
    lines.push('## Keys the app does not use', '');
    REJECTED_KEYS.forEach(r => lines.push(`- \`${r.keys}\`: ${r.reason}`));
    lines.push('', '## Changing this', '', '1. Edit the table in `src/core/shortcuts.js`.', '2. Add the action to `src/core/shortcut-actions.js` if it is an engine entry.', '3. Run `npm run docs:shortcuts`.', '4. `npm run test:unit` fails if two entries share a key where both are active, if a key is one the browser owns, or if this file is out of date.', '');
    return lines.join('\n');
}

// core/shortcuts-ui.js — The visible side of the keyboard shortcuts: the "?" list, the toast that says what a key did,
// the hint that waits for the next key of a sequence, the key hints in button tooltips, and the Settings switch.
// Everything shown here is generated from the table in shortcuts.js. initShortcuts() puts the parts together.

import { helpRows, hintFor } from './shortcuts.js';
import { registerEscLayer, ESC_RANK } from './esc-layers.js';
import { loadSettings, saveSettings } from './settings.js';
import { initShortcutsEngine } from './shortcuts-engine.js';
import { createActions } from './shortcut-actions.js';
import { createReadingKeys } from './reading-keys.js';
import { KNOWN_LANGS } from './langs.js';

/** The Settings switch. On by default (WCAG 2.1.4: a shortcut made of single characters can be turned off). */
export function shortcutsEnabled() { return loadSettings().keyboardShortcuts !== false; }

// Buttons that get their key in the tooltip: selector -> table entry id.
const HINTS = [
    ['#search-toggle', 'search'],
    ['#ai-btn', 'ask'],
    ['#study-btn', 'study'],
    ['#zen-mode-btn', 'fullscreen'],
    ['#settings-btn', 'settings'],
    ['#home-btn', 'go-home'],
    ['.view-toggle-btn[data-view="book"]', 'go-book'],
    ['.view-toggle-btn[data-view="scroll"]', 'go-scroll'],
];

/** 'Full screen (Esc to exit)' + 'F' -> 'Full screen (F, Esc to exit)'; 'Search' + '/' -> 'Search (/)'. */
export function withHint(base, hint) {
    if (!base) return hint ? `(${hint})` : '';
    const m = /^(.*?) \(([^)]*)\)$/.exec(base);
    return m ? `${m[1]} (${hint}, ${m[2]})` : `${base} (${hint})`;
}

const TOAST_MS = 2600;

function make(doc, tag, cls, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
}

const kbd = (doc, text) => make(doc, 'kbd', 'sc-k', text);

/** The parts a reader sees. Created on first use, so a page that never uses a shortcut gets no extra elements. */
export function createShortcutsUi({ doc = document, onOpenSettings = () => {}, getAvailability = () => ({}) } = {}) {
    let toastEl = null, toastTimer = null, chipEl = null;
    let dialog = null, backdrop = null, body = null, opener = null, offEsc = null;

    // ── Toast ───────────────────────────────────────────────────────────
    function toast(text) {
        if (!toastEl) {
            toastEl = make(doc, 'div', 'sc-toast');
            toastEl.id = 'shortcut-toast';
            toastEl.setAttribute('role', 'status');
            toastEl.setAttribute('aria-live', 'polite');
            toastEl.hidden = true;
            doc.body.appendChild(toastEl);
        }
        toastEl.textContent = '';
        toastEl.textContent = text;           // set again after clearing so a repeated message is announced again
        toastEl.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { toastEl.hidden = true; }, TOAST_MS);
    }

    // ── The hint that waits for the next key ────────────────────────────
    function showChip({ head, items }) {
        if (!chipEl) {
            chipEl = make(doc, 'div', 'sc-chip');
            chipEl.id = 'shortcut-chip';
            chipEl.setAttribute('role', 'status');
            chipEl.setAttribute('aria-live', 'polite');
            chipEl.hidden = true;
            doc.body.appendChild(chipEl);
        }
        const parts = [make(doc, 'span', 'sc-chip-head', head)];
        items.forEach((it, i) => {
            if (i) parts.push(make(doc, 'span', 'sc-chip-dot', '·'));
            if (it.cap) {      // two keys shown as one cap; the letters already typed are marked, the one still to press is underlined
                const cap = kbd(doc, '');
                cap.append(...[...it.cap].map((ch, n) => make(doc, 'span', n < (it.typed || 0) ? 'sc-typed' : 'sc-next', ch)));
                parts.push(cap, make(doc, 'span', 'sc-chip-label', it.label));
            } else {
                parts.push(kbd(doc, it.token.length === 1 ? it.token.toUpperCase() : it.token), make(doc, 'span', 'sc-chip-label', it.label));
            }
        });
        if (items.length) parts.push(make(doc, 'span', 'sc-chip-dot', '·'));
        parts.push(kbd(doc, 'Esc'), make(doc, 'span', 'sc-chip-label', 'cancel'));
        chipEl.replaceChildren(...parts);
        chipEl.hidden = false;
    }
    function hideChip() { if (chipEl) chipEl.hidden = true; }

    // ── The "?" list ────────────────────────────────────────────────────
    function renderRows() {
        const groups = helpRows(getAvailability());
        const nodes = [];
        for (const g of groups) {
            nodes.push(make(doc, 'h3', 'sc-group', g.title));
            for (const r of g.rows) {
                const row = make(doc, 'div', r.available ? 'sc-row' : 'sc-row sc-off');
                const label = make(doc, 'span', 'sc-label', r.label);
                if (r.note) label.append(' ', make(doc, 'span', 'sc-note', `(${r.note})`));
                const keys = make(doc, 'span', 'sc-keys');
                if (r.prefix) {
                    r.prefix.forEach(k => keys.appendChild(kbd(doc, k)));
                    keys.appendChild(make(doc, 'span', 'sc-then', 'then'));
                }
                r.keys.forEach(group => {
                    const wrap = make(doc, 'span', 'sc-keygroup');
                    group.forEach(k => wrap.appendChild(kbd(doc, k)));
                    keys.appendChild(wrap);
                });
                row.append(label, keys);
                nodes.push(row);
            }
        }
        body.replaceChildren(...nodes);
    }

    function build() {
        backdrop = make(doc, 'div', 'sc-backdrop');
        backdrop.hidden = true;
        dialog = make(doc, 'div', 'sc-dialog');
        dialog.id = 'shortcuts-help';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'shortcuts-help-title');
        dialog.hidden = true;

        const head = make(doc, 'div', 'sc-head');
        const title = make(doc, 'h2', 'sc-title', 'Keyboard shortcuts');
        title.id = 'shortcuts-help-title';
        const close = make(doc, 'button', 'sc-close', '×');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close');
        close.addEventListener('click', closeHelp);
        head.append(title, close);

        body = make(doc, 'div', 'sc-body');
        body.tabIndex = 0;                       // a scrolling area must be reachable by keyboard
        body.setAttribute('role', 'region');
        body.setAttribute('aria-label', 'Keyboard shortcuts');

        const foot = make(doc, 'p', 'sc-foot');
        foot.append('Single keys pause while you type or while a dialog is open. On a Mac, Ctrl is Cmd. ');
        const link = make(doc, 'button', 'sc-link', 'Turn off single keys in Settings');
        link.type = 'button';
        link.addEventListener('click', () => { closeHelp({ restoreFocus: false }); onOpenSettings(); });
        foot.appendChild(link);

        dialog.append(head, body, foot);
        backdrop.addEventListener('click', closeHelp);
        dialog.addEventListener('keydown', e => {
            // PgUp and PgDn scroll this list wherever focus is inside the dialog (the page behind pauses while a dialog is open).
            if ((e.key === 'PageDown' || e.key === 'PageUp') && !e.altKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                body.scrollTop += (e.key === 'PageDown' ? 1 : -1) * Math.max(40, body.clientHeight * 0.9);
                return;
            }
            if (e.key !== 'Tab') return;
            const items = [...dialog.querySelectorAll('button, [tabindex="0"]')];
            if (!items.length) return;
            const first = items[0], last = items[items.length - 1];
            if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
        });
        doc.body.append(backdrop, dialog);
        // Esc closes this dialog and nothing behind it (see esc-layers.js).
        offEsc = registerEscLayer({ id: 'shortcuts-help', rank: ESC_RANK.MODAL, isOpen: () => !!dialog && !dialog.hidden, close: () => closeHelp() });
    }

    function isHelpOpen() { return !!dialog && !dialog.hidden; }

    function openHelp() {
        if (!dialog) build();
        if (isHelpOpen()) return;
        opener = doc.activeElement;
        renderRows();
        backdrop.hidden = false;
        dialog.hidden = false;
        dialog.querySelector('.sc-close')?.focus();
    }

    function closeHelp({ restoreFocus = true } = {}) {
        if (!isHelpOpen()) return;
        dialog.hidden = true;
        backdrop.hidden = true;
        if (restoreFocus && opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
        opener = null;
    }

    return { toast, showChip, hideChip, openHelp, closeHelp, isHelpOpen, dispose() { offEsc?.(); } };
}

/** Puts the key in the tooltip of each header button (and aria-keyshortcuts), or takes it out when the switch is off. */
export function applyHints(enabled, doc = document) {
    for (const [selector, entryId] of HINTS) {
        const el = doc.querySelector(selector);
        if (!el) continue;
        if (el.dataset.scBase === undefined) el.dataset.scBase = el.getAttribute('title') || '';
        const base = el.dataset.scBase;
        const hint = hintFor(entryId);
        if (enabled && hint) {
            el.setAttribute('title', withHint(base, hint));
            // aria-keyshortcuts reads a space as "or", so a sequence (G then H) must not be written into it.
            if (hint.includes(' ')) el.removeAttribute('aria-keyshortcuts'); else el.setAttribute('aria-keyshortcuts', hint);
        } else {
            if (base) el.setAttribute('title', base); else el.removeAttribute('title');
            el.removeAttribute('aria-keyshortcuts');
        }
    }
}

/**
 * Starts the keyboard shortcuts: the engine, the actions, the list, the hints and the Settings switch.
 * @param {object} deps  openAsk, openStudy, closeStudy, peekHeader: from the panels and the header (app.js passes them)
 */
export function initShortcuts({ doc = document, openAsk, openStudy, closeStudy, peekHeader } = {}) {
    const availability = () => ({
        ai: !!doc.getElementById('ai-btn') && !doc.getElementById('ai-btn').hidden,
        study: !!doc.getElementById('study-btn') && !doc.getElementById('study-btn').hidden,
    });
    let actions = null;
    const reading = createReadingKeys({ doc, win: doc.defaultView || window, toast: t => ui.toast(t) });
    const ui = createShortcutsUi({ doc, getAvailability: availability, onOpenSettings: () => { actions?.settings(); doc.getElementById('toggle-shortcuts')?.focus(); } });
    actions = createActions({ doc, openAsk, openStudy, closeStudy, peekHeader, openHelp: ui.openHelp, toast: ui.toast, langs: KNOWN_LANGS, reading });
    // `page` keys work everywhere; `scroll` keys (J, K, R) only while Scroll view is the screen on show.
    const screenOn = id => { const el = doc.getElementById(id); return !!el && !!el.style.display && el.style.display !== 'none'; };
    const getContexts = () => (screenOn('scroll-container') ? ['page', 'scroll'] : ['page']);
    const engine = initShortcutsEngine({ doc, actions, isEnabled: shortcutsEnabled, getContexts, ui });

    const sw = doc.getElementById('toggle-shortcuts');
    if (sw) {
        sw.checked = shortcutsEnabled();
        sw.addEventListener('change', () => {
            saveSettings({ keyboardShortcuts: sw.checked });
            applyHints(sw.checked, doc);
            engine.cancel();
        });
    }
    doc.getElementById('shortcuts-help-btn')?.addEventListener('click', () => {
        // The list opens over Settings; the menu closes first so the list is not behind it.
        doc.getElementById('settings-btn')?.getAttribute('aria-expanded') === 'true' && doc.getElementById('settings-close')?.click();
        ui.openHelp();
    });
    applyHints(shortcutsEnabled(), doc);

    return { ui, actions, engine, reading, dispose() { engine.dispose(); ui.dispose(); reading.dispose(); } };
}

// core/shortcuts-engine.js — Listens for keys and runs the entries of the table in shortcuts.js that the engine owns
// (single keys and sequences like T then S). It does NOT handle Esc (esc-layers.js does) or the keys that components
// handle themselves (page turning, Enter in a box...).
//
// A key is ignored (see IGNORED_WHEN in shortcuts.js) when: the Settings switch is off, another handler already took
// it, an input method is composing, the key is held down, Ctrl/Cmd/Alt is down, a dialog is open, or focus is in a
// text box. That is what makes single plain keys safe: typing a question never triggers anything.

import { eventToken, matchToken, continuations, chipHead, SEQUENCE_TIMEOUT_MS } from './shortcuts.js';
import { registerEscLayer, unregisterEscLayer, isModalOpen, ESC_RANK } from './esc-layers.js';

// <input> types that take typed text. A checkbox, radio or button does not: after a switch is toggled with the
// keyboard its focus must not stop the shortcuts working.
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week']);
// Widgets that use plain letters themselves (type-ahead in menus and lists).
const LETTER_ROLES = ['textbox', 'searchbox', 'combobox', 'listbox', 'option', 'menu', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tree', 'treeitem', 'grid', 'spinbutton']
    .map(r => `[role="${r}"]`).join(', ');
const MODIFIER_TOKENS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Dead', 'Unidentified', 'Process']);

/** True when focus is somewhere a plain character belongs to the page element (a text box, a select, an editable area, a list widget). */
export function isTypingTarget(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') return TEXT_INPUT_TYPES.has(String(el.type || 'text').toLowerCase());
    if (el.isContentEditable) return true;
    return !!el.closest(`[contenteditable]:not([contenteditable="false"]), ${LETTER_ROLES}`);
}

/** Why this key press must be left alone, or null when the engine may use it. */
export function ignoreReason(e, { enabled = true, modalOpen = false } = {}) {
    if (!enabled) return 'switch-off';
    if (e.defaultPrevented) return 'handled';
    if (e.isComposing || e.keyCode === 229) return 'composing';
    if (e.repeat) return 'repeat';
    if (e.ctrlKey || e.metaKey || e.altKey || (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph'))) return 'modifier';
    if (modalOpen) return 'modal';
    if (isTypingTarget(e.target)) return 'typing';
    return null;
}

/**
 * @param {object} args
 * @param {Document} [args.doc]
 * @param {Record<string, (e: KeyboardEvent) => void>} args.actions   action name -> function (shortcut-actions.js)
 * @param {() => boolean} args.isEnabled                              the Settings switch
 * @param {() => string[]} [args.getContexts]                         the contexts active now (default: just 'page')
 * @param {{showChip: (model: {head: string, items: {token: string, label: string}[]}) => void, hideChip: () => void}} [args.ui]
 * @returns {{ cancel: () => void, pending: () => string[], dispose: () => void }}
 */
export function initShortcutsEngine({ doc = document, actions, isEnabled, getContexts = () => ['page'], ui = { showChip() {}, hideChip() {} } }) {
    let pending = [];
    let timer = null;

    function cancel() {
        pending = [];
        clearTimeout(timer);
        timer = null;
        ui.hideChip();
    }

    function arm() {
        clearTimeout(timer);
        const ms = pending.length <= 1 ? SEQUENCE_TIMEOUT_MS.second : SEQUENCE_TIMEOUT_MS.later;
        timer = setTimeout(cancel, ms);
        ui.showChip({ head: chipHead(pending), items: continuations(pending, getContexts()) });
    }

    function run(entry, e) {
        const fn = actions[entry.action];
        if (typeof fn !== 'function') return;
        try { fn(e, entry); } catch (err) { if (typeof console !== 'undefined') console.error('shortcut', entry.id, err); }
    }

    function onKeydown(e) {
        if (MODIFIER_TOKENS.has(e.key)) return;   // Shift alone (for "?") or Caps Lock must not cancel a half-typed sequence
        const reason = ignoreReason(e, { enabled: isEnabled(), modalOpen: isModalOpen() });
        if (reason) {
            if (pending.length && reason !== 'repeat') cancel();
            return;
        }
        const token = eventToken(e);
        if (!token) return;
        const r = matchToken(token, pending, getContexts());
        if (r.kind === 'run') {
            e.preventDefault();    // also stops Firefox's quick-find on "/"
            cancel();
            run(r.entry, e);
        } else if (r.kind === 'pending') {
            e.preventDefault();
            pending = r.pending;
            arm();
        } else if (pending.length) {
            cancel();
            if (token.length === 1) e.preventDefault();   // the wrong second key does nothing, instead of acting on its own
        }
    }

    // A half-typed sequence is the innermost thing Esc can cancel.
    registerEscLayer({ id: 'shortcut-pending', rank: ESC_RANK.PENDING, isOpen: () => pending.length > 0, close: cancel });
    doc.addEventListener('keydown', onKeydown);
    const win = doc.defaultView;
    if (win) win.addEventListener('blur', cancel);

    return {
        cancel,
        pending: () => [...pending],
        dispose() {
            cancel();
            doc.removeEventListener('keydown', onKeydown);
            if (win) win.removeEventListener('blur', cancel);
            unregisterEscLayer('shortcut-pending');
        },
    };
}

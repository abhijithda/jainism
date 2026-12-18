// core/theme.js — Light / Dark / Auto colour theme: applying it to the page and wiring the Settings control.
//
// The colours themselves are CSS custom properties in tokens.css. This file only decides which set shows:
//   - 'light' / 'dark': written on <html data-theme="...">, which wins over the device.
//   - 'auto' (the default): no data-theme attribute at all, so the CSS follows the device's own
//     prefers-color-scheme, live (switching the phone to night mode switches the app).
// Dark applies on screen only; print is always light (see tokens.css), so nothing here touches print.
// The choice is saved on this device only (it is not one of the synced preferences): a phone read at night and
// a computer used by day may reasonably differ. index.html also runs a three-line copy of applyTheme before the
// first paint, so a saved Dark choice doesn't flash white (keep the two in step).

import { loadSettings, saveSettings, THEMES } from './settings.js';

export { THEMES };

export const DARK_QUERY = '(prefers-color-scheme: dark)';

// The browser's address-bar / status-bar colour: the header's surface colour in each theme.
export const THEME_COLORS = { light: '#ffffff', dark: '#1c1f1e' };

function deviceIsDark() {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
    } catch (_) {
        return false;
    }
}

/** 'light' or 'dark': what actually shows for a saved choice ('auto' asks the device). */
export function resolveTheme(theme) {
    if (theme === 'dark' || theme === 'light') return theme;
    return deviceIsDark() ? 'dark' : 'light';
}

/** Puts `theme` on the page: the data-theme attribute (none for 'auto'), the theme-color meta and the Settings selects. */
export function applyTheme(theme = loadSettings().theme) {
    const t = THEMES.includes(theme) ? theme : 'auto';
    const root = document.documentElement;
    if (t === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', t);

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[resolveTheme(t)]);

    for (const id of ['theme-select', 'home-theme-select']) {
        const select = document.getElementById(id);
        if (select && select.value !== t) select.value = t;
    }
    return t;
}

let stopWatching = null;

/**
 * Wires the Settings control, applies the saved theme and follows the device while the choice is 'auto'.
 * Safe to call again (a test, a re-render): the previous wiring is removed first, so nothing is listened to twice.
 */
export function initThemeControl() {
    if (stopWatching) stopWatching();
    const undo = [];

    const select = document.getElementById('theme-select');
    if (select) {
        const onChange = () => {
            saveSettings({ theme: select.value });
            applyTheme(select.value);
        };
        select.addEventListener('change', onChange);
        undo.push(() => select.removeEventListener('change', onChange));
    }
    applyTheme();

    try {
        const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
        if (mq && mq.addEventListener) {
            const onDevice = () => { if (loadSettings().theme === 'auto') applyTheme('auto'); };
            mq.addEventListener('change', onDevice);
            undo.push(() => mq.removeEventListener('change', onDevice));
        }
    } catch (_) { /* no live following: the CSS still follows the device on its own, only the theme-color meta would lag */ }

    stopWatching = () => { undo.forEach(fn => fn()); stopWatching = null; };
}

// No manual CommonJS shim here: this file re-exports THEMES, and babel's ESM-to-CJS transform already makes
// every named export work in Jest (see the note at the end of paper-size.js).

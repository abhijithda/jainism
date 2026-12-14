// views/book/book-zoom.js — "View size" for the Book view: Fit both pages / Fit width / 100% / − and +.
//
// It only scales how the pages are SHOWN (the CSS `zoom` property on .book-shell, driven by the --book-zoom
// variable). The pages themselves are laid out at their normal size first, so in A4 and A3 the contents of every
// page, and the page numbers, are exactly the same at any zoom. In Auto (Dynamic) mode the page height follows the
// window at 100% (see book-view.css) and may differ slightly once zoomed, which is fine there.
//
// The bar below the page is outside .book-shell, so it never scales (it only gets as wide as the page). On a phone the control is hidden and the
// pages stay at 100% (pinch-zoom is native there).
//
// Remembered on this device (localStorage "bookZoom"). Nothing stored: in Full screen the default is Fit both pages
// (the projector case); in Auto (Dynamic) it is Fit both pages too, but only when that makes the page clearly bigger
// (AUTO_FIT_MIN), so a big screen is used and a laptop keeps its 100% page (shortened to fit the window, text not
// scaled down). In A4 and A3 the default is 100% (a real-size preview).

import { loadSettings } from '../../core/settings.js';
import { registerEscLayer, isModalOpen, ESC_RANK } from '../../core/esc-layers.js';

export const ZOOM_KEY = 'bookZoom';
export const ZOOM_STEPS = [0.5, 0.6, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
export const AUTO_FIT_MIN = 1.15;   // Auto with no choice: Fit both pages only if it grows the page by at least 15%
const PHONE_QUERY = '(max-width: 700px)';

/** "page" | "width" | "actual" | {custom: number}  ->  stored text, and back. Anything unreadable is "no choice". */
export function parseZoom(raw) {
    if (!raw) return null;
    if (raw === 'page' || raw === 'width' || raw === 'actual') return { mode: raw };
    const n = parseFloat(raw);
    if (Number.isFinite(n) && n >= ZOOM_STEPS[0] && n <= ZOOM_STEPS[ZOOM_STEPS.length - 1]) {
        return Math.abs(n - 1) < 0.005 ? { mode: 'actual' } : { mode: 'custom', value: n };
    }
    return null;
}

export function serializeZoom(pref) {
    if (!pref) return '';
    return pref.mode === 'custom' ? String(pref.value) : pref.mode;
}

/** The scale that makes `natural` (the page at 100%) fit `avail`. "page" fits both directions, "width" only across. */
export function fitScale(mode, natural, avail) {
    if (!(natural.w > 0) || !(natural.h > 0) || !(avail.w > 0) || !(avail.h > 0)) return 1;
    const byWidth = avail.w / natural.w;
    const byHeight = avail.h / natural.h;
    const s = mode === 'width' ? byWidth : Math.min(byWidth, byHeight);
    return Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], Math.max(ZOOM_STEPS[0], s));
}

/** The scale Auto uses when the reader has not chosen a size: the fit if it grows the page clearly, else 100%. */
export function defaultFitScale(fit) {
    return fit >= AUTO_FIT_MIN ? fit : 1;
}

/** The next size up (dir = 1) or down (dir = -1) from `current`, from the list of steps. */
export function stepZoom(current, dir) {
    const eps = 0.001;
    if (dir > 0) return ZOOM_STEPS.find(s => s > current + eps) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    return [...ZOOM_STEPS].reverse().find(s => s < current - eps) ?? ZOOM_STEPS[0];
}

export function percentText(scale) {
    return `${Math.round(scale * 100)}%`;
}

// ── In the page ───────────────────────────────────────────────────────────
let hooks = { reflow: () => {} };
let currentScale = 1;
let wired = false;

const isPhone = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches;
const bookActive = () => !!document.querySelector('#book-container.active');

function readPref() {
    try { return parseZoom(localStorage.getItem(ZOOM_KEY)); } catch { return null; }
}
function writePref(pref) {
    try {
        if (pref) localStorage.setItem(ZOOM_KEY, serializeZoom(pref));
        else localStorage.removeItem(ZOOM_KEY);
    } catch { /* private mode: the choice just isn't remembered */ }
}

/**
 * What applies right now: the reader's choice, else Fit both pages in Full screen, else (Auto only) Fit both pages
 * when it clearly grows the page (`implicit`: resolved in applyBookZoom), else 100%.
 */
function effectivePref() {
    if (isPhone()) return { mode: 'actual' };
    const chosen = readPref();
    if (chosen) return chosen;
    if (document.body.classList.contains('zen-mode')) return { mode: 'page' };
    const pinned = /^a[34]$/.test(document.body.dataset.paperSize || '');
    return pinned ? { mode: 'actual' } : { mode: 'page', implicit: true };
}

// --book-zoom lives on the container (not the shell) so the bar, which is a sibling, can follow the page width too.
const holder = () => document.getElementById('book-container') || document.querySelector('.book-shell');

function measure(shell, spread) {
    // Natural size = the page with no zoom and no short-screen height cap.
    document.body.classList.add('book-zoomed');
    holder().style.removeProperty('--book-zoom');
    const natural = { w: spread.offsetWidth, h: spread.offsetHeight };
    const container = document.getElementById('book-container');
    const header = document.querySelector('.app-header');
    const headerH = header && header.offsetHeight ? header.offsetHeight : 0;   // 0 in Full screen (header hidden)
    const pinned = /^a[34]$/.test(document.body.dataset.paperSize || '');
    const nav = document.querySelector('.book-nav');
    // top padding 20 + room under the page: pinned bar (A4/A3) or gap + bar + padding (Dynamic)
    const under = pinned ? 76 : 14 + (nav ? nav.offsetHeight : 47) + 32;
    const avail = {
        w: (container ? container.clientWidth : window.innerWidth) - 40,
        h: window.innerHeight - headerH - 20 - under,
    };
    return { natural, avail };
}

/** Works out the scale for the current choice and applies it. Returns the scale. */
export function applyBookZoom() {
    const shell = document.querySelector('.book-shell');
    const spread = document.getElementById('book-spread');
    if (!shell || !spread) return 1;
    let pref = effectivePref();
    let scale = 1;
    if (pref.mode !== 'actual') {
        const { natural, avail } = measure(shell, spread);
        scale = pref.mode === 'custom' ? pref.value : fitScale(pref.mode, natural, avail);
        if (pref.implicit) {
            scale = defaultFitScale(scale);
            if (scale === 1) pref = { mode: 'actual' };   // not worth it: keep the 100% page
        }
    }
    if (pref.mode === 'actual') {
        document.body.classList.remove('book-zoomed');
        holder().style.removeProperty('--book-zoom');
    } else {
        document.body.classList.add('book-zoomed');
        holder().style.setProperty('--book-zoom', String(Math.round(scale * 1000) / 1000));
    }
    currentScale = scale;
    syncMenu(pref);
    hooks.reflow();
    return scale;
}

function syncMenu(pref) {
    const menu = document.getElementById('book-zoom-menu');
    if (!menu) return;
    menu.querySelectorAll('[data-zoom]').forEach(row => {
        const on = row.dataset.zoom === pref.mode;
        row.setAttribute('aria-checked', String(on));
        row.classList.toggle('on', on);
    });
    const pct = document.getElementById('book-zoom-pct');
    if (pct) pct.textContent = percentText(currentScale);
}

function choose(pref) {
    writePref(pref);
    applyBookZoom();
}

function stepBy(dir) {
    const next = stepZoom(currentScale, dir);
    choose(Math.abs(next - 1) < 0.005 ? { mode: 'actual' } : { mode: 'custom', value: next });
}

function setMenuOpen(open) {
    const menu = document.getElementById('book-zoom-menu');
    const btn = document.getElementById('book-zoom-btn');
    if (!menu || !btn) return;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
}

/**
 * Wires the button and menu in the bar (call after the bar is built; safe to call again when it is rebuilt) and the
 * page-level listeners once.
 * @param {{reflow?: () => void}} options  reflow: called after the pages change size, to keep the reader on the same content
 */
export function initBookZoom({ reflow } = {}) {
    if (reflow) hooks = { reflow };
    const btn = document.getElementById('book-zoom-btn');
    const menu = document.getElementById('book-zoom-menu');
    if (btn && menu) {
        btn.addEventListener('click', e => { e.stopPropagation(); setMenuOpen(menu.hidden); });
        menu.addEventListener('click', e => {
            const row = e.target.closest('[data-zoom], [data-step]');
            if (!row) return;
            if (row.dataset.step) { stepBy(Number(row.dataset.step)); return; }
            setMenuOpen(false);
            choose({ mode: row.dataset.zoom });
        });
    }

    if (!wired) {
        wired = true;
        // Esc closes the size menu and nothing else (core/esc-layers.js).
        registerEscLayer({
            id: 'book-zoom-menu', rank: ESC_RANK.MENU,
            isOpen: () => { const m = document.getElementById('book-zoom-menu'); return !!m && !m.hidden; },
            close: () => setMenuOpen(false),
        });
        document.addEventListener('click', e => {
            const m = document.getElementById('book-zoom-menu');
            if (m && !m.hidden && !m.contains(e.target)) setMenuOpen(false);
        });
        document.addEventListener('keydown', e => {
            if (!bookActive() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || isPhone()) return;
            if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
            if (isModalOpen()) return;                                   // a dialog is open: its keys, not the book's
            if (loadSettings().keyboardShortcuts === false) return;     // these are single-character shortcuts: the Settings switch covers them (WCAG 2.1.4)
            if (e.key === '+' || e.key === '=') { e.preventDefault(); stepBy(1); }
            else if (e.key === '-' || e.key === '_') { e.preventDefault(); stepBy(-1); }
            else if (e.key === '0') { e.preventDefault(); choose({ mode: 'actual' }); }
        });
        // The fit follows the window, Full screen, and a paper-size or text-size change. One pending pass at a time
        // (a window drag fires many resize events), a moment after the last one.
        let timer = null;
        const again = () => {
            if (!bookActive()) return;
            clearTimeout(timer);
            timer = setTimeout(applyBookZoom, 60);
        };
        window.addEventListener('resize', again);
        window.addEventListener('pooja:layout-changed', again);
        if (typeof MutationObserver !== 'undefined') {
            let zen = document.body.classList.contains('zen-mode');
            new MutationObserver(() => {
                const now = document.body.classList.contains('zen-mode');
                if (now !== zen) { zen = now; again(); }   // only Full screen matters (our own class change must not loop)
            }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
    }
    applyBookZoom();
}

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, { ZOOM_KEY, ZOOM_STEPS, AUTO_FIT_MIN, parseZoom, serializeZoom, fitScale, defaultFitScale, stepZoom, percentText, initBookZoom, applyBookZoom });
}

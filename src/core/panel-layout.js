// core/panel-layout.js — What an open side panel (Ask AI, Study companion) does to the page. Both panels are
// `.ai-drawer`s and share this one layout, so they can never drift apart again.
//
// On a wide window the open panel pushes the page left instead of covering it: the header keeps the full width and
// the panel starts under it, so Study, Settings, Full screen, the ticks, share icons and video thumbnails stay in
// view. In the book view the pages are re-measured for the room that is left (book-view.js listens for the layout
// signal): A4 / A3 keep their real size and scroll sideways, Dynamic drops to one page when under TWO_PAGES_MIN is
// left (body.panel-single). On narrow windows and phones the panel is an overlay.
//
// It sets, on <body>: the classes panel-push / panel-single / panel-open and the variables --panel-push (the page's
// right margin), --panel-top (where the panel starts) and --panel-w (the panel's width). The CSS is panel-layout.css.
// Only one panel is open at a time (each panel closes the other when it opens).

import { loadSettings } from './settings.js';
import { notifyLayoutChanged } from './layout-signal.js';

export const PUSH_MIN_VIEWPORT = 1000;   // narrower windows keep the overlay: pushing would leave the page too little room
export const PUSH_MIN_CONTENT = 560;     // ...and so does a panel dragged so wide that less than this would be left for the page
export const TWO_PAGES_MIN = 900;        // Dynamic book view: with less room than this beside the panel, show one page, not two

const $ = id => document.getElementById(id);
const isShown = id => { const c = $(id); return !!c && getComputedStyle(c).display !== 'none'; };
const openPanel = () => document.querySelector('.ai-drawer:not([hidden])');

/** The open panel's width in px (the width is shared by both panels and saved in Settings). */
function panelWidth(d) {
    return parseInt(d?.style.getPropertyValue('--ai-width'), 10) || loadSettings().aiPanelWidth;
}

/**
 * What the open panel does to the page: `push` (the page makes room for it) and, in the Dynamic book view when the
 * room left is too small for two pages, `single` (one page; body.panel-single, see book-view.js).
 */
export function layoutWanted() {
    const none = { push: false, single: false };
    const d = openPanel();
    if (!d) return none;
    const scroll = isShown('scroll-container');
    const book = isShown('book-container');
    if (!scroll && !book) return none;
    const room = window.innerWidth - panelWidth(d);
    if (window.innerWidth < PUSH_MIN_VIEWPORT || room < PUSH_MIN_CONTENT) return none;
    const paper = document.body.dataset?.paperSize;
    const realPaper = paper === 'a4' || paper === 'a3';     // a real-size preview: never one page, it scrolls sideways
    return { push: true, single: book && !realPaper && room < TWO_PAGES_MIN };
}

/** The card at the top of the screen and where it is, so the page can be put back after it reflows. */
function readingAnchor() {
    const c = $('scroll-container');
    if (!c || typeof document.elementFromPoint !== 'function') return null;
    const r = c.getBoundingClientRect();
    const header = document.querySelector('.app-header');
    const y = (header ? header.getBoundingClientRect().bottom : 0) + 6;
    const card = document.elementFromPoint(Math.round(r.left + r.width / 2), y)?.closest?.('.card');
    return card ? { card, top: card.getBoundingClientRect().top } : null;
}
function restoreAnchor(a) {
    if (!a || !a.card.isConnected) return;
    const d = a.card.getBoundingClientRect().top - a.top;
    if (d) window.scrollBy(0, d);
}

/** How tall the sticky header is right now (0 when it is hidden, e.g. in full screen): the panel starts under it. */
function headerHeight() {
    const h = document.querySelector('.app-header');
    if (!h) return 0;
    const cs = getComputedStyle(h);
    return cs.display === 'none' || cs.position !== 'sticky' ? 0 : Math.max(0, Math.round(h.getBoundingClientRect().bottom));
}

/**
 * Sets (or clears) the page's right margin to the panel width (--panel-push), where the panel starts (--panel-top,
 * under the header, which keeps the full window width) and, for a Dynamic book with little room, body.panel-single.
 * Safe to call any time: it only acts when something changed. The book view is told to re-measure its pages.
 */
export function syncPanelLayout() {
    const body = document.body;
    const d = openPanel();
    const { push, single } = layoutWanted();
    const px = push ? `${panelWidth(d)}px` : '';
    const top = push ? `${headerHeight()}px` : '';
    const open = !!d;
    const panelW = open ? `${panelWidth(d)}px` : '';
    if (push === body.classList.contains('panel-push') && single === body.classList.contains('panel-single') && open === body.classList.contains('panel-open')
        && body.style.getPropertyValue('--panel-push') === px && body.style.getPropertyValue('--panel-top') === top
        && body.style.getPropertyValue('--panel-w') === panelW) return;
    const anchor = isShown('scroll-container') ? readingAnchor() : null;
    body.classList.toggle('panel-push', push);
    body.classList.toggle('panel-single', single);
    body.classList.toggle('panel-open', open);          // push or overlay: the Exit full screen button stands clear of the panel
    [['--panel-push', px], ['--panel-top', top], ['--panel-w', panelW]].forEach(([k, v]) => (v ? body.style.setProperty(k, v) : body.style.removeProperty(k)));
    restoreAnchor(anchor);
    if (isShown('book-container')) notifyLayoutChanged();   // the book re-measures its pages for the room it now has
}

let started = false;
const watched = new WeakSet();
let watcher = null;

/**
 * Called by each panel when it builds its drawer: the page then follows that panel's opening, closing and width, the
 * window's size, and which view is showing. Safe to call again for the second panel.
 */
export function watchPanel(drawer) {
    if (!started) {
        started = true;
        window.addEventListener('resize', syncPanelLayout);
        if (typeof MutationObserver !== 'undefined') {
            watcher = new MutationObserver(syncPanelLayout);
            ['scroll-container', 'book-container'].forEach(id => { const c = $(id); if (c) watcher.observe(c, { attributes: true, attributeFilter: ['style'] }); });
            // A4 / A3 <-> Dynamic, and full screen (zen-mode hides the header, so the panel starts at the top). syncPanelLayout
            // only acts when something changed, so its own class changes on the body do not loop.
            watcher.observe(document.body, { attributes: true, attributeFilter: ['data-paper-size', 'class'] });
        }
    }
    if (drawer && watcher && !watched.has(drawer)) {
        watched.add(drawer);
        watcher.observe(drawer, { attributes: true, attributeFilter: ['style', 'hidden'] });
    }
}

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, { layoutWanted, syncPanelLayout, watchPanel, PUSH_MIN_VIEWPORT, PUSH_MIN_CONTENT, TWO_PAGES_MIN });
}

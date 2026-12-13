// core/esc-layers.js — One Esc press does ONE thing: the innermost open layer closes, nothing else.
//
// Every part of the page that Esc can close (a dialog, a menu, full screen, a panel...) registers a "layer":
//     registerEscLayer({ id, rank, isOpen, close })
// ONE listener (installed on first registration, on window in the capture phase, so it runs before any other
// key handler) looks at the layers that are open, takes the one with the LOWEST rank, closes it, and stops the
// event. Nothing else sees that press, so a press can never close a menu AND leave full screen AND close a panel.
//
// The order (lowest rank first) is the model the Study panel always had, now for the whole app:
//    0  dialogs and modals (help list, share, video, AI setup) — nothing behind them reacts
//    1  a half-typed key sequence (T…)
//   10  Study: a "Delete?" question is cancelled
//   11  Study: the answer box is left (the typed text stays)
//   12  a panel with focus INSIDE it closes (before any menu or full screen)
//   20  search results / the phone search bar
//   25  a list inside a menu (the language list in Settings): it closes before the menu around it
//   30  menus and popups (Settings, progress, book zoom, account)
//   35  the header peeked in with a key (/ or ,) while in full screen: it hides again
//   40  full screen is left
//   50  a panel with focus ELSEWHERE closes, only when nothing above it was open
// Real browser fullscreen: the browser itself swallows the first Esc (the page never gets a keydown), and the
// 'fullscreenchange' handler in header.js ends full screen mode, so that press also does exactly one thing.
//
// A layer's `rank` may be a function (event) => number, for a layer whose place depends on where focus is.
// `isOpen(event)` / `close(event)` get the keydown event so a layer can look at e.target.

export const ESC_RANK = Object.freeze({
    MODAL: 0,
    PENDING: 1,
    PANEL_CONFIRM: 10,
    PANEL_BOX: 11,
    PANEL_FOCUSED: 12,
    SEARCH: 20,
    SUBMENU: 25,
    MENU: 30,
    PEEK: 35,
    FULL_SCREEN: 40,
    PANEL: 50,
});

// The registry lives on window, not in this module, so a second copy of the module (hot reload, a test that loads it
// in isolation) shares the same layers and the one listener still sees all of them.
const fallback = { layers: new Map(), seq: 0 };
const registry = () => (typeof window === 'undefined' ? fallback : (window.__escLayers ||= { layers: new Map(), seq: 0 }));

const rankOf = (layer, e) => (typeof layer.rank === 'function' ? layer.rank(e) : layer.rank);
const openNow = (layer, e) => { try { return !!layer.isOpen(e); } catch (_) { return false; } };

/**
 * Adds (or replaces, same id) a layer. Returns a function that removes it.
 * @param {{id: string, rank: number|((e: KeyboardEvent) => number), isOpen: (e?: KeyboardEvent) => boolean, close: (e?: KeyboardEvent) => void}} layer
 */
export function registerEscLayer({ id, rank, isOpen, close }) {
    install();
    const reg = registry();
    const entry = { id, rank, isOpen, close, seq: ++reg.seq };
    reg.layers.set(id, entry);
    // Removes this registration only: if the same id was registered again since (a module re-initialised), that one stays.
    return () => { if (reg.layers.get(id) === entry) reg.layers.delete(id); };
}

export function unregisterEscLayer(id) { registry().layers.delete(id); }

/** The layer an Esc press would close now (lowest rank; the newest wins a tie), or null. */
export function topEscLayer(e) {
    let best = null;
    let bestRank = Infinity;
    for (const layer of registry().layers.values()) {
        if (!openNow(layer, e)) continue;
        const r = rankOf(layer, e);
        if (r < bestRank || (r === bestRank && best && layer.seq > best.seq)) { best = layer; bestRank = r; }
    }
    return best;
}

/** True while a dialog/modal layer (rank 0) is open: single-key shortcuts pause then. */
export function isModalOpen() {
    for (const layer of registry().layers.values()) {
        if (rankOf(layer) === ESC_RANK.MODAL && openNow(layer)) return true;
    }
    return false;
}

/** Ids of the open layers, in the order Esc would close them (for tests and debugging). */
export function openEscLayers(e) {
    return [...registry().layers.values()]
        .filter(l => openNow(l, e))
        .sort((a, b) => rankOf(a, e) - rankOf(b, e) || b.seq - a.seq)
        .map(l => l.id);
}

/** Handles one keydown. Returns the id of the layer it closed, or null when Esc was not ours. */
export function handleEscape(e) {
    if (!e || e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return null;   // 229: Esc that cancels an IME composition
    const layer = topEscLayer(e);
    if (!layer) return null;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    layer.close(e);
    return layer.id;
}

/** Forgets every layer (tests). */
export function resetEscLayers() { registry().layers.clear(); }

// ── The one listener ─────────────────────────────────────────────────────
// Kept on window under a name, so a second copy of this module (hot reload, a test that re-requires it) replaces the
// first one's listener instead of stacking another.
function install() {
    if (typeof window === 'undefined') return;
    if (window.__escLayersListener) window.removeEventListener('keydown', window.__escLayersListener, true);
    window.__escLayersListener = handleEscape;
    window.addEventListener('keydown', handleEscape, true);
}

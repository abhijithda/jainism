// core/reading-keys.js — J, K and R in Scroll view: move from card to card and mark the current one read, without the mouse.
//
// The "current card" is the one at the READING LINE: the first card (a block with a read tick) whose bottom edge is below a
// line a little under the header. It follows ordinary scrolling (arrows, Space, PgDn), so there is no separate pointer to
// keep in step. J and K scroll so that the next or previous card starts exactly at that line; after that the card there is
// the current one. R presses that card's own read tick, so everything the tick does (progress count, sync, Study
// nudge) happens as usual.
//
// The card that R would mark gets an outline and a bar ("keyboard mode"). It appears when J, K or R is used and goes away
// when the mouse or touch is used, so people who never use the keys never see it.

const MARK = 'kb-current';
const MOUSE_PX = 4;      // a pointer has to travel this far (in px, since the last event) to count as the mouse being used

/**
 * @param {object} [args]
 * @param {Document} [args.doc]
 * @param {Window} [args.win]
 * @param {(text: string) => void} [args.toast]
 * @param {() => boolean} [args.isTrackingOn]   are the read ticks switched on (Settings → Read tracking)?
 * @param {() => boolean} [args.isStudyNudged]  is the Study "Test yourself" nudge showing right now?
 */
export function createReadingKeys({
    doc = document, win = window, toast = () => {},
    isTrackingOn = () => doc.body.classList.contains('show-read-tracking'),
    isStudyNudged = () => { const n = doc.getElementById('study-nudge'); return !!n && !n.hidden; },
} = {}) {
    let keyboardMode = false;
    let marked = null;
    let raf = 0;
    let lastPointer = null;

    const container = () => doc.getElementById('scroll-container');
    /** Scroll view is the screen on show (app.js gives the containers an inline display). */
    const active = () => { const c = container(); return !!c && !!c.style.display && c.style.display !== 'none'; };

    const shown = el => {
        for (let n = el; n && n !== doc.body; n = n.parentElement) {
            if (n.hidden || win.getComputedStyle(n).display === 'none') return false;
        }
        return true;
    };
    const cards = () => [...container().querySelectorAll('.block-row')].filter(r => r.querySelector('.read-tick') && shown(r));

    /** Where the reading line is, in px from the top of the window: just under the header when there is one. */
    const line = () => {
        const header = doc.querySelector('.app-header');
        const inset = header && win.getComputedStyle(header).display !== 'none' ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
        return inset + 16;
    };
    const currentIndex = list => {
        const l = line();
        const i = list.findIndex(r => r.getBoundingClientRect().bottom > l + 1);
        return i === -1 ? list.length - 1 : i;
    };

    function setMarker(row) {
        if (marked && marked !== row) { marked.classList.remove(MARK); marked.removeAttribute('aria-current'); }
        marked = row || null;
        if (marked) { marked.classList.add(MARK); marked.setAttribute('aria-current', 'true'); }
    }

    function clear() {
        keyboardMode = false;
        setMarker(null);
    }

    /** Moves the marker to the card at the reading line (called while scrolling in keyboard mode). */
    function refresh() {
        raf = 0;
        if (!keyboardMode || !active()) return;
        const list = cards();
        setMarker(list.length ? list[currentIndex(list)] : null);
    }
    const schedule = () => {
        if (!keyboardMode || raf) return;
        if (typeof win.requestAnimationFrame === 'function') raf = win.requestAnimationFrame(refresh); else refresh();
    };

    function scrollTo(row) {
        const delta = row.getBoundingClientRect().top - line();
        if (typeof win.scrollBy === 'function') win.scrollBy({ top: delta, left: 0, behavior: 'auto' });
    }

    /** J (dir = 1) or K (dir = -1). K first goes back to the top of a card you are in the middle of. */
    function move(dir) {
        if (!active()) return false;
        const list = cards();
        if (!list.length) return false;
        keyboardMode = true;
        lastPointer = null;
        let i = currentIndex(list);
        const inside = list[i].getBoundingClientRect().top - line() < -8;
        if (dir > 0) i = Math.min(list.length - 1, i + 1);
        else if (!inside) i = Math.max(0, i - 1);
        scrollTo(list[i]);
        setMarker(list[i]);
        return true;
    }

    /** R: presses the current card's read tick. */
    function toggleRead() {
        if (!active()) return false;
        if (!isTrackingOn()) { toast('Read ticks are off. Press T then R to turn them on.'); return true; }
        const list = cards();
        if (!list.length) return false;
        keyboardMode = true;
        lastPointer = null;
        const row = list[currentIndex(list)];
        setMarker(row);
        const tick = row.querySelector('.read-tick');
        tick.click();
        const id = row.querySelector('.block-id')?.textContent?.trim();
        if (tick.classList.contains('read')) toast(`Marked read${id ? ` (${id})` : ''}${isStudyNudged() ? '. Press S to test yourself' : ''}`);
        else toast(`Marked unread${id ? ` (${id})` : ''}`);
        return true;
    }

    // Using the mouse or touch ends keyboard mode. A pointer that merely sits there while the page scrolls under it does not.
    const onPointerMove = e => {
        const p = [e.screenX, e.screenY];
        if (lastPointer && Math.abs(p[0] - lastPointer[0]) + Math.abs(p[1] - lastPointer[1]) >= MOUSE_PX) clear();
        lastPointer = p;
    };
    win.addEventListener('pointerdown', clear, true);
    win.addEventListener('wheel', clear, { passive: true, capture: true });
    win.addEventListener('pointermove', onPointerMove, true);
    win.addEventListener('scroll', schedule, { passive: true, capture: true });

    return {
        next: () => move(1),
        prev: () => move(-1),
        toggleRead,
        clear,
        refresh,
        current: () => marked,
        isKeyboardMode: () => keyboardMode,
        dispose() {
            clear();
            win.removeEventListener('pointerdown', clear, true);
            win.removeEventListener('wheel', clear, { capture: true });
            win.removeEventListener('pointermove', onPointerMove, true);
            win.removeEventListener('scroll', schedule, { capture: true });
        },
    };
}

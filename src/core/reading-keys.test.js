const { createReadingKeys } = require('./reading-keys');

// jsdom has no layout, so each card's position is a number we set: top = where its top edge is relative to the window.
function build({ tops = [100, 400, 800, 1200], heights = 250, header = 56, scrollDisplay = 'flex' } = {}) {
    document.body.innerHTML = `
        <header class="app-header"></header>
        <div id="scroll-container" style="display:${scrollDisplay}">
            ${tops.map((_, i) => `<div class="block-row answer" id="b${i}"><span class="block-id">A-${i + 1}</span><p>text</p><button class="read-tick" data-block-id="b${i}"></button></div>`).join('')}
            <div class="block-row media-only" id="nt"><p>no tick here</p></div>
        </div>`;
    const state = { scroll: 0, tops: [...tops] };
    const rect = (top, h) => ({ top, bottom: top + h, left: 0, right: 100, width: 100, height: h });
    document.querySelectorAll('.block-row').forEach((row, i) => {
        row.getBoundingClientRect = () => rect((state.tops[i] ?? 99999) - state.scroll, heights);
    });
    document.querySelector('.app-header').getBoundingClientRect = () => rect(0, header);
    const win = window;
    win.scrollBy = jest.fn(({ top }) => { state.scroll += top; });
    document.querySelectorAll('.read-tick').forEach(t => t.addEventListener('click', () => { t.classList.toggle('read'); }));
    return state;
}
const toasts = [];
const make = (extra = {}) => createReadingKeys({ doc: document, win: window, toast: t => toasts.push(t), isTrackingOn: () => true, isStudyNudged: () => false, ...extra });
let keys;
beforeEach(() => { toasts.length = 0; });
afterEach(() => { if (keys) keys.dispose(); keys = null; });

describe('the current card is the one at the reading line, just under the header', () => {
    test('J jumps to the next card and puts its top exactly at the line; the marker goes there', () => {
        const st = build();                    // line = 56 + 16 = 72; card 0 spans 100..350, so card 0 is current
        keys = make();
        expect(keys.next()).toBe(true);
        expect(st.scroll).toBe(400 - 72);      // card 1 starts at the line
        expect(keys.current().id).toBe('b1');
        expect(keys.current().classList.contains('kb-current')).toBe(true);
        expect(keys.current().getAttribute('aria-current')).toBe('true');
        keys.next();
        expect(keys.current().id).toBe('b2');
        expect(document.querySelectorAll('.kb-current')).toHaveLength(1);
    });

    test('J at the last card stays on it', () => {
        build();
        keys = make();
        for (let i = 0; i < 8; i++) keys.next();
        expect(keys.current().id).toBe('b3');
    });

    test('K goes to the top of a card you are in the middle of first, then to the one before', () => {
        const st = build();
        keys = make();
        st.scroll = 500;                        // reading line is now inside card 1 (400..650 -> -100..150 on screen)
        keys.prev();
        expect(keys.current().id).toBe('b1');   // back to the top of this card
        expect(st.scroll).toBe(400 - 72);
        keys.prev();
        expect(keys.current().id).toBe('b0');   // already at its top: the previous card
        expect(st.scroll).toBe(100 - 72);
    });

    test('cards without a tick and cards that are hidden (a search filter) are skipped', () => {
        const st = build();
        document.getElementById('b1').style.display = 'none';
        keys = make();
        keys.next();
        expect(keys.current().id).toBe('b2');
        expect(document.getElementById('nt').classList.contains('kb-current')).toBe(false);
        expect(st.scroll).toBe(800 - 72);
    });

    test('with no header (full screen) the line is 16px from the top', () => {
        const st = build();
        document.querySelector('.app-header').style.display = 'none';
        keys = make();
        keys.next();
        expect(st.scroll).toBe(400 - 16);
    });

    test('J, K and R do nothing outside Scroll view', () => {
        build({ scrollDisplay: 'none' });
        keys = make();
        expect(keys.next()).toBe(false);
        expect(keys.prev()).toBe(false);
        expect(keys.toggleRead()).toBe(false);
        expect(document.querySelectorAll('.kb-current')).toHaveLength(0);
    });
});

describe('R marks the current card read, unread on the next press', () => {
    test('presses the card\'s own tick and says which card', () => {
        build();
        keys = make();
        keys.toggleRead();
        expect(document.querySelector('#b0 .read-tick').classList.contains('read')).toBe(true);
        expect(toasts).toEqual(['Marked read (A-1)']);
        expect(keys.current().id).toBe('b0');
        keys.toggleRead();
        expect(document.querySelector('#b0 .read-tick').classList.contains('read')).toBe(false);
        expect(toasts[1]).toBe('Marked unread (A-1)');
    });

    test('after J it marks the card J landed on', () => {
        build();
        keys = make();
        keys.next();
        keys.toggleRead();
        expect(document.querySelector('#b1 .read-tick').classList.contains('read')).toBe(true);
        expect(document.querySelector('#b0 .read-tick').classList.contains('read')).toBe(false);
    });

    test('says so when the Study question is waiting', () => {
        build();
        keys = make({ isStudyNudged: () => true });
        keys.toggleRead();
        expect(toasts).toEqual(['Marked read (A-1). Press S to test yourself']);
    });

    test('with read ticks off, it presses nothing and says how to turn them on', () => {
        build();
        keys = make({ isTrackingOn: () => false });
        keys.toggleRead();
        expect(document.querySelector('#b0 .read-tick').classList.contains('read')).toBe(false);
        expect(toasts).toEqual(['Read ticks are off. Press T then R to turn them on.']);
    });

    test('the read tick sends the usual event so the Study nudge and sync hear about it', () => {
        build();
        keys = make();
        const real = document.querySelector('#b0 .read-tick');
        const heard = jest.fn();
        real.addEventListener('click', heard);
        keys.toggleRead();
        expect(heard).toHaveBeenCalledTimes(1);
    });
});

describe('keyboard mode: the marker follows your scrolling and goes away when the mouse is used', () => {
    test('while scrolling with the keyboard the marker moves to the card at the line', () => {
        const st = build();
        keys = make();
        keys.next();                            // keyboard mode on, card 1
        st.scroll = 700;                        // arrow keys scrolled: card 2 (800..1050 -> 100..350) is at the line
        keys.refresh();
        expect(keys.current().id).toBe('b2');
        expect(document.querySelectorAll('.kb-current')).toHaveLength(1);
    });

    test('with no keyboard use the marker never appears, even while scrolling', () => {
        const st = build();
        keys = make();
        st.scroll = 700;
        window.dispatchEvent(new Event('scroll'));
        keys.refresh();
        expect(document.querySelectorAll('.kb-current')).toHaveLength(0);
    });

    test('a click, a touch or the wheel ends keyboard mode', () => {
        build();
        keys = make();
        for (const type of ['pointerdown', 'wheel']) {
            keys.next();
            expect(document.querySelectorAll('.kb-current')).toHaveLength(1);
            window.dispatchEvent(new Event(type));
            expect(document.querySelectorAll('.kb-current')).toHaveLength(0);
            expect(keys.isKeyboardMode()).toBe(false);
        }
    });

    test('a mouse that really moves ends it; one that only sits there while the page scrolls does not', () => {
        build();
        keys = make();
        const move = (x, y) => { const e = new Event('pointermove'); e.screenX = x; e.screenY = y; window.dispatchEvent(e); };
        keys.next();
        move(300, 300);                         // first sighting after the key: remembered, not counted
        move(300, 300);
        move(301, 300);
        expect(keys.isKeyboardMode()).toBe(true);
        move(340, 320);
        expect(keys.isKeyboardMode()).toBe(false);
    });

    test('dispose removes the marker and the listeners', () => {
        build();
        keys = make();
        keys.next();
        keys.dispose();
        expect(document.querySelectorAll('.kb-current')).toHaveLength(0);
        keys.next();                            // still callable, but no listeners remain to end it
        keys = null;
    });
});

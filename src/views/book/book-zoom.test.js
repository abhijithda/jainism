const {
    ZOOM_KEY, ZOOM_STEPS, AUTO_FIT_MIN, parseZoom, serializeZoom, fitScale, defaultFitScale, stepZoom, percentText, initBookZoom, applyBookZoom,
} = require('./book-zoom');

describe('parseZoom / serializeZoom', () => {
    test('reads the three modes and a custom size; 1 means actual size', () => {
        expect(parseZoom('page')).toEqual({ mode: 'page' });
        expect(parseZoom('width')).toEqual({ mode: 'width' });
        expect(parseZoom('actual')).toEqual({ mode: 'actual' });
        expect(parseZoom('1.25')).toEqual({ mode: 'custom', value: 1.25 });
        expect(parseZoom('1')).toEqual({ mode: 'actual' });
    });
    test('nothing, rubbish and out-of-range values mean "no choice"', () => {
        expect(parseZoom(null)).toBeNull();
        expect(parseZoom('')).toBeNull();
        expect(parseZoom('banana')).toBeNull();
        expect(parseZoom('0.1')).toBeNull();
        expect(parseZoom('9')).toBeNull();
    });
    test('writes back what it reads', () => {
        ['page', 'width', 'actual', '1.5'].forEach(raw => expect(serializeZoom(parseZoom(raw))).toBe(raw));
        expect(serializeZoom(null)).toBe('');
    });
});

describe('fitScale', () => {
    const natural = { w: 960, h: 679 };
    test('Fit both pages is limited by whichever side is tighter', () => {
        expect(fitScale('page', natural, { w: 1880, h: 900 })).toBeCloseTo(900 / 679, 5);      // height is tighter
        expect(fitScale('page', natural, { w: 1000, h: 2000 })).toBeCloseTo(1000 / 960, 5);    // width is tighter
    });
    test('Fit width only looks across', () => {
        expect(fitScale('width', natural, { w: 1800, h: 300 })).toBeCloseTo(1800 / 960, 5);
    });
    test('stays between the smallest and largest step, and ignores sizes it cannot measure', () => {
        expect(fitScale('width', natural, { w: 100000, h: 10 })).toBe(ZOOM_STEPS[ZOOM_STEPS.length - 1]);
        expect(fitScale('page', natural, { w: 10, h: 10 })).toBe(ZOOM_STEPS[0]);
        expect(fitScale('page', { w: 0, h: 0 }, { w: 800, h: 600 })).toBe(1);
        expect(fitScale('page', natural, { w: 0, h: 600 })).toBe(1);
    });
});

describe('stepZoom', () => {
    test('moves to the next step up or down, and stops at the ends', () => {
        expect(stepZoom(1, 1)).toBe(1.1);
        expect(stepZoom(1, -1)).toBe(0.9);
        expect(stepZoom(1.337, 1)).toBe(1.5);       // from an in-between "fit" size
        expect(stepZoom(1.337, -1)).toBe(1.25);
        expect(stepZoom(3, 1)).toBe(3);
        expect(stepZoom(0.5, -1)).toBe(0.5);
    });
    test('defaultFitScale: Auto with no choice uses the fit only when it grows the page clearly', () => {
        expect(defaultFitScale(1.5)).toBe(1.5);
        expect(defaultFitScale(AUTO_FIT_MIN)).toBe(AUTO_FIT_MIN);
        expect(defaultFitScale(1.1)).toBe(1);        // a small gain is not worth changing the page
        expect(defaultFitScale(0.7)).toBe(1);        // never shrinks (a short window shortens the page instead)
    });

    test('percentText', () => {
        expect(percentText(1)).toBe('100%');
        expect(percentText(1.337)).toBe('134%');
    });
});

// ── In the page (jsdom has no layout, so sizes are 0 and fits fall back to 100%; the choice logic is what is tested)
function setup({ zen = false, paper = '' } = {}) {
    localStorage.clear();
    document.body.className = zen ? 'zen-mode' : '';
    if (paper) document.body.dataset.paperSize = paper; else delete document.body.dataset.paperSize;
    document.body.innerHTML = `
        <div id="book-container" class="active">
            <div class="book-shell"><div class="book-spread" id="book-spread"></div></div>
            <div class="book-nav">
                <div class="book-zoom">
                    <button id="book-zoom-btn" aria-expanded="false"></button>
                    <div id="book-zoom-menu" hidden>
                        <button data-zoom="page"></button><button data-zoom="width"></button><button data-zoom="actual" aria-checked="true"></button>
                        <button data-step="-1"></button><b id="book-zoom-pct">100%</b><button data-step="1"></button>
                    </div>
                </div>
            </div>
        </div>`;
    const reflow = jest.fn();
    initBookZoom({ reflow });
    return { reflow, menu: document.getElementById('book-zoom-menu'), btn: document.getElementById('book-zoom-btn') };
}
const key = (k, extra = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
const container = () => document.getElementById('book-container');

describe('the View size button and menu', () => {
    test('the button opens and closes the menu; a click elsewhere or Escape closes it', () => {
        const { menu, btn } = setup();
        btn.click();
        expect(menu.hidden).toBe(false);
        expect(btn.getAttribute('aria-expanded')).toBe('true');
        document.body.click();
        expect(menu.hidden).toBe(true);
        btn.click();
        key('Escape');
        expect(menu.hidden).toBe(true);
    });

    test('choosing a size is remembered on this device and closes the menu', () => {
        const { menu, btn } = setup();
        btn.click();
        menu.querySelector('[data-zoom="width"]').click();
        expect(localStorage.getItem(ZOOM_KEY)).toBe('width');
        expect(menu.hidden).toBe(true);
        expect(document.body.classList.contains('book-zoomed')).toBe(true);
        btn.click();
        menu.querySelector('[data-zoom="actual"]').click();
        expect(localStorage.getItem(ZOOM_KEY)).toBe('actual');
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
        expect(container().style.getPropertyValue('--book-zoom')).toBe('');
    });

    test('the pages are told to re-flow (keep the reader on the same content) each time the size is applied', () => {
        const { reflow, btn, menu } = setup();
        reflow.mockClear();
        btn.click();
        menu.querySelector('[data-zoom="page"]').click();
        expect(reflow).toHaveBeenCalled();
    });
});

describe('keys', () => {
    test('+ and - step through the sizes, 0 goes back to 100%', () => {
        setup();
        key('+');
        expect(localStorage.getItem(ZOOM_KEY)).toBe('1.1');
        expect(container().style.getPropertyValue('--book-zoom')).toBe('1.1');
        expect(document.getElementById('book-zoom-pct').textContent).toBe('110%');
        key('-'); key('-');
        expect(localStorage.getItem(ZOOM_KEY)).toBe('0.9');
        key('0');
        expect(localStorage.getItem(ZOOM_KEY)).toBe('actual');
    });

    test('typing in a box, holding Ctrl/Cmd (the browser\'s own zoom) or being off the Book view does nothing', () => {
        setup();
        const input = document.createElement('input');
        document.body.appendChild(input);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
        key('+', { ctrlKey: true });
        key('=', { metaKey: true });
        container().classList.remove('active');
        key('+');
        expect(localStorage.getItem(ZOOM_KEY)).toBeNull();
    });
});

describe('the Keyboard shortcuts switch in Settings', () => {
    test('+ - 0 are single-character shortcuts, so switching the shortcuts off switches them off too (WCAG 2.1.4)', () => {
        setup();
        localStorage.setItem('settings', JSON.stringify({ keyboardShortcuts: false }));
        key('+'); key('-'); key('0');
        expect(localStorage.getItem(ZOOM_KEY)).toBeNull();
        localStorage.setItem('settings', JSON.stringify({ keyboardShortcuts: true }));
        key('+');
        expect(localStorage.getItem(ZOOM_KEY)).toBe('1.1');
    });

    test('+ - 0 pause while a dialog is open', () => {
        setup();
        const { registerEscLayer, ESC_RANK } = require('../../core/esc-layers.js');
        const open = { v: true };
        const off = registerEscLayer({ id: 'test-dialog', rank: ESC_RANK.MODAL, isOpen: () => open.v, close: () => {} });
        key('+');
        expect(localStorage.getItem(ZOOM_KEY)).toBeNull();
        open.v = false;
        key('+');
        expect(localStorage.getItem(ZOOM_KEY)).toBe('1.1');
        off();
    });

    test('Esc closes the size menu through the Esc layers, and does nothing when it is shut', () => {
        const { btn, menu } = setup();
        btn.click();
        expect(menu.hidden).toBe(false);
        const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(e);
        expect(menu.hidden).toBe(true);
        expect(e.defaultPrevented).toBe(true);
        const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(again);
        expect(again.defaultPrevented).toBe(false);
    });
});

// jsdom has no layout, so give the page, the window and the bar the sizes of a real screen.
function fakeScreen({ width = 1920, height = 1080 } = {}) {
    const def = (el, props) => Object.entries(props).forEach(([k, v]) => Object.defineProperty(el, k, { configurable: true, value: v }));
    def(document.getElementById('book-spread'), { offsetWidth: 960, offsetHeight: 679 });
    def(container(), { clientWidth: width });
    def(document.querySelector('.book-nav'), { offsetHeight: 47 });
    window.innerHeight = height;
    window.innerWidth = width;
}
const zoomVar = () => container().style.getPropertyValue('--book-zoom');
const checked = () => [...document.querySelectorAll('[data-zoom]')].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.dataset.zoom);

describe('defaults', () => {
    test('in Full screen it is Fit both pages, until the reader chooses 100%', () => {
        setup({ zen: true });
        expect(document.body.classList.contains('book-zoomed')).toBe(true);       // Fit both pages (a size of 1 here: no layout in jsdom)
        localStorage.setItem(ZOOM_KEY, 'actual');
        applyBookZoom();
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
    });

    test('in Auto with no layout to measure it stays at 100%', () => {
        setup();
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
    });

    test('in Auto on a big screen, with no choice, it is Fit both pages (and the menu says so)', () => {
        setup();
        fakeScreen({ width: 1920, height: 1080 });
        const scale = applyBookZoom();
        expect(scale).toBeGreaterThan(1.4);
        expect(document.body.classList.contains('book-zoomed')).toBe(true);
        expect(Number(zoomVar())).toBeCloseTo(scale, 2);
        expect(checked()).toEqual(['page']);
        expect(localStorage.getItem(ZOOM_KEY)).toBeNull();                         // a default, not a stored choice
    });

    test('in Auto on a window where the gain is small (a laptop) it stays at 100%', () => {
        setup();
        fakeScreen({ width: 1366, height: 800 });                                  // fit would be about 1.01
        expect(applyBookZoom()).toBe(1);
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
        expect(zoomVar()).toBe('');
        expect(checked()).toEqual(['actual']);
    });

    test('a short window is never shrunk: the page is made shorter instead', () => {
        setup();
        fakeScreen({ width: 1366, height: 657 });
        expect(applyBookZoom()).toBe(1);
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
    });

    test('A4 and A3 are real-size previews: 100% by default, even on a big screen', () => {
        ['a4', 'a3'].forEach(paper => {
            setup({ paper });
            fakeScreen({ width: 1920, height: 1080 });
            expect(applyBookZoom()).toBe(1);
            expect(document.body.classList.contains('book-zoomed')).toBe(false);
        });
    });

    test('the reader\'s own choice wins over the Auto default, and is kept', () => {
        setup();
        fakeScreen({ width: 1920, height: 1080 });
        localStorage.setItem(ZOOM_KEY, 'actual');
        expect(applyBookZoom()).toBe(1);
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
        expect(checked()).toEqual(['actual']);
        localStorage.setItem(ZOOM_KEY, '1.5');
        expect(applyBookZoom()).toBe(1.5);
    });

    test('choosing 100% by hand in Auto on a big screen keeps 100% (it is stored, not re-fitted)', () => {
        const { menu, btn } = setup();
        fakeScreen({ width: 1920, height: 1080 });
        applyBookZoom();
        btn.click();
        menu.querySelector('[data-zoom="actual"]').click();
        expect(localStorage.getItem(ZOOM_KEY)).toBe('actual');
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
    });

    test('a phone always shows 100% and ignores a stored choice', () => {
        window.matchMedia = jest.fn().mockImplementation(q => ({ matches: q.includes('700'), media: q, addEventListener() {}, removeEventListener() {} }));
        setup();
        localStorage.setItem(ZOOM_KEY, 'width');
        applyBookZoom();
        expect(document.body.classList.contains('book-zoomed')).toBe(false);
        delete window.matchMedia;
    });
});

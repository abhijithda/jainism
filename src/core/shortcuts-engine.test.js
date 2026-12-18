const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const { initShortcutsEngine, isTypingTarget, ignoreReason } = require('./shortcuts-engine');
const { createActions } = require('./shortcut-actions');
const { registerEscLayer, resetEscLayers, ESC_RANK } = require('./esc-layers');

const boot = () => { document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, ''); resetEscLayers(); };
const press = (key, init = {}, target = document.body) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
};

describe('which key presses the engine leaves alone', () => {
    beforeEach(boot);
    const ev = (init, target) => ({ key: 'a', target: target || document.body, ...init });
    const reason = (init, target, state) => ignoreReason(ev(init, target), state);
    const el = (tag, attrs = {}) => { const x = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => x.setAttribute(k, v)); document.body.appendChild(x); return x; };

    test('a plain letter on the page is ours', () => {
        expect(reason({})).toBeNull();
    });

    test.each([
        ['a text input', () => el('input', { type: 'text' })],
        ['an input with no type', () => el('input')],
        ['a search input', () => el('input', { type: 'search' })],
        ['a textarea', () => el('textarea')],
        ['a select (type-ahead)', () => el('select')],
        ['an editable area', () => el('div', { contenteditable: 'true' })],
        ['inside an editable area', () => { const d = el('div', { contenteditable: 'true' }); const s = document.createElement('span'); d.appendChild(s); return s; }],
        ['a textbox role', () => el('div', { role: 'textbox' })],
        ['a menu item (type-ahead)', () => el('div', { role: 'menuitem' })],
        ['a listbox option', () => el('li', { role: 'option' })],
    ])('typing in %s is left alone', (_, make) => {
        expect(reason({}, make())).toBe('typing');
    });

    test.each([
        ['a checkbox (a switch just toggled with the keyboard)', () => el('input', { type: 'checkbox' })],
        ['a radio', () => el('input', { type: 'radio' })],
        ['a button', () => el('button')],
        ['a link', () => el('a', { href: '#x' })],
        ['an editable area switched off', () => el('div', { contenteditable: 'false' })],
    ])('%s does not stop the shortcuts', (_, make) => {
        expect(reason({}, make())).toBeNull();
    });

    test('modifiers: Ctrl, Cmd and Alt (and AltGr) hand the key back', () => {
        expect(reason({ ctrlKey: true })).toBe('modifier');
        expect(reason({ metaKey: true })).toBe('modifier');
        expect(reason({ altKey: true })).toBe('modifier');
        expect(ignoreReason({ key: 'a', target: document.body, getModifierState: m => m === 'AltGraph' })).toBe('modifier');
    });

    test('Shift alone does not (it is how "?" is typed)', () => {
        expect(reason({ key: '?', shiftKey: true })).toBeNull();
    });

    test('held down, composing, already handled, dialog open, switch off', () => {
        expect(reason({ repeat: true })).toBe('repeat');
        expect(reason({ isComposing: true })).toBe('composing');
        expect(reason({ keyCode: 229 })).toBe('composing');
        expect(reason({ defaultPrevented: true })).toBe('handled');
        expect(reason({}, null, { modalOpen: true })).toBe('modal');
        expect(reason({}, null, { enabled: false })).toBe('switch-off');
    });

    test('isTypingTarget copes with nothing', () => {
        expect(isTypingTarget(null)).toBe(false);
        expect(isTypingTarget(document)).toBe(false);
    });
});

describe('the engine', () => {
    let calls, enabled, ui, engine, actions;
    beforeEach(() => {
        boot();
        jest.useFakeTimers();
        calls = [];
        enabled = true;
        ui = { showChip: jest.fn(), hideChip: jest.fn() };
        const names = ['search', 'settings', 'ask', 'study', 'fullscreen', 'help', 'toggleStudy', 'toggleReadTicks', 'toggleVideos', 'toggleQrs', 'aiCloud', 'aiLocal', 'aiOff', 'themeAuto', 'themeDark', 'themeLight', 'goHome', 'goBook', 'goScroll', 'toggleLang', 'cardNext', 'cardPrev', 'cardRead'];
        actions = Object.fromEntries(names.map(n => [n, (e, entry) => calls.push(entry && entry.arg ? `${n}:${entry.arg}` : n)]));
        engine = initShortcutsEngine({ doc: document, actions, isEnabled: () => enabled, ui });
    });
    afterEach(() => { engine.dispose(); jest.useRealTimers(); });

    test.each([['/', 'search'], [',', 'settings'], ['a', 'ask'], ['s', 'study'], ['f', 'fullscreen'], ['?', 'help'], ['A', 'ask']])('%s runs %s', (key, action) => {
        const e = press(key);
        expect(calls).toEqual([action]);
        expect(e.defaultPrevented).toBe(true);     // so Firefox's quick find does not open on "/"
    });

    test('a key nobody owns is left alone', () => {
        const e = press('z');
        expect(calls).toEqual([]);
        expect(e.defaultPrevented).toBe(false);
    });

    test('ignored while typing: the letter reaches the box', () => {
        const box = document.getElementById('search-bar');
        const e = press('a', {}, box);
        expect(calls).toEqual([]);
        expect(e.defaultPrevented).toBe(false);
        press('t', {}, box); press('s', {}, box);
        expect(calls).toEqual([]);
        expect(ui.showChip).not.toHaveBeenCalled();
    });

    test('ignored with Ctrl or Cmd held: Ctrl+F, Cmd+S stay the browser\'s', () => {
        expect(press('f', { ctrlKey: true }).defaultPrevented).toBe(false);
        expect(press('s', { metaKey: true }).defaultPrevented).toBe(false);
        expect(calls).toEqual([]);
    });

    test('ignored while a dialog is open', () => {
        const open = { v: true };
        registerEscLayer({ id: 'dialog', rank: ESC_RANK.MODAL, isOpen: () => open.v, close: () => { open.v = false; } });
        press('a');
        expect(calls).toEqual([]);
        open.v = false;
        press('a');
        expect(calls).toEqual(['ask']);
    });

    test('ignored when the Settings switch is off', () => {
        enabled = false;
        press('a'); press('/'); press('t'); press('s');
        expect(calls).toEqual([]);
    });

    test('ignored on key repeat and during composition', () => {
        press('a', { repeat: true });
        press('a', { isComposing: true });
        expect(calls).toEqual([]);
    });

    test('T then S runs the toggle, and the hint shows after T and goes away', () => {
        press('t');
        expect(engine.pending()).toEqual(['t']);
        expect(ui.showChip).toHaveBeenLastCalledWith(expect.objectContaining({ head: 'T…' }));
        expect(ui.showChip.mock.calls.at(-1)[0].items.map(i => i.token)).toEqual(['a', 's', 'r', 'v', 'q', 't', 'l']);
        press('s');
        expect(calls).toEqual(['toggleStudy']);
        expect(engine.pending()).toEqual([]);
        expect(ui.hideChip).toHaveBeenCalled();
    });

    test.each([['r', 'toggleReadTicks'], ['v', 'toggleVideos'], ['q', 'toggleQrs']])('T then %s runs %s', (key, action) => {
        press('t'); press(key);
        expect(calls).toEqual([action]);
    });

    test('T A asks which engine, and only C, L or O decide: nothing starts before', () => {
        press('t'); press('a');
        expect(calls).toEqual([]);
        expect(engine.pending()).toEqual(['t', 'a']);
        expect(ui.showChip.mock.calls.at(-1)[0]).toMatchObject({ head: 'Ask AI:' });
        expect(ui.showChip.mock.calls.at(-1)[0].items.map(i => i.token)).toEqual(['c', 'l', 'o']);
        press('l');
        expect(calls).toEqual(['aiLocal']);
    });

    test('J, K and R pause while a dialog is open, like every other single key', () => {
        const scroll = initShortcutsEngine({ doc: document, actions, isEnabled: () => true, getContexts: () => ['page', 'scroll'], ui });
        engine.dispose();
        const open = { v: true };
        registerEscLayer({ id: 'dialog', rank: ESC_RANK.MODAL, isOpen: () => open.v, close: () => { open.v = false; } });
        press('j'); press('k'); press('r');
        expect(calls).toEqual([]);
        press('Escape');
        press('j');
        expect(calls).toEqual(['cardNext']);
        scroll.dispose();
    });

    test.each([['k', 'n', 'kn'], ['e', 'n', 'en'], ['h', 'i', 'hi']])('T L %s%s toggles the language "%s": two presses, one cap in the hint', (a, b, code) => {
        press('t'); press('l');
        const afterL = ui.showChip.mock.calls.at(-1)[0];
        expect(afterL.head).toBe('Languages:');
        expect(afterL.items.map(i => i.cap)).toEqual(['KN', 'EN', 'HI']);
        press(a);
        expect(ui.showChip.mock.calls.at(-1)[0].items).toEqual([expect.objectContaining({ cap: code.toUpperCase(), typed: 1, token: b })]);
        expect(calls).toEqual([]);
        press(b);
        expect(calls).toEqual([`toggleLang:${code}`]);
        expect(engine.pending()).toEqual([]);
    });

    test('a wrong second letter of a language cancels it and does nothing', () => {
        press('t'); press('l'); press('k'); press('x');
        expect(calls).toEqual([]);
        expect(engine.pending()).toEqual([]);
    });

    test('J, K and R do nothing unless Scroll view is the screen on show', () => {
        press('j'); press('k'); press('r');
        expect(calls).toEqual([]);
        const scroll = initShortcutsEngine({ doc: document, actions, isEnabled: () => true, getContexts: () => ['page', 'scroll'], ui });
        engine.dispose();
        press('j'); press('k'); press('r');
        expect(calls).toEqual(['cardNext', 'cardPrev', 'cardRead']);
        scroll.dispose();
    });

    test.each([['h', 'goHome'], ['b', 'goBook'], ['s', 'goScroll']])('G then %s runs %s, and the hint after G lists the three', (key, action) => {
        press('g');
        expect(ui.showChip.mock.calls.at(-1)[0]).toMatchObject({ head: 'G…' });
        expect(ui.showChip.mock.calls.at(-1)[0].items.map(i => i.token)).toEqual(['h', 'b', 's']);
        press(key);
        expect(calls).toEqual([action]);
    });

    test('S right after G goes to Scroll view, not to Study; and G alone does nothing', () => {
        press('g');
        expect(calls).toEqual([]);
        press('s');
        expect(calls).toEqual(['goScroll']);
    });

    test.each([['c', 'aiCloud'], ['l', 'aiLocal'], ['o', 'aiOff']])('T A %s runs %s', (key, action) => {
        press('t'); press('a'); press(key);
        expect(calls).toEqual([action]);
    });

    test.each([['a', 'themeAuto'], ['d', 'themeDark'], ['l', 'themeLight']])('T T %s runs %s', (key, action) => {
        press('t'); press('t'); press(key);
        expect(calls).toEqual([action]);
    });

    test('T T is a Theme prefix of its own and does not disturb T L (languages) or T S (study)', () => {
        press('t'); press('t');
        expect(engine.pending()).toEqual(['t', 't']);
        press('Escape');
        press('t'); press('l'); press('k'); press('n');
        expect(calls).toEqual(['toggleLang:kn']);
    });

    test('the first key waits 1.5 s, the choice after T A waits longer, then both give up silently', () => {
        press('t');
        jest.advanceTimersByTime(1400);
        expect(engine.pending()).toEqual(['t']);
        jest.advanceTimersByTime(200);
        expect(engine.pending()).toEqual([]);
        press('s');                                    // too late: this is the plain S now
        expect(calls).toEqual(['study']);

        calls.length = 0;
        press('t'); press('a');
        jest.advanceTimersByTime(4000);
        expect(engine.pending()).toEqual(['t', 'a']);
        jest.advanceTimersByTime(1100);
        expect(engine.pending()).toEqual([]);
        press('c');
        expect(calls).toEqual([]);
    });

    test('a wrong second key cancels and does nothing, not even its own action', () => {
        press('t');
        const e = press('f');
        expect(calls).toEqual([]);
        expect(engine.pending()).toEqual([]);
        expect(e.defaultPrevented).toBe(true);
        press('f');
        expect(calls).toEqual(['fullscreen']);
    });

    test('Shift, Caps Lock or Tab pressed on their own do not spoil a half-typed sequence (Tab cancels, the rest do not)', () => {
        press('t');
        press('Shift', { shiftKey: true });
        press('CapsLock');
        expect(engine.pending()).toEqual(['t']);
        press('Tab');
        expect(engine.pending()).toEqual([]);
    });

    test('Esc cancels a half-typed sequence first, and only that', () => {
        const menu = { v: true };
        registerEscLayer({ id: 'menu', rank: ESC_RANK.MENU, isOpen: () => menu.v, close: () => { menu.v = false; } });
        press('t');
        press('Escape');
        expect(engine.pending()).toEqual([]);
        expect(menu.v).toBe(true);                     // the menu is still there
        press('Escape');
        expect(menu.v).toBe(false);
    });

    test('focus moving into a text box, or the switch being turned off, cancels the sequence', () => {
        press('t');
        press('s', {}, document.getElementById('search-bar'));
        expect(engine.pending()).toEqual([]);
        expect(calls).toEqual([]);
        press('t');
        enabled = false;
        press('s');
        expect(engine.pending()).toEqual([]);
    });

    test('Kannada layout: the physical keys A, S and F still work', () => {
        press('ಸ', { code: 'KeyS' });
        press('ಫ', { code: 'KeyF' });
        expect(calls).toEqual(['study', 'fullscreen']);
        calls.length = 0;
        press('ಟ', { code: 'KeyT' }); press('ಸ', { code: 'KeyS' });
        expect(calls).toEqual(['toggleStudy']);
    });

    test('an action that throws does not break the page', () => {
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        actions.ask = () => { throw new Error('boom'); };
        expect(() => press('a')).not.toThrow();
        spy.mockRestore();
    });

    test('dispose stops listening', () => {
        engine.dispose();
        press('a');
        expect(calls).toEqual([]);
    });
});

describe('the actions press the real controls', () => {
    let toasts, opened, actions, peeked;
    beforeEach(() => {
        boot();
        toasts = []; opened = []; peeked = 0;
        actions = createActions({
            doc: document,
            openAsk: () => opened.push('ask'), openStudy: () => opened.push('study'), closeStudy: o => opened.push(['closeStudy', o]),
            peekHeader: () => { peeked++; document.body.classList.add('zen-header-visible'); },
            openHelp: () => opened.push('help'), toast: t => toasts.push(t),
        });
    });
    const $ = id => document.getElementById(id);

    test('a and s say so when the feature is off, and open it when on', () => {
        $('ai-btn').hidden = true; $('study-btn').hidden = true;
        actions.ask(); actions.study();
        expect(opened).toEqual([]);
        expect(toasts).toEqual(['Ask AI is off. Press T then A to choose how it runs.', 'Study questions are off. Press T then S to turn them on.']);
        $('ai-btn').hidden = false; $('study-btn').hidden = false;
        actions.ask(); actions.study();
        expect(opened).toEqual([['closeStudy', { returnFocus: false }], 'ask', 'study']);
    });

    test('/ focuses the search box and selects what is there', () => {
        const box = $('search-bar');
        box.value = 'abhisheka';
        actions.search();
        expect(document.activeElement).toBe(box);
        expect(box.selectionStart).toBe(0);
        expect(box.selectionEnd).toBe(9);
        expect(peeked).toBe(0);
    });

    test('/ and , in full screen bring the header in first; outside it they do not', () => {
        const clicks = [];
        $('settings-btn').addEventListener('click', () => clicks.push('settings'));
        document.body.classList.add('zen-mode');
        actions.search();
        actions.settings();
        expect(peeked).toBe(2);
        expect(clicks).toEqual(['settings']);
        document.body.classList.remove('zen-mode');
        peeked = 0;
        actions.search(); actions.settings();
        expect(peeked).toBe(0);
    });

    test('f presses the full screen button', () => {
        const clicks = [];
        $('zen-mode-btn').addEventListener('click', () => clicks.push('zen'));
        actions.fullscreen();
        expect(clicks).toEqual(['zen']);
    });

    test('? opens the list', () => {
        actions.help();
        expect(opened).toEqual(['help']);
    });

    test('G H, G B and G S press the real Home, Book and Scroll buttons', () => {
        const pressed = [];
        $('home-btn').addEventListener('click', () => pressed.push('home'));
        document.querySelectorAll('.view-toggle-btn').forEach(b => b.addEventListener('click', () => pressed.push(b.dataset.view)));
        actions.goHome(); actions.goBook(); actions.goScroll();
        expect(pressed).toEqual(['home', 'book', 'scroll']);
    });

    describe('language and card keys', () => {
        const boxes = () => [...document.querySelectorAll('#lang-list input')];
        beforeEach(() => {
            const list = document.createElement('div');
            list.id = 'lang-list';
            ['kn', 'en', 'hi'].forEach(c => { const b = document.createElement('input'); b.type = 'checkbox'; b.id = `lang-chk-${c}`; list.appendChild(b); });
            document.body.appendChild(list);
            // the same rules as the real list (header.js): two at most, one at least
            list.addEventListener('change', e => {
                const on = boxes().filter(b => b.checked);
                if (on.length === 0) e.target.checked = true;
                boxes().forEach(b => { b.disabled = !b.checked && boxes().filter(x => x.checked).length >= 2; });
            });
            $('lang-chk-kn').checked = true;
            $('lang-chk-en').checked = true;
            $('lang-chk-hi').disabled = true;
            actions = createActions({ doc: document, openAsk() {}, openStudy() {}, closeStudy() {}, peekHeader() {}, openHelp() {}, toast: t => toasts.push(t),
                langs: [{ code: 'kn', name: 'Kannada' }, { code: 'en', name: 'English' }, { code: 'hi', name: 'Hindi' }] });
        });

        test('turning one off says what is left; at least one stays on', () => {
            actions.toggleLang(null, { arg: 'en' });
            expect($('lang-chk-en').checked).toBe(false);
            actions.toggleLang(null, { arg: 'kn' });
            expect($('lang-chk-kn').checked).toBe(true);
            expect(toasts).toEqual(['Kannada', 'At least one language stays on']);
        });

        test('a third language is refused with the reason, and works once one is off', () => {
            actions.toggleLang(null, { arg: 'hi' });
            expect($('lang-chk-hi').checked).toBe(false);
            actions.toggleLang(null, { arg: 'en' });
            actions.toggleLang(null, { arg: 'hi' });
            expect($('lang-chk-hi').checked).toBe(true);
            expect(toasts).toEqual(['Two languages at most. Turn one off first.', 'Kannada', 'Kannada + Hindi']);
        });

        test('J, K and R go to the reading keys, but not from inside the Ask or Study panel or Settings', () => {
            const reading = { next: jest.fn(), prev: jest.fn(), toggleRead: jest.fn() };
            const a = createActions({ doc: document, toast() {}, reading });
            a.cardNext({ target: document.body }); a.cardPrev({ target: document.body }); a.cardRead({ target: document.body });
            expect([reading.next, reading.prev, reading.toggleRead].map(f => f.mock.calls.length)).toEqual([1, 1, 1]);
            const drawer = document.body.appendChild(document.createElement('div'));
            drawer.id = 'study-drawer';
            const inside = drawer.appendChild(document.createElement('button'));
            a.cardNext({ target: inside }); a.cardRead({ target: inside });
            expect([reading.next, reading.toggleRead].map(f => f.mock.calls.length)).toEqual([1, 1]);
        });
    });

    test('T S, T V and T Q press the Settings switches and say the result', () => {
        $('toggle-study').checked = false;
        actions.toggleStudy();
        expect($('toggle-study').checked).toBe(true);
        actions.toggleStudy();
        expect($('toggle-study').checked).toBe(false);
        actions.toggleVideos(); actions.toggleVideos();
        actions.toggleQrs();
        expect(toasts).toEqual(['Study questions on. Read ticks stay on with them.', 'Study questions off', 'Videos off', 'Videos on', 'QR codes on']);
    });

    test('T R presses Read tracking, but a locked switch (Study is on) is left alone and the reason is said', () => {
        $('toggle-read-tracking').checked = false;
        actions.toggleReadTicks();
        expect($('toggle-read-tracking').checked).toBe(true);
        $('toggle-read-tracking').dataset.locked = '1';
        actions.toggleReadTicks();
        expect($('toggle-read-tracking').checked).toBe(true);
        expect(toasts).toEqual(['Read ticks on', 'Read ticks stay on while Study is on. Press T then S to turn Study off.']);
    });

    test('T A C / L / O set the real picker and fire its change event, so every existing rule runs', () => {
        const seen = [];
        $('ai-engine-select').addEventListener('change', e => seen.push(e.target.value));
        actions.aiCloud(); actions.aiLocal(); actions.aiOff();
        expect(seen).toEqual(['cloud', 'local', 'off']);
        expect(toasts).toEqual(['Ask AI: Cloud. It needs setup: press , for Settings.', 'Ask AI: Local. It needs setup: press , for Settings.', 'Ask AI: off']);
    });

    test('T T A / D / L set the real Theme picker and fire its change event, so the saved choice and both pickers follow', () => {
        const seen = [];
        $('theme-select').addEventListener('change', e => seen.push(e.target.value));
        actions.themeDark(); actions.themeLight(); actions.themeAuto();
        expect(seen).toEqual(['dark', 'light', 'auto']);
        expect(toasts).toEqual(['Theme: Dark', 'Theme: Light', 'Theme: Auto (follows your device)']);
    });

    test('the theme keys do nothing (and say nothing) when the picker is missing or disabled', () => {
        const seen = [];
        $('theme-select').addEventListener('change', e => seen.push(e.target.value));
        $('theme-select').disabled = true;
        actions.themeDark();
        expect(seen).toEqual([]);
        $('theme-select').disabled = false;
        $('theme-select').remove();
        expect(() => actions.themeLight()).not.toThrow();
        expect(toasts).toEqual([]);
    });

    test('once the assistant is usable the toast is just the choice', () => {
        $('ai-engine-select').addEventListener('change', () => { $('ai-btn').hidden = false; });
        actions.aiCloud();
        expect(toasts).toEqual(['Ask AI: Cloud']);
    });
});

const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
const { withHint, applyHints, createShortcutsUi, initShortcuts, shortcutsEnabled } = require('./shortcuts-ui');
const { helpRows } = require('./shortcuts');
const { registerEscLayer, resetEscLayers, ESC_RANK } = require('./esc-layers');
const { loadSettings } = require('./settings');

const $ = id => document.getElementById(id);
const boot = () => { document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, ''); resetEscLayers(); localStorage.clear(); };
const press = (key, init = {}, target = document.body) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
};

describe('tooltips carry the key', () => {
    beforeEach(boot);

    test('withHint', () => {
        expect(withHint('Search', '/')).toBe('Search (/)');
        expect(withHint('Full screen (Esc to exit)', 'F')).toBe('Full screen (F, Esc to exit)');
        expect(withHint('', 'A')).toBe('(A)');
    });

    test('each header button gets its key, and aria-keyshortcuts says it to assistive technology', () => {
        applyHints(true);
        expect($('ai-btn').title).toBe('Ask AI. Answers come from the FAQs (A)');
        expect($('study-btn').title).toBe('Study questions about what you have read (S)');
        expect($('zen-mode-btn').title).toBe('Full screen (F, Esc to exit)');
        expect($('settings-btn').title).toBe('Settings (,)');
        expect($('search-toggle').title).toMatch(/\(\/\)$/);
        expect($('ai-btn').getAttribute('aria-keyshortcuts')).toBe('A');
        expect($('settings-btn').getAttribute('aria-keyshortcuts')).toBe(',');
    });

    test('Home, Book and Scroll show G H, G B and G S; a sequence is not written into aria-keyshortcuts (a space there means "or")', () => {
        applyHints(true);
        expect($('home-btn').title).toBe('Home: cover, progress and settings (G H)');
        expect(document.querySelector('.view-toggle-btn[data-view="book"]').title).toBe('Book: page by page, like the printed book (G B)');
        expect(document.querySelector('.view-toggle-btn[data-view="scroll"]').title).toBe('Scroll: one long page, easier for skimming (G S)');
        expect($('home-btn').hasAttribute('aria-keyshortcuts')).toBe(false);
        expect($('ai-btn').getAttribute('aria-keyshortcuts')).toBe('A');
        applyHints(false);
        expect($('home-btn').title).toBe('Home: cover, progress and settings');
    });

    test('applying twice does not pile the key up, and turning the switch off puts the old tooltips back', () => {
        const before = ['ai-btn', 'study-btn', 'zen-mode-btn', 'settings-btn'].map(id => $(id).title);
        applyHints(true); applyHints(true);
        expect($('ai-btn').title).toBe('Ask AI. Answers come from the FAQs (A)');
        applyHints(false);
        expect(['ai-btn', 'study-btn', 'zen-mode-btn', 'settings-btn'].map(id => $(id).title)).toEqual(before);
        expect($('ai-btn').hasAttribute('aria-keyshortcuts')).toBe(false);
    });
});

describe('the toast and the hint', () => {
    beforeEach(() => { boot(); jest.useFakeTimers(); });
    afterEach(() => jest.useRealTimers());

    test('the toast is a polite status message that goes away', () => {
        const ui = createShortcutsUi({ doc: document });
        ui.toast('Study questions off');
        const t = $('shortcut-toast');
        expect(t.getAttribute('role')).toBe('status');
        expect(t.getAttribute('aria-live')).toBe('polite');
        expect(t.hidden).toBe(false);
        expect(t.textContent).toBe('Study questions off');
        jest.advanceTimersByTime(2700);
        expect(t.hidden).toBe(true);
        ui.toast('again');
        expect(t.hidden).toBe(false);
    });

    test('a two-key cap (KN) is ONE key in the hint, with the typed letter marked', () => {
        const ui = createShortcutsUi({ doc: document });
        ui.showChip({ head: 'Languages:', items: [{ token: 'k', cap: 'KN', typed: 0, label: 'ಕನ್ನಡ' }, { token: 'e', cap: 'EN', typed: 0, label: 'English' }] });
        const chip = $('shortcut-chip');
        expect([...chip.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['KN', 'EN', 'Esc']);
        expect(chip.textContent).toBe('Languages:KNಕನ್ನಡ·ENEnglish·Esccancel');
        ui.showChip({ head: 'Languages:', items: [{ token: 'n', cap: 'KN', typed: 1, label: 'ಕನ್ನಡ' }] });
        const cap = chip.querySelector('kbd');
        expect(cap.querySelector('.sc-typed').textContent).toBe('K');
        expect(cap.querySelector('.sc-next').textContent).toBe('N');
        expect([...chip.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['KN', 'Esc']);
    });

    test('the hint lists the next keys and Esc, and hides', () => {
        const ui = createShortcutsUi({ doc: document });
        ui.showChip({ head: 'T…', items: [{ token: 'a', label: 'Ask AI' }, { token: 's', label: 'Study' }] });
        const chip = $('shortcut-chip');
        expect(chip.hidden).toBe(false);
        expect(chip.textContent).toBe('T…AAsk AI·SStudy·Esccancel');
        expect([...chip.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['A', 'S', 'Esc']);
        ui.hideChip();
        expect(chip.hidden).toBe(true);
    });
});

describe('the "?" list', () => {
    let ui, openedSettings, availability;
    beforeEach(() => {
        boot();
        openedSettings = 0;
        availability = { ai: true, study: true };
        ui = createShortcutsUi({ doc: document, getAvailability: () => availability, onOpenSettings: () => { openedSettings++; } });
    });
    const dialog = () => $('shortcuts-help');

    test('is a modal dialog with a title, built from the table', () => {
        ui.openHelp();
        const d = dialog();
        expect(d.getAttribute('role')).toBe('dialog');
        expect(d.getAttribute('aria-modal')).toBe('true');
        expect(d.getAttribute('aria-labelledby')).toBe('shortcuts-help-title');
        expect($('shortcuts-help-title').textContent).toBe('Keyboard shortcuts');
        const expected = helpRows(availability).flatMap(g => g.rows);
        expect(d.querySelectorAll('.sc-row')).toHaveLength(expected.length);
        expect([...d.querySelectorAll('.sc-group')].map(h => h.textContent)).toEqual(['Anywhere', 'Book view', 'Scroll view', 'While typing']);
        expect(d.textContent).toContain('Search');
        expect(d.textContent).toContain('Ask AI: Cloud, Local or Off');
        expect(d.textContent).toContain('Study answer: check or save');
    });

    test('the language row reads: T L then KN EN HI, each code one cap', () => {
        ui.openHelp();
        const row = [...dialog().querySelectorAll('.sc-row')].find(r => /Turn a language on or off/.test(r.textContent));
        expect([...row.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['T', 'L', 'KN', 'EN', 'HI']);
    });

    test('Scroll view and Book view rows are listed', () => {
        ui.openHelp();
        const text = dialog().textContent;
        expect(text).toContain('Next or previous card');
        expect(text).toContain('Mark the current card read or unread');
        expect(text).toContain('First or last page');
    });

    test('the Ask AI choice row reads: T A then C L O', () => {
        ui.openHelp();
        const row = [...dialog().querySelectorAll('.sc-row')].find(r => /Cloud, Local or Off/.test(r.textContent));
        expect([...row.querySelectorAll('kbd')].map(k => k.textContent)).toEqual(['T', 'A', 'C', 'L', 'O']);
        expect(row.querySelector('.sc-then').textContent).toBe('then');
    });

    test('a feature that is off is greyed and says so', () => {
        availability = { ai: true, study: false };
        ui.openHelp();
        const row = [...dialog().querySelectorAll('.sc-row')].find(r => /Study questions: open/.test(r.textContent));
        expect(row.classList.contains('sc-off')).toBe(true);
        expect(row.textContent).toContain('(off in Settings)');
        const other = [...dialog().querySelectorAll('.sc-row')].find(r => /^Search/.test(r.textContent));
        expect(other.classList.contains('sc-off')).toBe(false);
    });

    test('focus goes to Close; Esc closes it and gives focus back', () => {
        const opener = $('settings-btn');
        opener.focus();
        ui.openHelp();
        expect(document.activeElement).toBe(dialog().querySelector('.sc-close'));
        press('Escape', {}, document.activeElement);
        expect(ui.isHelpOpen()).toBe(false);
        expect(document.activeElement).toBe(opener);
    });

    test('Esc closes only the list, nothing behind it', () => {
        const behind = { v: true };
        registerEscLayer({ id: 'menu', rank: ESC_RANK.MENU, isOpen: () => behind.v, close: () => { behind.v = false; } });
        registerEscLayer({ id: 'panel', rank: ESC_RANK.PANEL, isOpen: () => true, close: () => {} });
        ui.openHelp();
        press('Escape');
        expect(ui.isHelpOpen()).toBe(false);
        expect(behind.v).toBe(true);
    });

    test('the close button and the backdrop close it', () => {
        ui.openHelp();
        dialog().querySelector('.sc-close').click();
        expect(ui.isHelpOpen()).toBe(false);
        ui.openHelp();
        document.querySelector('.sc-backdrop').click();
        expect(ui.isHelpOpen()).toBe(false);
    });

    test('PgDn and PgUp scroll the list wherever focus is in the dialog (the book behind ignores them: see book-view.test.js)', () => {
        ui.openHelp();
        const body = dialog().querySelector('.sc-body');
        Object.defineProperty(body, 'clientHeight', { value: 100, configurable: true });
        const down = press('PageDown', {}, dialog().querySelector('.sc-close'));
        expect(down.defaultPrevented).toBe(true);
        expect(body.scrollTop).toBe(90);
        press('PageUp', {}, dialog().querySelector('.sc-close'));
        expect(body.scrollTop).toBe(0);
    });

    test('the scrolling list can be reached with Tab, and Tab still stays inside the dialog', () => {
        ui.openHelp();
        const body = dialog().querySelector('.sc-body');
        expect(body.tabIndex).toBe(0);
        expect(body.getAttribute('role')).toBe('region');
        const stops = [...dialog().querySelectorAll('button, [tabindex="0"]')];
        expect(stops).toContain(body);
        stops[stops.length - 1].focus();
        press('Tab', {}, document.activeElement);
        expect(document.activeElement).toBe(stops[0]);
    });

    test('Tab stays inside the dialog', () => {
        ui.openHelp();
        const buttons = [...dialog().querySelectorAll('button')];
        buttons[buttons.length - 1].focus();
        const e = press('Tab', {}, document.activeElement);
        expect(e.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(buttons[0]);
        const back = press('Tab', { shiftKey: true }, document.activeElement);
        expect(back.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    });

    test('"Turn off single keys in Settings" closes the list and opens Settings', () => {
        ui.openHelp();
        dialog().querySelector('.sc-link').click();
        expect(ui.isHelpOpen()).toBe(false);
        expect(openedSettings).toBe(1);
    });

    test('opening it again while open does nothing new', () => {
        ui.openHelp(); ui.openHelp();
        expect(document.querySelectorAll('#shortcuts-help')).toHaveLength(1);
        expect(dialog().querySelectorAll('.sc-group')).toHaveLength(4);
    });
});

describe('initShortcuts: the whole thing together', () => {
    let app;
    beforeEach(() => {
        boot();
        app = initShortcuts({ doc: document, openAsk() {}, openStudy() {}, closeStudy() {}, peekHeader() {} });
    });
    afterEach(() => app.dispose());

    test('on by default; the Settings switch shows it and the tooltips carry the keys', () => {
        expect(shortcutsEnabled()).toBe(true);
        expect($('toggle-shortcuts').checked).toBe(true);
        expect($('ai-btn').title).toMatch(/\(A\)$/);
    });

    test('? opens the list, and Esc closes it', () => {
        press('?', { shiftKey: true });
        expect($('shortcuts-help').hidden).toBe(false);
        press('Escape');
        expect($('shortcuts-help').hidden).toBe(true);
    });

    test('turning the switch off saves it, takes the keys out of the tooltips, and the keys stop', () => {
        const sw = $('toggle-shortcuts');
        sw.checked = false;
        sw.dispatchEvent(new Event('change', { bubbles: true }));
        expect(loadSettings().keyboardShortcuts).toBe(false);
        expect($('ai-btn').title).toBe('Ask AI. Answers come from the FAQs');
        const e = press('?', { shiftKey: true });
        expect(e.defaultPrevented).toBe(false);
        expect(document.getElementById('shortcuts-help')).toBeNull();
        sw.checked = true;
        sw.dispatchEvent(new Event('change', { bubbles: true }));
        expect($('ai-btn').title).toMatch(/\(A\)$/);
        press('?', { shiftKey: true });
        expect($('shortcuts-help').hidden).toBe(false);
    });

    test('the Settings link opens the list', () => {
        $('shortcuts-help-btn').click();
        expect($('shortcuts-help').hidden).toBe(false);
    });

    test('the Settings row is in the page, with its label', () => {
        expect(document.querySelector('label[for="toggle-shortcuts"]').textContent).toMatch(/Keyboard shortcuts/);
    });
});

// Esc does ONE thing per press, innermost first — across the real menus, full screen, panels and dialogs of the page.
// The page is the real index.html with the real modules wired up (no stand-ins), so a part that forgets to register
// with core/esc-layers.js, or that also reacts on its own, fails here.
const fs = require('fs');
const path = require('path');

jest.mock('../../src/ai/config.js', () => ({ ...jest.requireActual('../../src/ai/config.js'), CLOUD_ENDPOINT: '' }));
jest.mock('../../src/ai/engines/index.js', () => ({ getEngine: () => null }));

const root = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const data = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'data.json'), 'utf8'));
const studyConfig = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'study-config.json'), 'utf8'));

const header = require('../../src/header/header');
const { initProgressButton } = require('../../src/header/progress-button');
const { initOmnibox } = require('../../src/header/omnibox');
const ai = require('../../src/ai/ai-panel');
const { openAiConfig } = require('../../src/ai/ai-config');
const study = require('../../src/study/study-panel');
const { createStudyConfig } = require('../../src/study/study-config');
const { setShareData, openShareSheet } = require('../../src/core/share-ui');
const { openVideoModal, closeVideoModal } = require('../../src/core/video-modal');
const { initShortcuts } = require('../../src/core/shortcuts-ui');
const { resetEscLayers, openEscLayers } = require('../../src/core/esc-layers');

const $ = id => document.getElementById(id);
const blockId = data.flatMap(i => i.blocks || [])[0].id;
let shortcuts;

function boot() {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    resetEscLayers();
    header.initHeaderDropdown();
    header.initZenModeControl();
    header.initLangPicker(() => {});
    header.initLangPicker(() => {}, 'home-');
    initProgressButton();
    initOmnibox({ data, getLangs: () => ['en'], onPick() {}, onAsk() {} });
    ai.initAi({ data, onCite() {} });
    study.initStudy({ data, onCite() {}, config: createStudyConfig(studyConfig) });
    setShareData(data);
    shortcuts = initShortcuts({ doc: document, openAsk: () => ai.openDrawer(), openStudy: study.openStudy, closeStudy: study.closeStudy, peekHeader: header.peekHeader });
}

const esc = (target = document.body) => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
};
const key = (k, init = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

const askOpen = () => !$('ai-drawer').hidden;
const studyOpen = () => !$('study-drawer').hidden;
const menuOpen = () => $('settings-menu').style.display === 'block';
const popOpen = () => !$('progress-pop').hidden;
const zen = () => document.body.classList.contains('zen-mode');
const headerShown = () => document.body.classList.contains('zen-header-visible');
const shareOpen = () => !!document.querySelector('.share-sheet');
const videoOpen = () => !!document.querySelector('.video-modal') && !document.querySelector('.video-modal').hidden;
const configOpen = () => !!$('ai-config') && !$('ai-config').hidden;
const helpOpen = () => !!$('shortcuts-help') && !$('shortcuts-help').hidden;
const enterFullScreen = () => $('zen-mode-btn').click();
const blurToPage = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); };

beforeEach(boot);
afterEach(() => { shortcuts.dispose(); closeVideoModal(); });

describe('Esc closes one thing per press', () => {
    test('with nothing open the press is left alone (the browser may use it)', () => {
        expect(openEscLayers()).toEqual([]);
        expect(esc().defaultPrevented).toBe(false);
    });

    test('a menu over the Ask panel (focus on the page): the menu first, the panel on the next press', () => {
        ai.openDrawer({ focus: false });
        $('settings-btn').click();
        blurToPage();
        esc();
        expect([menuOpen(), askOpen()]).toEqual([false, true]);
        esc();
        expect(askOpen()).toBe(false);
    });

    test('full screen with the Ask panel open (focus on the page): full screen is left first, then the panel closes', () => {
        ai.openDrawer({ focus: false });
        enterFullScreen();
        blurToPage();
        esc();
        expect([zen(), askOpen()]).toEqual([false, true]);
        esc();
        expect(askOpen()).toBe(false);
    });

    test('with focus INSIDE the Ask panel in full screen: the panel closes first, full screen is left on the next press', () => {
        enterFullScreen();
        ai.openDrawer();
        expect($('ai-drawer').contains(document.activeElement)).toBe(true);
        esc($('ai-input'));
        expect([askOpen(), zen()]).toEqual([false, true]);
        esc();
        expect(zen()).toBe(false);
    });

    test('with focus INSIDE the Study panel in full screen: the panel closes first, then full screen', () => {
        enterFullScreen();
        study.openStudy();
        expect($('study-drawer').contains(document.activeElement)).toBe(true);
        esc(document.activeElement);
        expect([studyOpen(), zen()]).toEqual([false, true]);
        esc();
        expect(zen()).toBe(false);
    });

    test('full screen, the header brought in by / and the Settings menu opened by ,: menu, then the header hides, then full screen is left', () => {
        enterFullScreen();
        key(',');
        expect([menuOpen(), headerShown()]).toEqual([true, true]);
        esc();
        expect([menuOpen(), headerShown(), zen()]).toEqual([false, true, true]);
        esc();
        expect([headerShown(), zen()]).toEqual([false, true]);
        esc();
        expect(zen()).toBe(false);
    });

    test('a header the reader opened with the peek button stays: Esc leaves full screen as it always did', () => {
        enterFullScreen();
        $('zen-peek-btn').click();
        expect(headerShown()).toBe(true);
        esc();
        expect(zen()).toBe(false);
    });

    test('the Settings menu or the progress card, then the Study panel', () => {
        study.openStudy();
        blurToPage();
        $('progress-btn').click();
        expect(popOpen()).toBe(true);
        esc();
        expect([popOpen(), studyOpen()]).toEqual([false, true]);
        esc();
        expect(studyOpen()).toBe(false);
    });

    test('the language list inside Settings closes first, then the Settings menu', () => {
        $('settings-btn').click();
        $('lang-trigger').click();
        expect([menuOpen(), $('lang-panel').hidden]).toEqual([true, false]);
        esc();
        expect([menuOpen(), $('lang-panel').hidden]).toEqual([true, true]);
        esc();
        expect(menuOpen()).toBe(false);
    });

    test('closing Settings with the gear (or the , key) folds the language list up too, so it is not still open next time', () => {
        $('settings-btn').click();
        $('lang-trigger').click();
        expect($('lang-panel').hidden).toBe(false);
        $('settings-btn').click();                         // the gear stops its click, so the list never hears an outside click
        expect([menuOpen(), $('lang-panel').hidden]).toEqual([false, true]);
        $('settings-btn').click();
        expect([menuOpen(), $('lang-panel').hidden]).toEqual([true, true]);
        key(',');                                          // and the same through the key
        key(',');
        expect(menuOpen()).toBe(true);
        $('lang-trigger').click();
        key(',');
        expect([menuOpen(), $('lang-panel').hidden]).toEqual([false, true]);
    });

    test('the Home screen list is not part of Settings: closing Settings leaves it alone', () => {
        $('home-lang-trigger').click();
        expect($('home-lang-panel').hidden).toBe(false);
        $('settings-btn').click();
        $('settings-btn').click();
        expect($('home-lang-panel').hidden).toBe(false);
    });

    test('the same on the Home screen copy of the list', () => {
        $('home-lang-trigger').click();
        expect($('home-lang-panel').hidden).toBe(false);
        esc();
        expect($('home-lang-panel').hidden).toBe(true);
    });

    test('the share dialog over the Ask panel: only the dialog closes (the panel behind it stays)', () => {
        ai.openDrawer({ focus: false });
        openShareSheet({ blockId });
        expect(shareOpen()).toBe(true);
        esc();
        expect([shareOpen(), askOpen()]).toEqual([false, true]);
        esc();
        expect(askOpen()).toBe(false);
    });

    test('the video over the Ask panel in full screen: only the video closes', () => {
        ai.openDrawer({ focus: false });
        enterFullScreen();
        openVideoModal({ videoId: 'dQw4w9WgXcQ' });
        esc();
        expect([videoOpen(), askOpen(), zen()]).toEqual([false, true, true]);
    });

    test('the AI setup dialog over the Ask panel: only the dialog closes', () => {
        ai.openDrawer({ focus: false });
        openAiConfig();
        expect(configOpen()).toBe(true);
        esc($('ai-config'));
        expect([configOpen(), askOpen()]).toEqual([false, true]);
    });

    test('the "?" list over full screen and the Ask panel: only the list closes', () => {
        ai.openDrawer({ focus: false });
        enterFullScreen();
        blurToPage();
        key('?', { shiftKey: true });
        expect(helpOpen()).toBe(true);
        esc();
        expect([helpOpen(), askOpen(), zen()]).toEqual([false, true, true]);
    });

    test('search results (Esc in the box) close the results only, not the Ask panel', () => {
        ai.openDrawer({ focus: false });
        const box = $('search-bar');
        $('omni-menu').hidden = false;
        $('omni-menu').append(document.createElement('div'));
        box.focus();
        esc(box);
        expect([$('omni-menu').hidden, askOpen()]).toEqual([true, true]);
        esc(box);
        expect(askOpen()).toBe(false);
    });

    test('a half-typed key sequence (T…) is cancelled first, before the menu behind it', () => {
        $('settings-btn').click();
        key('t');
        expect($('shortcut-chip').hidden).toBe(false);
        esc();
        expect([$('shortcut-chip').hidden, menuOpen()]).toEqual([true, true]);
        esc();
        expect(menuOpen()).toBe(false);
    });

    test('a half-typed G… is cancelled first, then the menu', () => {
        $('settings-btn').click();
        key('g');
        expect($('shortcut-chip').hidden).toBe(false);
        esc();
        expect([$('shortcut-chip').hidden, menuOpen()]).toEqual([true, true]);
        esc();
        expect(menuOpen()).toBe(false);
    });

    test('everything open at once: each press closes exactly one thing, and the panel is last', () => {
        ai.openDrawer({ focus: false });
        enterFullScreen();
        key(',');                                   // header peeks in, Settings opens
        $('progress-btn').click();                  // and the progress card
        blurToPage();
        const names = () => [['settings', menuOpen()], ['progress', popOpen()], ['peek', headerShown()], ['full screen', zen()], ['ask', askOpen()]].filter(([, on]) => on).map(([n]) => n);
        const closed = [];
        let now = names();
        expect(now).toEqual(expect.arrayContaining(['settings', 'progress', 'peek', 'full screen', 'ask']));
        for (let i = 0; i < 10 && now.length; i++) {
            esc();
            const after = names();
            const gone = now.filter(n => !after.includes(n));
            expect([i, gone.length]).toEqual([i, 1]);          // exactly one thing per press
            expect(after.filter(n => !now.includes(n))).toEqual([]);   // and nothing opened
            closed.push(gone[0]);
            now = after;
        }
        expect(now).toEqual([]);
        expect(closed.indexOf('peek')).toBeLessThan(closed.indexOf('full screen'));
        expect(closed.indexOf('full screen')).toBeLessThan(closed.indexOf('ask'));
        expect(closed[closed.length - 1]).toBe('ask');
    });
});

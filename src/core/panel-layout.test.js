// The Ask AI panel and the Study panel are two panels with ONE layout (core/panel-layout.js): both push the page on a
// wide window, both overlay on a narrow one, only one is open at a time, and both give focus back to their button.
const fs = require('fs');
const path = require('path');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'data.json'), 'utf8'));
const { createStudyConfig } = require('../study/study-config.js');
const config = createStudyConfig(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'study-config.json'), 'utf8')));
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');

jest.mock('../ai/engines/index.js', () => ({ getEngine: () => ({ available: () => ({ ok: true }) }) }));

let ai, study;
const $ = id => document.getElementById(id);
const settle = () => new Promise(r => setTimeout(r, 0));   // lets MutationObserver callbacks run
const showView = (id, other) => { $(id).style.display = 'block'; $(other).style.display = 'none'; };
const bodyHas = c => document.body.classList.contains(c);
const openPanels = () => [...document.querySelectorAll('.ai-drawer')].filter(d => !d.hidden).map(d => d.id);
const realWidth = window.innerWidth;

function boot() {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, aiEngine: 'cloud' }));
    jest.isolateModules(() => {
        ai = require('../ai/ai-panel.js');
        study = require('../study/study-panel.js');   // the same module instances, so one shared layout
    });
    ai.initAi({ data, onCite: jest.fn() });
    study.initStudy({ data, onCite: jest.fn(), config });
}

afterEach(() => { window.innerWidth = realWidth; });

describe('the Ask AI panel pushes the page, like the Study panel', () => {
    test('scroll view on a wide window: the page makes room, the header keeps its width, the panel starts under it', () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        ai.openDrawer({ focus: false });
        expect(bodyHas('panel-push')).toBe(true);
        expect(bodyHas('panel-open')).toBe(true);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('420px');
        expect(document.body.style.getPropertyValue('--panel-top')).not.toBe('');
        expect(document.body.style.getPropertyValue('--panel-w')).toBe('420px');
        ai.closeDrawer();
        expect(bodyHas('panel-push')).toBe(false);
        expect(bodyHas('panel-open')).toBe(false);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('');
    });

    test('narrow window: an overlay, the page is left alone (but the Exit full screen button still knows a panel is open)', () => {
        boot();
        window.innerWidth = 800;
        showView('scroll-container', 'book-container');
        ai.openDrawer({ focus: false });
        expect(bodyHas('panel-push')).toBe(false);
        expect(bodyHas('panel-open')).toBe(true);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('');
    });

    test('a panel dragged so wide that under 560px is left becomes an overlay again, and a narrower one pushes', async () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        ai.openDrawer({ focus: false });
        ai.setPanelWidth(900);
        await settle();
        expect(bodyHas('panel-push')).toBe(false);
        ai.setPanelWidth(500);
        await settle();
        expect(bodyHas('panel-push')).toBe(true);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('500px');
    });

    test('book view: Dynamic drops to one page when under 900px is left; A4 never does; the book is told to re-measure', async () => {
        boot();
        const signals = [];
        window.addEventListener('pooja:layout-changed', () => signals.push(1));
        showView('book-container', 'scroll-container');
        window.innerWidth = 1600;
        ai.openDrawer({ focus: false });
        expect(bodyHas('panel-push')).toBe(true);
        expect(bodyHas('panel-single')).toBe(false);          // 1180px left: room for two pages
        expect(signals.length).toBeGreaterThan(0);
        window.innerWidth = 1300;
        window.dispatchEvent(new Event('resize'));
        expect(bodyHas('panel-single')).toBe(true);           // 880px left: one page
        document.body.dataset.paperSize = 'a4';
        await settle();
        expect(bodyHas('panel-single')).toBe(false);          // a real-size page scrolls sideways instead
        delete document.body.dataset.paperSize;
    });
});

describe('one panel at a time, one layout', () => {
    test('opening Study closes Ask AI, and opening Ask AI closes Study; the page keeps pushing for whichever is open', () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        ai.openDrawer({ focus: false });
        expect(openPanels()).toEqual(['ai-drawer']);
        study.openStudy();
        expect(openPanels()).toEqual(['study-drawer']);
        expect(bodyHas('panel-push')).toBe(true);
        ai.openDrawer({ focus: false });
        expect(openPanels()).toEqual(['ai-drawer']);
        expect(bodyHas('panel-push')).toBe(true);
        expect(document.body.style.getPropertyValue('--panel-w')).toBe('420px');
    });

    test('both panels start in the same place and share one width', () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        ai.openDrawer({ focus: false });
        const aiTop = document.body.style.getPropertyValue('--panel-top');
        study.openStudy();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe(aiTop);
        expect($('study-drawer').style.getPropertyValue('--ai-width')).toBe($('ai-drawer').style.getPropertyValue('--ai-width'));
    });
});

describe('closing', () => {
    test('the close button gives focus back to the Ask AI button, like Study does for its button', () => {
        boot();
        $('ai-btn').hidden = false;
        ai.openDrawer();
        expect($('ai-drawer').contains(document.activeElement)).toBe(true);
        $('ai-drawer').querySelector('.ai-close').click();
        expect($('ai-drawer').hidden).toBe(true);
        expect(document.activeElement).toBe($('ai-btn'));
    });

    test('closing it from code (the assistant switched off, say) does not grab focus', () => {
        boot();
        $('ai-btn').hidden = false;
        ai.openDrawer({ focus: false });
        ai.closeDrawer();
        expect(document.activeElement).not.toBe($('ai-btn'));
    });
});

describe('menus', () => {
    test('with the panel pushed, the header (and so the Settings menu) is stacked above the panel, but below the dialogs', () => {
        const css = fs.readFileSync(path.join(__dirname, 'panel-layout.css'), 'utf8');
        const panelCss = fs.readFileSync(path.join(__dirname, '..', 'ai', 'ai-panel.css'), 'utf8');
        const z = (text, selectorStart) => {
            const rule = text.slice(text.indexOf(selectorStart));
            return parseInt(rule.slice(0, rule.indexOf('}')).match(/z-index:\s*(\d+)/)[1], 10);
        };
        const header = z(css, 'body.panel-push .app-header { z-index');
        expect(header).toBeGreaterThan(z(css, '\n.ai-drawer {'));
        expect(header).toBeLessThan(z(panelCss, '.ai-config-overlay'));
        expect(css).not.toMatch(/(^|\n)\.app-header\s*\{[^}]*z-index/);   // never raised when the panel is only an overlay
    });
});

describe('one width', () => {
    test('the panel\u2019s width includes its edge, so the page is pushed by exactly as much as the panel is wide', () => {
        const css = fs.readFileSync(path.join(__dirname, 'panel-layout.css'), 'utf8');
        const rule = css.slice(css.indexOf('\n.ai-drawer {'));
        expect(rule.slice(0, rule.indexOf('}'))).toMatch(/box-sizing:\s*border-box/);   // Ask AI and Study are the same size, with no 1px overlap
    });
});

describe('one top bar', () => {
    test('both panels build their top bar with the same code: icon and title, wider / narrower, close', () => {
        boot();
        study.openStudy();
        const shape = id => [...$(id).querySelector('.ai-head').children].map(n => n.tagName + '.' + (n.className || ''));
        expect(shape('study-drawer')).toEqual(shape('ai-drawer'));
        expect(shape('ai-drawer')).toEqual(['STRONG.', 'BUTTON.ai-expand', 'BUTTON.ai-close']);
        expect($('ai-drawer').querySelector('.ai-head strong').textContent).toMatch(/Ask AI/);
        expect($('study-drawer').querySelector('.ai-head strong').textContent).toMatch(/Study companion/);
    });

    test('the width button works the same in both: it switches between the normal and the wide size', () => {
        boot();
        window.innerWidth = 1600;
        study.openStudy();
        $('study-drawer').querySelector('.ai-expand').click();
        expect($('ai-drawer').style.getPropertyValue('--ai-width')).toBe('900px');   // one width for both panels
        $('ai-drawer').querySelector('.ai-expand').click();
        expect($('study-drawer').style.getPropertyValue('--ai-width')).toBe('420px');
    });
});

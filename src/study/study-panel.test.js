// Drives the real panel in jsdom with the real data.json: tick -> nudge -> panel -> reveal -> record.
const fs = require('fs');
const path = require('path');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'data.json'), 'utf8'));
const { createStudyConfig } = require('./study-config.js');
const { registerEscLayer, ESC_RANK } = require('../core/esc-layers.js');
const config = createStudyConfig(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'study-config.json'), 'utf8')));
const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');

let panel, mockEngine;
jest.mock('../ai/engines/index.js', () => ({ getEngine: () => mockEngine }));

// Questions only draw on what has been read: the note that names Loka Moodhata must be read too.
const lokaNote = data.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));
const tickBlock = blockId => {
    const set = new Set(JSON.parse(localStorage.getItem('readBlocks') || '[]')).add(blockId).add(lokaNote.id);
    localStorage.setItem('readBlocks', JSON.stringify([...set]));
    document.dispatchEvent(new CustomEvent('pooja:block-read', { detail: { blockId, read: true } }));
};
// A Deva Moodhata block from an item with several blocks: ticking just this one reads only part of its item, so the panel offers the
// comparison and nothing else. (A one-block item is read whole by one tick, which also brings its recall question: two cards, not one.)
const devaBlock = () => data.flatMap(i => (i.blocks || []).length > 1 ? i.blocks : []).find(b => (b.tags || []).includes('Deva Moodhata') && !(b.tags || []).includes('Shasana Devata'));
const $ = id => document.getElementById(id);

function boot({ study = true, onCite = jest.fn() } = {}) {
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
    localStorage.clear(); sessionStorage.clear();
    if (study) localStorage.setItem('settings', JSON.stringify({ studyCompanion: true }));
    mockEngine = null;
    jest.isolateModules(() => { panel = require('./study-panel.js'); });
    panel.initStudy({ data, onCite, config });
    return onCite;
}

afterEach(() => jest.useRealTimers());

test('off by default: the Study button stays hidden and ticks produce nothing', () => {
    boot({ study: false });
    expect($('study-btn').hidden).toBe(true);
    tickBlock(devaBlock().id);
    expect($('study-nudge').hidden).toBe(true);
    expect($('study-badge').textContent).toBe('');
});

test('marking a block read shows a nudge (not the panel); opening it lists the question', () => {
    boot();
    expect($('study-btn').hidden).toBe(false);
    tickBlock(devaBlock().id);
    expect($('study-nudge').hidden).toBe(false);
    expect($('study-nudge').textContent).toMatch(/Deva Moodhata vs Loka Moodhata/);
    expect($('study-drawer').hidden).toBe(true);                       // never opens by itself
    expect($('study-badge').textContent).not.toBe('');

    $('study-nudge').querySelector('.study-nudge-open').click();
    expect($('study-drawer').hidden).toBe(false);
    expect($('study-nudge').hidden).toBe(true);
    expect($('study-body').textContent).toContain('You just read about Deva Moodhata. Can you explain how it differs from Loka Moodhata?');
    // the book's words stay hidden until asked for
    expect($('study-body').querySelector('.ai-passage')).toBeNull();
});

test('un-ticking does nothing, and the nudge goes away by itself', () => {
    jest.useFakeTimers();
    boot();
    document.dispatchEvent(new CustomEvent('pooja:block-read', { detail: { blockId: devaBlock().id, read: false } }));
    expect($('study-nudge').hidden).toBe(true);
    tickBlock(devaBlock().id);
    expect($('study-nudge').hidden).toBe(false);
    jest.advanceTimersByTime(16000);
    expect($('study-nudge').hidden).toBe(true);
});

test('reveal shows the book\u2019s words with chips that open the passage; "I got it" records it and it is not asked again', () => {
    const onCite = boot();
    const b = devaBlock();
    tickBlock(b.id);
    $('study-btn').click();
    [...$('study-body').querySelectorAll('button')].find(x => /Show what the FAQs say/.test(x.textContent)).click();
    const chips = $('study-body').querySelectorAll('.ai-passage .ai-cite');
    expect(chips.length).toBeGreaterThan(1);
    expect($('study-body').textContent).toMatch(/What the FAQs say about Loka Moodhata/);
    chips[0].click();
    expect(onCite).toHaveBeenCalledWith(expect.any(String));

    const cardsBefore = $('study-body').querySelectorAll('.study-card').length;
    [...$('study-body').querySelectorAll('button')].find(x => /I got it/.test(x.textContent)).click();
    expect($('study-body').querySelectorAll('.study-card').length).toBe(cardsBefore - 1);
    expect(JSON.parse(localStorage.getItem('studyLog'))['compare:deva moodhata|loka moodhata'].status).toBe('got');

    tickBlock(b.id);                                                    // same topic again
    expect($('study-body').textContent).not.toContain('differs from Loka Moodhata');
});

test('"Review later" keeps it in a review list that can be practised again', () => {
    boot();
    tickBlock(devaBlock().id);
    $('study-btn').click();
    [...$('study-body').querySelectorAll('button')].find(x => /Show what the FAQs say/.test(x.textContent)).click();
    [...$('study-body').querySelectorAll('button')].find(x => /Review later/.test(x.textContent)).click();
    expect($('study-body').textContent).toMatch(/To review \(1\)/);
    [...$('study-body').querySelectorAll('button')].find(x => /Practise again/.test(x.textContent)).click();
    expect($('study-body').textContent).toContain('differs from Loka Moodhata');
});

test('pending questions and the open panel survive a reload of the page', () => {
    boot();
    tickBlock(devaBlock().id);
    $('study-btn').click();
    const saved = sessionStorage.getItem('studySession');
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
    sessionStorage.setItem('studySession', saved);
    jest.isolateModules(() => { panel = require('./study-panel.js'); });
    panel.initStudy({ data, onCite() {}, config });
    expect($('study-drawer').hidden).toBe(false);
    expect($('study-body').textContent).toContain('differs from Loka Moodhata');
});

test('turning the switch on also turns read tracking on, and off hides the button', () => {
    boot({ study: false });
    $('toggle-read-tracking').checked = false;
    $('toggle-study').checked = true;
    $('toggle-study').dispatchEvent(new Event('change', { bubbles: true }));
    expect($('toggle-read-tracking').checked).toBe(true);
    expect($('study-btn').hidden).toBe(false);
    expect(JSON.parse(localStorage.getItem('settings')).studyCompanion).toBe(true);
    $('toggle-study').checked = false;
    $('toggle-study').dispatchEvent(new Event('change', { bubbles: true }));
    expect($('study-btn').hidden).toBe(true);
});

describe('panel size, language and drafts', () => {
    const allIds = data.flatMap(i => (i.blocks || []).map(b => b.id));
    const tagged = tag => data.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes(tag)).id;
    const readEverything = () => localStorage.setItem('readBlocks', JSON.stringify(allIds));
    const fire = id => document.dispatchEvent(new CustomEvent('pooja:block-read', { detail: { blockId: id, read: true } }));
    const cards = () => [...$('study-body').querySelectorAll('.study-card')].filter(c => c.querySelector('.study-answer'));

    test('at most two questions are shown at once; the rest wait behind a button', () => {
        boot(); readEverything();
        ['Nishchaya Naya', 'Deva Moodhata', 'Shasana Devata'].forEach(t => fire(tagged(t)));
        $('study-btn').click();
        expect(cards()).toHaveLength(2);
        const more = [...$('study-body').querySelectorAll('button')].find(b => /more waiting/.test(b.textContent));
        expect(more).toBeDefined();
        more.click();
        expect(cards().length).toBeGreaterThan(2);
        [...$('study-body').querySelectorAll('button')].find(b => /Show fewer/.test(b.textContent)).click();
        expect(cards()).toHaveLength(2);
    });

    test('answering one brings the next waiting question up', () => {
        boot(); readEverything();
        ['Nishchaya Naya', 'Deva Moodhata', 'Shasana Devata'].forEach(t => fire(tagged(t)));
        $('study-btn').click();
        const third = state => state;                       // (just reading the order)
        const before = cards().map(c => c.querySelector('.study-prompt').textContent);
        [...$('study-body').querySelectorAll('button')].find(b => /Show what the FAQs say/.test(b.textContent)).click();
        [...$('study-body').querySelectorAll('button')].find(b => /I got it/.test(b.textContent)).click();
        const after = cards().map(c => c.querySelector('.study-prompt').textContent);
        expect(after).toHaveLength(2);
        expect(after).not.toEqual(before);
    });

    test('Kannada only: the question is Kannada; both: one whole sentence per language', () => {
        boot();
        localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, langs: ['kn'] }));
        tickBlock(devaBlock().id);
        $('study-btn').click();
        expect($('study-body').querySelector('.study-prompt').textContent).toMatch(/[\u0C80-\u0CFF]/);
        expect($('study-body').querySelector('.study-prompt').textContent).not.toMatch(/You just read/);
        expect($('study-body').querySelectorAll('.study-prompt-line')).toHaveLength(1);
    });

    test('a typed answer survives a reload (this tab)', () => {
        boot();
        tickBlock(devaBlock().id);
        $('study-btn').click();
        const box = $('study-body').querySelector('.study-answer');
        box.value = 'my half-written answer'; box.dispatchEvent(new Event('input'));
        const saved = sessionStorage.getItem('studySession');
        document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
        sessionStorage.setItem('studySession', saved);
        jest.isolateModules(() => { panel = require('./study-panel.js'); });
        panel.initStudy({ data, onCite() {}, config });
        expect($('study-body').querySelector('.study-answer').value).toBe('my half-written answer');
    });

    test('the panel has the Ask panel\u2019s width controls, and they share one saved width', () => {
        boot();
        const handle = $('study-resize');
        expect(handle.getAttribute('role')).toBe('separator');
        expect($('study-drawer').querySelector('.ai-expand')).not.toBeNull();
        $('study-drawer').querySelector('.ai-expand').click();                 // widen
        expect(JSON.parse(localStorage.getItem('settings')).aiPanelWidth).toBe(900);
        expect($('study-drawer').style.getPropertyValue('--ai-width')).toBe('900px');
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));   // reset
        expect(JSON.parse(localStorage.getItem('settings')).aiPanelWidth).toBe(420);
    });
});

describe('Study needs Read tracking', () => {
    test('a saved "Study on, Read tracking off" is repaired at load: ticks on, switches locked', () => {
        document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
        localStorage.clear(); sessionStorage.clear();
        localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, readTracking: false }));
        jest.isolateModules(() => { panel = require('./study-panel.js'); });
        // what header.js does at load for its own switch
        $('toggle-read-tracking').addEventListener('change', () => {
            document.body.classList.toggle('show-read-tracking', $('toggle-read-tracking').checked);
            const s = JSON.parse(localStorage.getItem('settings')); s.readTracking = $('toggle-read-tracking').checked; localStorage.setItem('settings', JSON.stringify(s));
        });
        panel.initStudy({ data, onCite() {}, config });
        expect($('toggle-read-tracking').checked).toBe(true);
        expect(document.body.classList.contains('show-read-tracking')).toBe(true);
        expect(JSON.parse(localStorage.getItem('settings')).readTracking).toBe(true);
        expect($('toggle-read-tracking').dataset.locked).toBe('1');
        expect($('home-toggle-read-tracking').checked).toBe(true);
        expect($('home-toggle-read-tracking').dataset.locked).toBe('1');
        expect($('rt-lock-note').hidden).toBe(false);
        expect($('rt-lock-note').textContent).toMatch(/Read tracking stays on while the study companion is on/);
        expect($('home-rt-lock-note').hidden).toBe(false);
    });

    test('switching Study off unlocks Read tracking (it stays on) in both places', () => {
        boot();
        expect($('toggle-read-tracking').dataset.locked).toBe('1');
        $('toggle-study').checked = false;
        $('toggle-study').dispatchEvent(new Event('change', { bubbles: true }));
        expect($('toggle-read-tracking').dataset.locked).toBe('');
        expect($('home-toggle-read-tracking').dataset.locked).toBe('');
        expect($('toggle-read-tracking').checked).toBe(true);
        expect($('rt-lock-note').hidden).toBe(true);
        expect($('home-rt-lock-note').hidden).toBe(true);
    });

    test('trying to switch Read tracking off while Study is on is refused, and the note lights up to say why', () => {
        boot();
        const rt = $('toggle-read-tracking');
        rt.click();                                              // what a tap does
        expect(rt.checked).toBe(true);                           // refused
        expect($('rt-lock-note').classList.contains('rt-lock-flash')).toBe(true);
        $('home-toggle-read-tracking').click();
        expect($('home-toggle-read-tracking').checked).toBe(true);
        expect($('home-rt-lock-note').classList.contains('rt-lock-flash')).toBe(true);
    });

    test('with Study off, Read tracking switches normally', () => {
        boot({ study: false });
        const rt = $('toggle-read-tracking');
        rt.click();
        expect(rt.checked).toBe(true);
        rt.click();
        expect(rt.checked).toBe(false);
    });
});

describe('settings lists', () => {
    const order = (root, prefix) => [...root.querySelectorAll('input[type="checkbox"]')].map(i => i.id.replace(prefix, '')).filter(id => /^(videos|qrs|read-tracking|study|offline)$/.test(id));
    test('the header menu and the Home page list their switches in the same order', () => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const header = order(doc.querySelector('.menu-dropdown, #settings-menu, #settings-dropdown') || doc.body, 'toggle-');
        const home = order(doc.querySelector('.home-settings'), 'home-toggle-');
        expect(header.length).toBe(5);
        expect(header).toEqual(['videos', 'qrs', 'read-tracking', 'study', 'offline']);
        expect(home).toEqual(header);
    });
});

describe('with a hosted AI engine', () => {
    const hosted = reply => ({ id: 'cloud', available: () => ({ ok: true }), generate: jest.fn(async () => reply) });
    const flush = () => new Promise(r => setTimeout(r, 0));
    const open = () => { tickBlock(devaBlock().id); $('study-btn').click(); };
    const btn = re => [...$('study-body').querySelectorAll('button')].find(x => re.test(x.textContent));

    test('no AI buttons without an engine, or with an on-device one', () => {
        boot(); open();
        expect(btn(/AI/)).toBeUndefined();
        mockEngine = { id: 'local', available: () => ({ ok: true }), generate: jest.fn() };
        $('study-btn').click(); $('study-btn').click();
        expect(btn(/AI/)).toBeUndefined();
    });

    test('"Another question from the AI" adds a validated question; nothing is sent until clicked', async () => {
        boot(); open();
        const sent = jest.fn();
        mockEngine = hosted('');
        mockEngine.generate = jest.fn(async (messages) => {
            sent(messages);
            const label = /\[([A-Z]-\d+\.\d+)\]/.exec(messages[1].content)[1];
            return JSON.stringify({ question: 'What is Deva Moodhata?', answer: `Delusion about Bhagawan [${label}].` });
        });
        $('study-btn').click(); $('study-btn').click();                 // re-render with the engine present
        expect(sent).not.toHaveBeenCalled();
        btn(/Another question from the AI/).click();
        await flush(); await flush();
        expect(sent).toHaveBeenCalledTimes(1);
        expect($('study-body').textContent).toContain('What is Deva Moodhata?');
        expect($('study-body').textContent).toContain('Question from the AI');
    });

    const labelsIn = messages => [...messages[1].content.matchAll(/\[([A-Z]-\d+\.\d+)\]/g)].map(m => m[1]);

    test('each click uses a different part of what was read, so the questions differ', async () => {
        boot(); open();
        const firstLabels = [];
        mockEngine = hosted('');
        mockEngine.generate = jest.fn(async (messages) => {
            const labels = labelsIn(messages);
            firstLabels.push(labels[0]);
            return JSON.stringify({ question: `Question about ${labels[0]}?`, answer: `See [${labels[0]}].` });
        });
        $('study-btn').click(); $('study-btn').click();
        btn(/Another question from the AI/).click(); await flush(); await flush();
        btn(/Another question from the AI/).click(); await flush(); await flush();
        expect(firstLabels).toHaveLength(2);
        expect(firstLabels[0]).not.toBe(firstLabels[1]);
        expect($('study-body').textContent).toContain(`Question about ${firstLabels[0]}?`);
        expect($('study-body').textContent).toContain(`Question about ${firstLabels[1]}?`);
        expect($('study-body').textContent).toMatch(/Question from the AI \u00B7 about /);
    });

    test('the same question coming back is not added twice; earlier questions are sent to avoid', async () => {
        boot(); open();
        mockEngine = hosted('');
        mockEngine.generate = jest.fn(async (messages) => JSON.stringify({ question: 'What is Deva Moodhata?', answer: `Delusion [${labelsIn(messages)[0]}].` }));
        $('study-btn').click(); $('study-btn').click();
        btn(/Another question from the AI/).click(); await flush(); await flush();
        const before = mockEngine.generate.mock.calls.length;
        btn(/Another question from the AI/).click(); await flush(); await flush(); await flush(); await flush();
        const cards = [...$('study-body').querySelectorAll('.study-prompt')].filter(p => p.textContent === 'What is Deva Moodhata?');
        expect(cards).toHaveLength(1);                                           // not piled up
        expect(mockEngine.generate.mock.calls.length - before).toBeLessThanOrEqual(3);   // gave up after a few tries
        expect(mockEngine.generate.mock.calls[before][0][1].content).toContain('What is Deva Moodhata?');   // and was told not to repeat it
        expect($('study-body').textContent).toMatch(/already had/);
    });

    test('an AI question that cites nothing real is dropped with a message', async () => {
        boot(); open();
        mockEngine = hosted('{"question":"Q?","answer":"No citation."}');
        $('study-btn').click(); $('study-btn').click();
        btn(/Another question from the AI/).click();
        await flush(); await flush();
        expect($('study-body').textContent).not.toContain('Q?');
        expect($('study-body').textContent).toMatch(/didn.t produce a question it could back up/);
    });

    test('"Check my answer" shows cited feedback; uncited feedback is replaced by the passages', async () => {
        boot(); open();
        mockEngine = hosted('placeholder');
        $('study-btn').click(); $('study-btn').click();
        const box = $('study-body').querySelector('.study-answer');
        box.value = 'my answer'; box.dispatchEvent(new Event('input'));
        mockEngine.generate = jest.fn(async (messages) => {
            const label = /\[([A-Z]-\d+\.\d+)\]/.exec(messages[1].content)[1];
            return `Good start [${label}].`;
        });
        btn(/Check my answer/).click();
        await flush(); await flush();
        expect($('study-body').querySelector('.study-feedback .ai-cite')).not.toBeNull();

        mockEngine.generate = jest.fn(async () => 'You are right.');
        btn(/Check my answer/).click();
        await flush(); await flush();
        expect($('study-body').textContent).toMatch(/couldn.t give feedback it could back up/);
        expect($('study-body').querySelector('.ai-passage')).not.toBeNull();   // the book's words are shown instead
    });

    test('after a check gives its comment, "I got it" and "Review later" are there without opening the passages', async () => {
        boot(); open();
        mockEngine = hosted('placeholder');
        $('study-btn').click(); $('study-btn').click();
        const box = $('study-body').querySelector('.study-answer');
        box.value = 'my answer'; box.dispatchEvent(new Event('input'));
        expect(btn(/I got it/)).toBeUndefined();                              // not before anything has been compared
        mockEngine.generate = jest.fn(async (messages) => `Good start [${/\[([A-Z]-\d+\.\d+)\]/.exec(messages[1].content)[1]}].`);
        btn(/Check my answer/).click();
        await flush(); await flush();
        expect($('study-body').querySelector('.ai-passage')).toBeNull();     // the passages are still closed
        expect([...$('study-body').querySelectorAll('.study-primary')].map(b => b.textContent)).toEqual(['I got it']);
        expect(btn(/Review later/)).toBeDefined();
        expect(btn(/Show what the FAQs say/)).toBeDefined();                  // still there, as a secondary button
        btn(/I got it/).click();
        expect(Object.values(JSON.parse(localStorage.getItem('studyAnswers')))[0].tries[0]).toMatchObject({ text: 'my answer', status: 'got' });
    });

    test('a check that failed does not offer to finish', async () => {
        boot(); open();
        mockEngine = hosted('placeholder');
        $('study-btn').click(); $('study-btn').click();
        const box = $('study-body').querySelector('.study-answer');
        box.value = 'my answer'; box.dispatchEvent(new Event('input'));
        mockEngine.generate = jest.fn(async () => { throw new Error('offline'); });
        btn(/Check my answer/).click();
        await flush(); await flush();
        expect($('study-body').textContent).toMatch(/offline/);
        expect(btn(/I got it/)).toBeUndefined();
        expect([...$('study-body').querySelectorAll('.study-primary')].map(b => b.textContent)).toEqual(['Show what the FAQs say']);
    });
});

describe('layout, buttons and icons', () => {
    const realWidth = window.innerWidth;
    const settle = () => new Promise(r => setTimeout(r, 0));   // lets MutationObserver callbacks run
    const showView = (id, other) => { $(id).style.display = 'block'; $(other).style.display = 'none'; };
    const pushing = () => document.body.classList.contains('panel-push');
    afterEach(() => { window.innerWidth = realWidth; });

    test('scroll view on a wide window: the open panel pushes the page left by its width; closing gives the room back', () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        panel.openStudy();
        expect(pushing()).toBe(true);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('420px');
        expect(document.body.style.getPropertyValue('--panel-top')).not.toBe('');   // where the panel starts: under the header
        panel.closeStudy();
        expect(pushing()).toBe(false);
        expect(document.body.style.getPropertyValue('--panel-push')).toBe('');
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('');
    });

    test('book view: pushes too; Dynamic drops to one page when under 900px is left; A4 / A3 never do', () => {
        boot();
        const signals = [];
        window.addEventListener('pooja:layout-changed', () => signals.push(1));
        const single = () => document.body.classList.contains('panel-single');
        showView('book-container', 'scroll-container');
        window.innerWidth = 1400;                                  // 980px left beside the panel: room for two pages
        panel.openStudy();
        expect(pushing()).toBe(true);
        expect(single()).toBe(false);
        expect(signals.length).toBeGreaterThan(0);                 // the book was told to re-measure its pages
        panel.closeStudy();
        window.innerWidth = 1280;                                  // 860px left: one page
        panel.openStudy();
        expect(pushing()).toBe(true);
        expect(single()).toBe(true);
        panel.closeStudy();
        expect(single()).toBe(false);                              // closing gives the two pages back
        document.body.dataset.paperSize = 'a4';                    // a real-size preview keeps its spread and scrolls sideways
        panel.openStudy();
        expect(pushing()).toBe(true);
        expect(single()).toBe(false);
        delete document.body.dataset.paperSize;
    });

    test('narrow windows (and a panel dragged too wide) keep the overlay', () => {
        boot();
        window.innerWidth = 900;                                   // under 1000px: no room to share
        showView('scroll-container', 'book-container');
        panel.openStudy();
        expect(pushing()).toBe(false);
        panel.closeStudy();
        showView('book-container', 'scroll-container');
        panel.openStudy();
        expect(pushing()).toBe(false);
        expect(document.body.classList.contains('panel-single')).toBe(false);   // the overlay leaves the pages as they are
    });

    test('it follows the panel width, the view and the paper size while the panel stays open', async () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        panel.openStudy();
        $('study-drawer').querySelector('.ai-expand').click();     // wide: 900 would leave 500px for the page: overlay
        await settle();
        expect(pushing()).toBe(false);
        $('study-resize').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));   // back to 420
        await settle();
        expect(pushing()).toBe(true);
        showView('book-container', 'scroll-container');            // the reader switches to the book view
        await settle();
        expect(pushing()).toBe(true);
        expect(document.body.classList.contains('panel-single')).toBe(false);
        window.innerWidth = 1280;
        window.dispatchEvent(new Event('resize'));                 // a smaller window: now one page
        await settle();
        expect(document.body.classList.contains('panel-single')).toBe(true);
        document.body.dataset.paperSize = 'a3';                    // switching to A3 in Settings brings the spread back
        await settle();
        expect(document.body.classList.contains('panel-single')).toBe(false);
        delete document.body.dataset.paperSize;
    });

    test('peeking the header open in full screen puts the panel under it, and closing the peek puts it back at the top', async () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        const header = document.querySelector('.app-header');
        header.style.position = 'sticky';
        let bottom = 0;                                                         // full screen: the header is hidden
        header.getBoundingClientRect = () => ({ top: bottom - 59, bottom, height: 59 });
        document.body.classList.add('zen-mode');
        panel.openStudy();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('0px');
        bottom = 59;                                                            // the peek button shows the header (display flex: no transition)
        document.body.classList.add('zen-header-visible');
        await settle();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('59px');
        bottom = 0;
        document.body.classList.remove('zen-header-visible');
        await settle();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('0px');
    });

    test('full screen hides the header, so the panel then starts at the top and starts under the header again afterwards', async () => {
        boot();
        window.innerWidth = 1400;
        showView('scroll-container', 'book-container');
        const header = document.querySelector('.app-header');
        header.style.position = 'sticky';
        header.getBoundingClientRect = () => ({ top: 0, bottom: 59, height: 59 });
        panel.openStudy();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('59px');
        header.getBoundingClientRect = () => ({ top: -59, bottom: 0, height: 59 });   // full screen slides the header away
        document.body.classList.add('zen-mode');
        await settle();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('0px');
        header.getBoundingClientRect = () => ({ top: 0, bottom: 59, height: 59 });
        document.body.classList.remove('zen-mode');
        await settle();
        expect(document.body.style.getPropertyValue('--panel-top')).toBe('59px');
        expect(document.body.classList.contains('panel-open')).toBe(true);              // lets the Exit full screen button step aside
        expect(document.body.style.getPropertyValue('--panel-w')).toBe('420px');
        panel.closeStudy();
        expect(document.body.classList.contains('panel-open')).toBe(false);
        expect(document.body.style.getPropertyValue('--panel-w')).toBe('');
    });

    test('there is one primary button: Show before the passages are open, I got it after (and Hide is a quiet link)', () => {
        boot();
        tickBlock(devaBlock().id);
        panel.openStudy();
        const body = $('study-body');
        expect([...body.querySelectorAll('.study-primary')].map(b => b.textContent)).toEqual(['Show what the FAQs say']);
        expect(body.querySelector('.study-link')).toBeNull();
        expect(body.textContent).toMatch(/compare with what the FAQs say/i);
        body.querySelector('.study-primary').click();
        expect([...body.querySelectorAll('.study-primary')].map(b => b.textContent)).toEqual(['I got it']);
        expect(body.querySelector('.study-link').textContent).toBe('Hide what the FAQs say');
        body.querySelector('.study-link').click();                 // hiding brings Show back
        expect(body.querySelector('.study-primary').textContent).toBe('Show what the FAQs say');
    });

    test('icons are SVG, not emoji or text glyphs', () => {
        boot();
        tickBlock(devaBlock().id);
        expect($('study-nudge').querySelector('svg')).not.toBeNull();
        panel.openStudy();
        $('study-body').querySelector('.study-primary').click();
        const glyphs = /[\u2715\u2922\u2713\u21BB\u2728\u{1F393}]/u;
        expect($('study-drawer').textContent).not.toMatch(glyphs);
        expect($('study-nudge').textContent).not.toMatch(glyphs);
        expect($('study-drawer').querySelector('.ai-close svg')).not.toBeNull();
        expect($('study-drawer').querySelector('.ai-expand svg')).not.toBeNull();
        expect($('study-body').querySelectorAll('.study-actions svg').length).toBeGreaterThanOrEqual(2);
    });

    test('the nudge stands above the Prev / Next bar in the book view only', () => {
        boot();
        showView('book-container', 'scroll-container');
        tickBlock(devaBlock().id);
        expect($('study-nudge').classList.contains('study-nudge--above-bar')).toBe(true);
        boot();
        showView('scroll-container', 'book-container');
        tickBlock(devaBlock().id);
        expect($('study-nudge').classList.contains('study-nudge--above-bar')).toBe(false);
    });

    test('closing the panel returns focus to the Study button, but not when the Ask panel takes over', () => {
        boot();
        panel.openStudy();
        expect(document.activeElement).toBe($('study-drawer').querySelector('.ai-close'));
        panel.closeStudy();
        expect(document.activeElement).toBe($('study-btn'));
        panel.openStudy();
        $('ai-btn').focus();
        $('ai-btn').click();                                       // opening Ask closes Study without taking focus back
        expect(document.activeElement).toBe($('ai-btn'));
    });
});

describe('History: finished questions with the reader\u2019s own answers', () => {
    const tab = name => document.querySelector(`#study-tabs [data-tab="${name}"]`);
    const body = () => $('study-body');
    const click = re => [...body().querySelectorAll('button')].find(b => re.test(b.textContent)).click();
    const type = text => { const box = body().querySelector('.study-answer'); box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); };
    const finishFirst = (text, label = /I got it/) => { type(text); click(/Show what the FAQs say/); click(label); };
    const start = () => { boot(); tickBlock(devaBlock().id); panel.openStudy(); };
    const stored = () => JSON.parse(localStorage.getItem('studyAnswers') || '{}');
    const openRow = () => { const h = body().querySelector('.study-hrow-head'); if (h.getAttribute('aria-expanded') !== 'true') h.click(); };
    // A fresh page load: new DOM and new module state, same saved data.
    const reboot = () => {
        document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
        jest.isolateModules(() => { panel = require('./study-panel.js'); });
        panel.initStudy({ data, onCite() {}, config });
        panel.openStudy();
    };

    test('finishing a question records the try with the typed answer, and History lists it with its status', () => {
        start();
        finishFirst('  adho gaami  ');
        const [id, entry] = Object.entries(stored())[0];
        expect(entry.tries).toHaveLength(1);
        expect(entry.tries[0]).toMatchObject({ text: 'adho gaami', status: 'got' });
        expect(entry.title).toBeTruthy();
        tab('history').click();
        expect(tab('history').textContent).toBe('History (1)');
        const row = body().querySelector('.study-hrow');
        expect(row.querySelector('.study-hrow-title').textContent).toBe(entry.title);
        expect(row.querySelector('.study-chip').textContent).toBe('Got it');
        expect(body().textContent).not.toContain('adho gaami');       // collapsed until opened
        row.querySelector('.study-hrow-head').click();
        expect(body().querySelector('.study-try-text').textContent).toBe('adho gaami');
        expect(JSON.parse(localStorage.getItem('studyLog'))[id].status).toBe('got');   // the synced log is unchanged in shape
    });

    test('Try again starts a new try and keeps the old one; the second finish adds to the list', () => {
        start();
        finishFirst('first answer', /Review later/);
        tab('history').click();
        body().querySelector('.study-hrow-head').click();
        click(/Try again/);
        expect(tab('questions').classList.contains('on')).toBe(true);          // back on the question
        expect(body().querySelector('.study-answer').value).toBe('');
        finishFirst('second answer');
        const entry = Object.values(stored())[0];
        expect(entry.tries.map(t => [t.text, t.status])).toEqual([['first answer', 'again'], ['second answer', 'got']]);
        tab('history').click();
        expect(body().querySelector('.study-hrow-meta').textContent).toMatch(/2 tries/);
        openRow();
        const texts = [...body().querySelectorAll('.study-try-text')].map(n => n.textContent);
        expect(texts).toEqual(['second answer', 'first answer']);               // newest first
    });

    test('Delete answers asks first, then removes the typed text but keeps the tries and their status', () => {
        start();
        finishFirst('my private answer');
        tab('history').click();
        body().querySelector('.study-hrow-head').click();
        click(/Delete answers/);
        expect(body().querySelector('.study-confirm')).not.toBeNull();
        expect(stored()[Object.keys(stored())[0]].tries[0].text).toBe('my private answer');   // nothing deleted yet
        click(/^Cancel$/);
        expect(body().querySelector('.study-confirm')).toBeNull();
        click(/Delete answers/);
        click(/^Delete$/);
        const entry = Object.values(stored())[0];
        expect(entry.tries[0]).toMatchObject({ text: '', status: 'got' });
        expect(body().textContent).not.toContain('my private answer');
        expect(body().textContent).toMatch(/No answer typed/);
    });

    test('Delete all answers clears every typed answer after a confirmation', () => {
        start();
        finishFirst('answer one');
        tab('history').click();
        click(/Delete all answers/);
        expect(body().querySelector('.study-confirm')).not.toBeNull();
        click(/^Delete$/);
        expect(Object.values(stored()).every(a => a.tries.every(t => !t.text))).toBe(true);
        expect([...body().querySelectorAll('button')].some(b => /Delete all answers/.test(b.textContent))).toBe(false);
    });

    test('with \u201CKeep my typed answers\u201D off, the try is recorded without the text', () => {
        start();
        tab('history').click();
        const keep = body().querySelector('.study-hist-top input');
        keep.checked = false;
        keep.dispatchEvent(new Event('change', { bubbles: true }));
        expect(JSON.parse(localStorage.getItem('settings')).studyKeepAnswers).toBe(false);   // a synced setting, saved with the others
        tab('questions').click();
        finishFirst('should not be kept');
        const entry = Object.values(stored())[0];
        expect(entry.tries[0]).toMatchObject({ text: '', status: 'got' });
    });

    test('questions finished before answers were kept still show, with a status and no tries; \u201CReview\u201D filter works', () => {
        start();
        finishFirst('', /Review later/);                                         // one question marked Review
        const log = JSON.parse(localStorage.getItem('studyLog'));
        localStorage.removeItem('studyAnswers');                                 // as if it was finished by an older version
        reboot();
        tab('history').click();
        expect(Object.keys(log)).toHaveLength(1);
        expect(body().querySelectorAll('.study-hrow')).toHaveLength(1);
        expect(body().querySelector('.study-chip').textContent).toBe('Review');
        openRow();
        expect(body().textContent).toMatch(/before answers were kept/);
        const only = body().querySelectorAll('.study-hist-top input')[1];
        only.checked = true;
        only.dispatchEvent(new Event('change', { bubbles: true }));
        expect(body().querySelectorAll('.study-hrow')).toHaveLength(1);        // it is a Review one
    });

    test('an AI-written question can be tried again from History (its text and block are kept)', () => {
        start();
        localStorage.setItem('studyAnswers', JSON.stringify({ 'ai:1': { kind: 'ai', title: 'What happens to a Deva Moodhata follower?', focus: devaBlock().id, tries: [{ at: 1, text: 'adhogati', status: 'again' }] } }));
        reboot();
        tab('history').click();
        openRow();
        click(/Try again/);
        expect(body().querySelector('.study-prompt').textContent).toBe('What happens to a Deva Moodhata follower?');
        expect(body().querySelector('.study-kind').textContent).toMatch(/Question from the AI/);
    });

    test('the Questions tab shows how many are waiting; History starts empty with a hint', () => {
        boot();
        panel.openStudy();
        tab('history').click();
        expect(body().textContent).toMatch(/Questions you finish are listed here/);
        tickBlock(devaBlock().id);
        expect(tab('questions').textContent).toMatch(/^Questions \(\d+\)$/);
    });
});

describe('Esc closes one thing at a time', () => {
    const esc = target => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const open = () => { boot(); tickBlock(devaBlock().id); panel.openStudy(); };
    const isOpen = () => !$('study-drawer').hidden;
    const seenByPage = [];
    beforeEach(() => { seenByPage.length = 0; });

    test('in the answer box: the first Esc leaves the box (the text stays), the second closes the panel', () => {
        open();
        const box = $('study-body').querySelector('.study-answer');
        box.focus();
        box.value = 'half an answer'; box.dispatchEvent(new Event('input', { bubbles: true }));
        esc(box);
        expect(isOpen()).toBe(true);
        expect(document.activeElement).not.toBe(box);
        expect($('study-drawer').contains(document.activeElement)).toBe(true);   // focus stays in the panel
        expect($('study-body').querySelector('.study-answer').value).toBe('half an answer');
        esc(document.activeElement);
        expect(isOpen()).toBe(false);
    });

    test('a "Delete?" question is cancelled first, then the panel closes', () => {
        open();
        $('study-body').querySelector('.study-answer').value = 'private';
        $('study-body').querySelector('.study-answer').dispatchEvent(new Event('input', { bubbles: true }));
        [...$('study-body').querySelectorAll('button')].find(b => /Show what the FAQs say/.test(b.textContent)).click();
        [...$('study-body').querySelectorAll('button')].find(b => /I got it/.test(b.textContent)).click();
        document.querySelector('#study-tabs [data-tab="history"]').click();
        $('study-body').querySelector('.study-hrow-head').click();
        const del = [...$('study-body').querySelectorAll('button')].find(b => /Delete answers/.test(b.textContent));
        del.click();
        expect($('study-body').querySelector('.study-confirm')).not.toBeNull();
        const inPanel = [...$('study-body').querySelectorAll('button')].find(b => /^Cancel$/.test(b.textContent));
        inPanel.focus();
        esc(inPanel);
        expect($('study-body').querySelector('.study-confirm')).toBeNull();
        expect(isOpen()).toBe(true);
        $('study-drawer').querySelector('.ai-close').focus();
        esc(document.activeElement);
        expect(isOpen()).toBe(false);
    });

    test('with focus in the panel, the press is not also seen by the rest of the page (e.g. leaving full screen)', () => {
        open();
        document.body.classList.add('zen-mode');
        document.addEventListener('keydown', e => { if (e.key === 'Escape') seenByPage.push(1); });
        $('study-drawer').querySelector('.ai-close').focus();
        esc(document.activeElement);
        expect(isOpen()).toBe(false);
        expect(seenByPage).toHaveLength(0);
        expect(document.body.classList.contains('zen-mode')).toBe(true);        // still in full screen: the next Esc leaves it
        document.body.classList.remove('zen-mode');
    });

    test('with focus on the page: in full screen the press only leaves full screen; the panel stays', () => {
        open();
        document.body.classList.add('zen-mode');
        const leaveZen = () => document.body.classList.remove('zen-mode');            // what the page's own layer does (header.js)
        const off = registerEscLayer({ id: 'full-screen', rank: ESC_RANK.FULL_SCREEN, isOpen: () => document.body.classList.contains('zen-mode'), close: leaveZen });
        document.activeElement.blur();                                            // focus on the page, as after a click there
        esc(document.body);
        expect(document.body.classList.contains('zen-mode')).toBe(false);
        expect(isOpen()).toBe(true);                                              // one press, one thing
        esc(document.body);
        expect(isOpen()).toBe(false);                                             // the next one closes the panel
        off();
    });

    test('a dialog on top (video, share) takes the press, even with focus still in the panel', () => {
        open();
        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        document.body.appendChild(dialog);
        // A dialog takes the press by being a modal layer of core/esc-layers.js (the real ones: video, share, AI setup, the "?" list).
        const off = registerEscLayer({ id: 'dialog', rank: ESC_RANK.MODAL, isOpen: () => !dialog.hidden, close: () => { dialog.hidden = true; } });
        $('study-drawer').querySelector('.ai-close').focus();
        esc(document.activeElement);
        expect(isOpen()).toBe(true);                                             // the dialog took the press
        expect(dialog.hidden).toBe(true);
        esc(document.activeElement);                                             // the dialog is gone: the panel answers again
        expect(isOpen()).toBe(false);
        off();
        dialog.remove();
    });

    test('with focus on the page and an open menu: the press closes the menu, not the panel', () => {
        open();
        const menu = $('settings-menu');
        menu.style.display = 'block';
        const off = registerEscLayer({ id: 'settings-menu', rank: ESC_RANK.MENU, isOpen: () => menu.style.display === 'block', close: () => { menu.style.display = 'none'; } });   // what header.js registers
        document.activeElement.blur();                                            // focus on the page, as after a click there
        esc(document.body);
        expect(isOpen()).toBe(true);
        expect(menu.style.display).toBe('none');
        esc(document.body);
        expect(isOpen()).toBe(false);
        off();
    });

    test('Ctrl/Cmd+Enter in the answer box presses the card\'s one main button: Show first, then "I got it"', () => {
        open();
        const box = () => $('study-body').querySelector('.study-answer');
        box().focus();
        const ctrlEnter = (init = {}) => box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true, ...init }));
        expect(ctrlEnter()).toBe(false);                                               // the press was used (preventDefault)
        expect($('study-body').querySelector('.ai-passage')).not.toBeNull();            // "Show what the FAQs say" was pressed
        box().focus();
        ctrlEnter({ ctrlKey: false, metaKey: true });                                   // Cmd on a Mac
        expect($('study-body').querySelector('.study-card')).toBeNull();                // "I got it" finished the question
    });

    test('a plain Enter in the answer box (a new line), or a composing one, does not press anything', () => {
        open();
        const box = $('study-body').querySelector('.study-answer');
        box.focus();
        expect(box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))).toBe(true);
        expect(box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true }))).toBe(true);
        expect($('study-body').querySelector('.ai-passage')).toBeNull();
    });
});

describe('typed answers and sync', () => {
    const settle = () => new Promise(r => setTimeout(r, 0));
    const tab = name => document.querySelector(`#study-tabs [data-tab="${name}"]`);
    test('saving a try and deleting answers both announce the change, so sync can carry them', () => {
        boot(); tickBlock(devaBlock().id); panel.openStudy();
        const heard = [];
        document.addEventListener('pooja:study-answers-changed', () => heard.push(1));
        $('study-body').querySelector('.study-answer').value = 'adho gaami';
        $('study-body').querySelector('.study-answer').dispatchEvent(new Event('input', { bubbles: true }));
        [...$('study-body').querySelectorAll('button')].find(b => /Show what the FAQs say/.test(b.textContent)).click();
        [...$('study-body').querySelectorAll('button')].find(b => /I got it/.test(b.textContent)).click();
        expect(heard).toHaveLength(1);
        tab('history').click();
        $('study-body').querySelector('.study-hrow-head').click();
        [...$('study-body').querySelectorAll('button')].find(b => /Delete answers/.test(b.textContent)).click();
        [...$('study-body').querySelectorAll('button')].find(b => /^Delete$/.test(b.textContent)).click();
        expect(heard).toHaveLength(2);
        const saved = Object.values(JSON.parse(localStorage.getItem('studyAnswers')))[0];
        expect(saved.cleared).toBeGreaterThan(0);                                  // the deletion carries a time, so it wins on other devices
        expect(saved.tries[0].text).toBe('');
    });

    test('answers that sync stored from another device show up in History after refreshStudyLog', async () => {
        boot(); panel.openStudy();
        tab('history').click();
        expect($('study-body').textContent).toMatch(/Questions you finish are listed here/);
        localStorage.setItem('studyAnswers', JSON.stringify({ 'ai:7': { kind: 'ai', title: 'What does Deva Moodhata mean?', focus: devaBlock().id, tries: [{ at: 1000, text: 'typed on my phone', status: 'got' }] } }));
        panel.refreshStudyLog();
        await settle();
        expect(tab('history').textContent).toBe('History (1)');
        $('study-body').querySelector('.study-hrow-head').click();
        expect($('study-body').textContent).toContain('typed on my phone');
    });
});

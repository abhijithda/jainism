// app-shared-index.test.js — Ask AI and the Study companion share one lazy retrieval index (createIndex runs at most once per load).
const fs = require('fs');
const path = require('path');

const mockCreateIndexSpy = jest.fn();

jest.mock('../../src/ai/retrieval.js', () => {
    const actual = jest.requireActual('../../src/ai/retrieval.js');
    mockCreateIndexSpy.mockImplementation((...args) => actual.createIndex(...args));
    return {
        ...actual,
        createIndex: (...args) => mockCreateIndexSpy(...args),
    };
});

const { bootApp, ROOT } = require('./helpers/boot-app');
const studyConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'study-config.json'), 'utf8'));

const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockCreateIndexSpy.mockClear();
});

test('booting builds no index; Study and Ask AI share one createIndex() call', async () => {
    localStorage.setItem('settings', JSON.stringify({
        studyCompanion: true,
        readTracking: true,
        aiEngine: 'cloud',
        aiCloudSource: 'site',
    }));

    await bootApp('');
    // bootApp mocks fetch() for data.json; ensure study-config also resolves cleanly if re-queried and cloud POST answers.
    global.fetch = jest.fn(async (url) => {
        if (String(url).includes('study-config.json')) return { ok: true, json: async () => studyConfig };
        if (String(url).includes('search-synonyms.json')) return { ok: true, json: async () => [] };
        return { ok: true, json: async () => ({ text: 'See [Q-3.1].' }) };
    });

    expect(mockCreateIndexSpy).not.toHaveBeenCalled();

    // 1. Trigger Study by marking a block read in Scroll view.
    document.getElementById('home-open-scroll').click();
    await flush();
    const tick = document.querySelector('#scroll-container .read-tick');
    expect(tick).not.toBeNull();
    tick.click();
    expect(mockCreateIndexSpy).toHaveBeenCalledTimes(1);

    // 2. Trigger Ask AI with a real question.
    document.getElementById('ai-btn').click();
    document.getElementById('ai-input').value = 'shasana devata';
    document.getElementById('ai-send').click();
    for (let i = 0; i < 40 && document.getElementById('ai-send').disabled; i++) await flush();

    expect(mockCreateIndexSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('ai-messages').textContent).toContain('See');
}, 15000);

test('Ask AI first, then Study also reuses the same single createIndex() call', async () => {
    localStorage.setItem('settings', JSON.stringify({
        studyCompanion: true,
        readTracking: true,
        aiEngine: 'cloud',
        aiCloudSource: 'site',
    }));

    await bootApp('');
    global.fetch = jest.fn(async (url) => {
        if (String(url).includes('study-config.json')) return { ok: true, json: async () => studyConfig };
        if (String(url).includes('search-synonyms.json')) return { ok: true, json: async () => [] };
        return { ok: true, json: async () => ({ text: 'See [Q-3.1].' }) };
    });

    expect(mockCreateIndexSpy).not.toHaveBeenCalled();

    // 1. Trigger Ask AI first.
    document.getElementById('ai-btn').click();
    document.getElementById('ai-input').value = 'shasana devata';
    document.getElementById('ai-send').click();
    for (let i = 0; i < 40 && document.getElementById('ai-send').disabled; i++) await flush();
    expect(mockCreateIndexSpy).toHaveBeenCalledTimes(1);

    // 2. Trigger Study by marking a block read in Scroll view.
    document.getElementById('home-open-scroll').click();
    await flush();
    document.querySelector('#scroll-container .read-tick').click();
    expect(mockCreateIndexSpy).toHaveBeenCalledTimes(1);
}, 15000);

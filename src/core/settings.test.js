const {
    loadSettings,
    saveSettings,
    SETTINGS_KEY,
    PAPER_SIZES,
    THEMES,
    AI_ENGINES,
    AI_CLOUD_SOURCES,
    AI_LOCAL_TIERS,
    AI_LOCAL_SOURCES,
    AI_PROVIDERS,
    AI_PANEL_WIDTH_MIN,
    AI_PANEL_WIDTH_MAX,
} = require('./settings');

// Every assertion below that checks the full loadSettings() object includes
// these two defaults alongside langs/videos/qrs/readTracking — paper-size.js
// and font-scale.js each cover their own setting's applied *behavior*; this
// file only covers the shared schema (defaults/validation) that both of
// those settings, and every other one, are validated against here.
const DEFAULT_PAPER_FONT = { paperSize: 'dynamic', fontScale: 1, studyCompanion: false, studyKeepAnswers: true, aiEngine: 'off', aiCloudSource: 'site', aiLocalModel: 'small', aiCustom: { provider: 'anthropic', baseUrl: '', model: '' }, aiLocalSource: 'browser', aiLocalServer: { baseUrl: 'http://localhost:11434/v1', model: '' }, aiPanelWidth: 420, keyboardShortcuts: true, theme: 'auto' };

beforeEach(() => {
    localStorage.clear();
});

describe('loadSettings / saveSettings', () => {
    test('defaults every field when nothing has ever been saved', () => {
        expect(loadSettings()).toEqual({ langs: ['kn', 'en'], videos: true, qrs: true, readTracking: false, offline: false, ...DEFAULT_PAPER_FONT });
    });

    test('saveSettings merges a partial update into the existing saved settings', () => {
        saveSettings({ qrs: true });
        saveSettings({ readTracking: true });

        expect(loadSettings()).toEqual({ langs: ['kn', 'en'], videos: true, qrs: true, readTracking: true, offline: false, ...DEFAULT_PAPER_FONT });
    });

    test('drops unknown/stale lang codes and falls back to defaults if none remain valid', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ langs: ['xx', 'yy'] }));
        expect(loadSettings().langs).toEqual(['kn', 'en']);
    });

    test('aiEngine accepts off/cloud/local and falls back to off for anything else', () => {
        AI_ENGINES.forEach(engine => {
            saveSettings({ aiEngine: engine });
            expect(loadSettings().aiEngine).toBe(engine);
        });
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiEngine: 'gpt' }));
        expect(loadSettings().aiEngine).toBe('off');
    });

    test('aiEngine has three choices: off, cloud and local', () => {
        expect(AI_ENGINES).toEqual(['off', 'cloud', 'local']);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiEngine: 'custom' }));
        expect(loadSettings().aiEngine).toBe('off');          // not a choice any more; no migration needed yet
    });

    test('aiCloudSource says whose cloud service to use: this site\u2019s (default) or the reader\u2019s own', () => {
        expect(AI_CLOUD_SOURCES).toEqual(['site', 'own']);
        expect(loadSettings().aiCloudSource).toBe('site');
        saveSettings({ aiCloudSource: 'own' });
        expect(loadSettings().aiCloudSource).toBe('own');
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiCloudSource: 'elsewhere' }));
        expect(loadSettings().aiCloudSource).toBe('site');
    });

    test('aiLocalModel accepts the three sizes and falls back to small', () => {
        expect(AI_LOCAL_TIERS).toEqual(['small', 'medium', 'large']);
        AI_LOCAL_TIERS.forEach(t => {
            saveSettings({ aiLocalModel: t });
            expect(loadSettings().aiLocalModel).toBe(t);
        });
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiLocalModel: 'huge' }));
        expect(loadSettings().aiLocalModel).toBe('small');
    });

    test('aiCustom keeps the provider, address and model; junk is cleaned or defaulted', () => {
        saveSettings({ aiCustom: { provider: 'openai', baseUrl: '  https://x.test/v1  ', model: ' m1 ' } });
        expect(loadSettings().aiCustom).toEqual({ provider: 'openai', baseUrl: 'https://x.test/v1', model: 'm1' });
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiCustom: { provider: 'bing', baseUrl: 5, model: 'x'.repeat(500) } }));
        const c = loadSettings().aiCustom;
        expect(AI_PROVIDERS).toContain(c.provider);
        expect(c.provider).toBe('anthropic');
        expect(c.baseUrl).toBe('');
        expect(c.model.length).toBe(200);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiCustom: 'nope' }));
        expect(loadSettings().aiCustom).toEqual({ provider: 'anthropic', baseUrl: '', model: '' });
    });

    test('the API key is never part of the settings', () => {
        saveSettings({ aiCustom: { provider: 'anthropic', baseUrl: '', model: '', key: 'sk-secret', apiKey: 'sk-secret' } });
        expect(JSON.stringify(loadSettings())).not.toContain('sk-secret');
        expect(localStorage.getItem(SETTINGS_KEY)).not.toContain('sk-secret');
    });

    test('aiPanelWidth is saved, rounded and kept within its limits; junk falls back to the default', () => {
        saveSettings({ aiPanelWidth: 640.4 });
        expect(loadSettings().aiPanelWidth).toBe(640);
        saveSettings({ aiPanelWidth: 10 });
        expect(loadSettings().aiPanelWidth).toBe(AI_PANEL_WIDTH_MIN);
        saveSettings({ aiPanelWidth: 99999 });
        expect(loadSettings().aiPanelWidth).toBe(AI_PANEL_WIDTH_MAX);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiPanelWidth: 'wide' }));
        expect(loadSettings().aiPanelWidth).toBe(420);
    });

    test('invalid/unknown paperSize falls back to dynamic', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ paperSize: 'letter' }));
        expect(loadSettings().paperSize).toBe('dynamic');
    });

    test.each(PAPER_SIZES)('accepts a saved paperSize of %s', (size) => {
        saveSettings({ paperSize: size });
        expect(loadSettings().paperSize).toBe(size);
    });

    test('out-of-range or non-numeric fontScale falls back to 1', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ fontScale: 99 }));
        expect(loadSettings().fontScale).toBe(1);

        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ fontScale: 'big' }));
        expect(loadSettings().fontScale).toBe(1);
    });

    test('accepts a saved fontScale within range', () => {
        saveSettings({ fontScale: 1.3 });
        expect(loadSettings().fontScale).toBe(1.3);
    });

    test('every field persists under the same single settings key', () => {
        saveSettings({ qrs: true });
        saveSettings({ fontScale: 1.1 });
        saveSettings({ paperSize: 'a3' });

        expect(localStorage.length).toBe(1);
        const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY));
        expect(raw).toEqual({
            langs: ['kn', 'en'], videos: true, readTracking: false, offline: false, studyCompanion: false, studyKeepAnswers: true, aiEngine: 'off', aiCloudSource: 'site', aiLocalModel: 'small', aiCustom: { provider: 'anthropic', baseUrl: '', model: '' }, aiLocalSource: 'browser', aiLocalServer: { baseUrl: 'http://localhost:11434/v1', model: '' }, aiPanelWidth: 420, keyboardShortcuts: true, theme: 'auto',
            qrs: true, fontScale: 1.1, paperSize: 'a3',
        });
    });

    test('theme defaults to auto, accepts auto/light/dark, and ignores junk values', () => {
        expect(THEMES).toEqual(['auto', 'light', 'dark']);
        expect(loadSettings().theme).toBe('auto');
        for (const t of THEMES) {
            saveSettings({ theme: t });
            expect(loadSettings().theme).toBe(t);
        }
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme: 'sepia' }));
        expect(loadSettings().theme).toBe('auto');
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ theme: 7 }));
        expect(loadSettings().theme).toBe('auto');
    });

    test('offline copy is off by default, can be turned on, and ignores junk values', () => {
        expect(loadSettings().offline).toBe(false);
        saveSettings({ offline: true });
        expect(loadSettings().offline).toBe(true);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ offline: 'yes' }));
        expect(loadSettings().offline).toBe(false);
    });
});

describe('local model source', () => {
    test('defaults to the browser, with Ollama\u2019s own address ready for the server option', () => {
        expect(AI_LOCAL_SOURCES).toEqual(['browser', 'server']);
        const s = loadSettings();
        expect(s.aiLocalSource).toBe('browser');
        expect(s.aiLocalServer).toEqual({ baseUrl: 'http://localhost:11434/v1', model: '' });
    });

    test('saves the source and the server details, trimmed; an empty address falls back to the default', () => {
        saveSettings({ aiLocalSource: 'server', aiLocalServer: { baseUrl: '  http://localhost:1234/v1 ', model: ' llama3.2:3b ' } });
        expect(loadSettings().aiLocalSource).toBe('server');
        expect(loadSettings().aiLocalServer).toEqual({ baseUrl: 'http://localhost:1234/v1', model: 'llama3.2:3b' });
        saveSettings({ aiLocalServer: { baseUrl: '', model: 'x' } });
        expect(loadSettings().aiLocalServer.baseUrl).toBe('http://localhost:11434/v1');
    });

    test('junk is ignored, and a field saved on its own leaves the other alone', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiLocalSource: 'cloud', aiLocalServer: { baseUrl: 5, model: {} } }));
        expect(loadSettings().aiLocalSource).toBe('browser');
        expect(loadSettings().aiLocalServer).toEqual({ baseUrl: 'http://localhost:11434/v1', model: '' });
        saveSettings({ aiLocalModel: 'large' });
        expect(loadSettings().aiLocalServer.baseUrl).toBe('http://localhost:11434/v1');
    });

    test('nothing extra is saved with the server details', () => {
        saveSettings({ aiLocalServer: { baseUrl: 'http://localhost:11434/v1', model: 'm', apiKey: 'sk-secret' } });
        expect(localStorage.getItem(SETTINGS_KEY)).not.toMatch(/sk-secret|apiKey/);
    });
});

describe('loadSettings: language limit', () => {
    beforeEach(() => localStorage.clear());

    test('a saved list of three languages is cut to two, in registry order', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ langs: ['hi', 'en', 'kn'] }));
        expect(loadSettings().langs).toEqual(['kn', 'en']);
    });

    test('Kannada + Hindi and English + Hindi are valid choices', () => {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ langs: ['hi', 'kn'] }));
        expect(loadSettings().langs).toEqual(['kn', 'hi']);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ langs: ['hi', 'en'] }));
        expect(loadSettings().langs).toEqual(['en', 'hi']);
    });

    test('keyboard shortcuts are on by default, can be turned off, and ignore junk values', () => {
        expect(loadSettings().keyboardShortcuts).toBe(true);
        saveSettings({ keyboardShortcuts: false });
        expect(loadSettings().keyboardShortcuts).toBe(false);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ keyboardShortcuts: 'no' }));
        expect(loadSettings().keyboardShortcuts).toBe(true);
    });
});

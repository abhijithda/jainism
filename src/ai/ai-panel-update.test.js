// The "newer model" question Local asks before it would download, seen through the drawer, and "Update now" from the
// model dialog. The engine and the cache check are fakes; the real pieces have their own tests.

const fs = require('fs');
const path = require('path');
const { LOCAL_TIERS } = require('./config');

const OLD = { model: 'Old-1B-q4f16_1-MLC', compat: 'Old-1B-q4f32_1-MLC' };
const mockEngine = { id: 'local', generate: jest.fn(), prepare: jest.fn(), setModels: jest.fn(), available: () => ({ ok: true }) };
jest.mock('./engines/index.js', () => ({ getEngine: () => mockEngine }));
jest.mock('./engines/model-update.js', () => ({
    ...jest.requireActual('./engines/model-update.js'),
    tierUpdateStatus: jest.fn(),
    removeSuperseded: jest.fn(),
}));
jest.mock('./engines/model-folder-memory.js', () => ({
    ...jest.requireActual('./engines/model-folder-memory.js'),
    recallFolder: jest.fn(),
}));

const update = require('./engines/model-update.js');
const memory = require('./engines/model-folder-memory.js');
const { initAi } = require('./ai-panel');
const { saveSettings, loadSettings } = require('../core/settings');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'data.json'), 'utf8'));

const small = LOCAL_TIERS.small;
const flush = () => new Promise(r => setTimeout(r, 0));
const buttons = () => [...document.querySelectorAll('#ai-messages button.ai-retry')];
const press = async label => { buttons().find(b => b.textContent === label).click(); await flush(); };
const messages = () => document.getElementById('ai-messages').textContent;
async function startAsk() {
    document.getElementById('ai-input').value = 'shasana devata';
    document.getElementById('ai-send').click();
    await flush(); await flush();
}
async function finish() { for (let i = 0; i < 40 && document.getElementById('ai-send').disabled; i++) await flush(); }

let savedPrevious;
beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    savedPrevious = small.previous;
    small.previous = [OLD];
    saveSettings({ aiEngine: 'local' });
    document.body.innerHTML = '<button id="ai-btn"></button><select id="ai-engine-select"><option value="local"></option></select><span id="ai-engine-note"></span>';
    mockEngine.generate.mockReset().mockResolvedValue('Ok [A-1.1].');
    mockEngine.prepare.mockReset().mockResolvedValue();
    mockEngine.setModels.mockReset();
    update.tierUpdateStatus.mockReset().mockResolvedValue({ state: 'none', old: null });
    update.removeSuperseded.mockReset().mockResolvedValue([]);
    memory.recallFolder.mockReset().mockResolvedValue(null);
    window.caches = {};
    initAi({ data, onCite: jest.fn() });
});
afterEach(() => { small.previous = savedPrevious; delete window.caches; });

describe('asking a question with Local', () => {
    test('nothing older in the browser: no question, and the engine is pointed at the current model', async () => {
        await startAsk(); await finish();
        expect(buttons()).toHaveLength(0);
        expect(mockEngine.setModels).toHaveBeenCalledWith(small.model, small.compat);
        expect(mockEngine.prepare).toHaveBeenCalled();
    });

    test('an older build in the browser: asks first, and nothing loads until the reader answers', async () => {
        update.tierUpdateStatus.mockResolvedValue({ state: 'update', old: OLD });
        await startAsk();
        expect(messages()).toMatch(/A newer small model is available \(about 1 GB\)/);
        expect(buttons().map(b => b.textContent)).toEqual(['Update model', 'Skip this version']);
        expect(mockEngine.prepare).not.toHaveBeenCalled();
        await press('Update model'); await finish();     // leave the panel idle for the next test
    });

    test('"Update model" loads the current model, then clears the older build', async () => {
        update.tierUpdateStatus.mockResolvedValue({ state: 'update', old: OLD });
        await startAsk();
        await press('Update model'); await finish();
        expect(mockEngine.setModels).toHaveBeenCalledWith(small.model, small.compat);
        expect(mockEngine.prepare).toHaveBeenCalledTimes(1);
        expect(update.removeSuperseded).toHaveBeenCalledWith(small, window.caches);
        expect(localStorage.getItem('aiLocalSkip')).toBeNull();
        expect(mockEngine.generate).toHaveBeenCalled();
    });

    test('"Skip this version" keeps the older build running and remembers the choice for this model', async () => {
        update.tierUpdateStatus.mockResolvedValue({ state: 'update', old: OLD });
        await startAsk();
        await press('Skip this version'); await finish();
        expect(mockEngine.setModels).toHaveBeenCalledWith(OLD.model, OLD.compat);
        expect(JSON.parse(localStorage.getItem('aiLocalSkip'))).toEqual({ small: small.model });
        expect(mockEngine.prepare).toHaveBeenCalledTimes(1);
        expect(mockEngine.generate).toHaveBeenCalled();
    });

    test('after a skip it does not ask again, and keeps using the older build', async () => {
        update.tierUpdateStatus.mockResolvedValue({ state: 'skipped', old: OLD });
        await startAsk(); await finish();
        expect(buttons()).toHaveLength(0);
        expect(mockEngine.setModels).toHaveBeenCalledWith(OLD.model, OLD.compat);
        expect(mockEngine.generate).toHaveBeenCalled();
    });

    test('the model-server source is never asked about updates', async () => {
        saveSettings({ aiLocalSource: 'server' });
        update.tierUpdateStatus.mockResolvedValue({ state: 'update', old: OLD });
        await startAsk(); await finish();
        expect(update.tierUpdateStatus).not.toHaveBeenCalled();
        expect(mockEngine.setModels).not.toHaveBeenCalled();
    });

    test('a browser without cache storage goes straight to the normal flow', async () => {
        delete window.caches;
        await startAsk(); await finish();
        expect(update.tierUpdateStatus).not.toHaveBeenCalled();
        expect(mockEngine.prepare).toHaveBeenCalled();
    });
});

// The model dialog when a size has a newer model: the tag, the note with its two buttons, and what each does.

const { initAi } = require('./ai-panel');
const { openAiConfig, isAiConfigOpen } = require('./ai-config');
const { saveSettings } = require('../core/settings');
const modelFiles = require('./engines/model-files');
const folderMemory = require('./engines/model-folder-memory');
const { LOCAL_TIERS } = require('./config');

const OLD = { model: 'Old-1B-q4f16_1-MLC', compat: 'Old-1B-q4f32_1-MLC' };
const $ = id => document.getElementById(id);
const flushAll = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const tags = id => [...$(`ai-tier-status-${id}`).querySelectorAll('span')].map(x => x.textContent);

let inBrowser, savedPrevious;
beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    document.body.innerHTML = '<button id="ai-btn" hidden></button><select id="ai-engine-select"><option value="local"></option></select><button id="ai-config-btn"></button><span id="ai-engine-note"></span>';
    saveSettings({ aiEngine: 'local' });
    initAi({ data: [], onCite: jest.fn() });
    savedPrevious = LOCAL_TIERS.small.previous;
    LOCAL_TIERS.small.previous = [OLD];
    inBrowser = [OLD.model];
    window.caches = {};
    jest.spyOn(folderMemory, 'recallFolder').mockResolvedValue(null);
    jest.spyOn(modelFiles, 'isModelCached').mockImplementation(async id => inBrowser.includes(id));
});
afterEach(() => { LOCAL_TIERS.small.previous = savedPrevious; delete window.caches; jest.restoreAllMocks(); });

const open = async onUpdate => { openAiConfig({ section: 'local', onUpdate }); await flushAll(); };

test('a size whose model has been replaced shows "Update available" and the note with both buttons', async () => {
    await open();
    expect(tags('small')).toEqual(['Update available']);
    expect($('ai-config-update').hidden).toBe(false);
    expect($('ai-config-update-note').textContent).toMatch(/newer Small model is available \(about 1 GB\).*keeps working until you update/);
    expect($('ai-config-skip-update').hidden).toBe(false);
    expect(tags('medium')).toEqual(['Not downloaded']);
});

test('the note follows the size that is selected, and is gone for a size with nothing to update', async () => {
    await open();
    $('ai-tier-medium').checked = true;
    $('ai-tier-medium').dispatchEvent(new Event('change', { bubbles: true }));
    expect($('ai-config-update').hidden).toBe(true);
});

test('"Skip this version" is remembered; the size then reads as the reader\u2019s own older model', async () => {
    await open();
    $('ai-config-skip-update').click();
    await flushAll();
    expect(JSON.parse(localStorage.getItem('aiLocalSkip'))).toEqual({ small: LOCAL_TIERS.small.model });
    expect(tags('small')).toEqual(['Older version in use']);
    expect($('ai-config-update').hidden).toBe(false);                 // still there, so the reader can change their mind
    expect($('ai-config-update-note').textContent).toMatch(/You chose to skip it/);
    expect($('ai-config-skip-update').hidden).toBe(true);
});

test('"Update now" closes the dialog and hands that size to the assistant', async () => {
    const onUpdate = jest.fn();
    await open(onUpdate);
    $('ai-config-update-now').click();
    expect(isAiConfigOpen()).toBe(false);
    expect(onUpdate).toHaveBeenCalledWith('small');
});

test('with the current model in the browser there is nothing to update', async () => {
    inBrowser = [LOCAL_TIERS.small.model];
    await open();
    expect(tags('small')).toEqual(['In browser']);
    expect($('ai-config-update').hidden).toBe(true);
});

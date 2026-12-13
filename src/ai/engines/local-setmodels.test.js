// setModels: the page points the Local engine at the older build while an update is skipped, and back at the current one.

const { createLocalEngine, COMPAT_STORAGE_KEY } = require('./local');

function fakeLib() {
    const unload = jest.fn();
    const create = jest.fn(async () => ({ unload, chat: { completions: { create: async () => (async function* () { yield { choices: [{ delta: { content: 'ok' } }] }; })() } } }));
    return { lib: { CreateMLCEngine: create }, create, unload };
}
const noPersist = () => Promise.resolve(false);

test('the next load uses the new ids, and the model that was loaded is freed', async () => {
    const { lib, create, unload } = fakeLib();
    const engine = createLocalEngine({ loadLibrary: async () => lib, modelId: 'new', compatModelId: 'new-f32', persist: noPersist });
    await engine.prepare();
    expect(create.mock.calls[0][0]).toBe('new');
    engine.setModels('old', 'old-f32');
    expect(unload).toHaveBeenCalledTimes(1);
    await engine.prepare();
    expect(create.mock.calls[1][0]).toBe('old');
});

test('the same ids change nothing: the loaded model stays loaded', async () => {
    const { lib, create, unload } = fakeLib();
    const engine = createLocalEngine({ loadLibrary: async () => lib, modelId: 'new', compatModelId: 'new-f32', persist: noPersist });
    await engine.prepare();
    engine.setModels('new', 'new-f32');
    await engine.prepare();
    expect(unload).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
});

test('a remembered compatibility mode only counts for the ids it worked with', async () => {
    const { lib, create } = fakeLib();
    const now = Date.now();
    localStorage.setItem(COMPAT_STORAGE_KEY, JSON.stringify({ model: 'old-f32', at: now }));
    const engine = createLocalEngine({ loadLibrary: async () => lib, modelId: 'new', compatModelId: 'new-f32', storage: localStorage, now: () => now, persist: noPersist });
    expect(engine.compatMode).toBe(false);
    engine.setModels('old', 'old-f32');
    expect(engine.compatMode).toBe(true);
    await engine.prepare();
    expect(create.mock.calls[0][0]).toBe('old-f32');
    engine.setModels('new', 'new-f32');
    expect(engine.compatMode).toBe(false);
    localStorage.clear();
});

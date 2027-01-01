// A newer model for a size the reader already holds: which situation a size is in, what "Skip this version"
// remembers, and the clean-up of the older build once the new one is in.

const modelFiles = require('./model-files');
const { SKIP_KEY, tierUpdateStatus, buildToUse, skipVersion, clearSkip, isSkipped, removeCachedModel, removeSuperseded } = require('./model-update');

const OLD = { model: 'Old-1B-q4f16_1-MLC', compat: 'Old-1B-q4f32_1-MLC' };
const OLDER = { model: 'Older-1B-q4f16_1-MLC', compat: 'Older-1B-q4f32_1-MLC' };
const TIER = { label: 'Small', model: 'New-1B-q4f16_1-MLC', compat: 'New-1B-q4f32_1-MLC', previous: [OLD, OLDER] };

let inBrowser;
beforeEach(() => {
    localStorage.clear();
    inBrowser = [];
    jest.spyOn(modelFiles, 'isModelCached').mockImplementation(async id => inBrowser.includes(id));
});
afterEach(() => jest.restoreAllMocks());

describe('tierUpdateStatus', () => {
    const status = () => tierUpdateStatus('small', TIER, {}, localStorage);

    test('nothing downloaded: first use just downloads the current model', async () => {
        expect(await status()).toEqual({ state: 'none', old: null });
    });

    test('the current model (either build) in the browser: nothing to offer', async () => {
        inBrowser = [TIER.model];
        expect((await status()).state).toBe('current');
        inBrowser = [TIER.compat];
        expect((await status()).state).toBe('current');
    });

    test('only an older build in the browser: an update is offered', async () => {
        inBrowser = [OLD.compat];
        expect(await status()).toEqual({ state: 'update', old: OLD });
    });

    test('with several older builds, the newest one the reader holds is the one that counts', async () => {
        inBrowser = [OLDER.model, OLD.model];
        expect((await status()).old).toBe(OLD);
        inBrowser = [OLDER.model];
        expect((await status()).old).toBe(OLDER);
    });

    test('an older build that is not listed in `previous` is ignored (nothing is offered, nothing is kept)', async () => {
        inBrowser = ['Stranger-1B-q4f16_1-MLC'];
        expect((await status()).state).toBe('none');
    });

    test('the current model wins over a leftover older one', async () => {
        inBrowser = [OLD.model, TIER.model];
        expect((await status()).state).toBe('current');
    });

    test('no cache storage in this browser: behaves as nothing downloaded', async () => {
        expect(await tierUpdateStatus('small', TIER, undefined, localStorage)).toEqual({ state: 'none', old: null });
    });
});

describe('Skip this version', () => {
    test('is remembered for the current model of that size only', async () => {
        inBrowser = [OLD.model];
        skipVersion(localStorage, 'small', TIER);
        expect(isSkipped(localStorage, 'small', TIER)).toBe(true);
        expect(isSkipped(localStorage, 'medium', TIER)).toBe(false);
        expect((await tierUpdateStatus('small', TIER, {}, localStorage)).state).toBe('skipped');
    });

    test('a newer model than the skipped one is offered again', async () => {
        inBrowser = [TIER.model];
        skipVersion(localStorage, 'small', TIER);
        const newer = { ...TIER, model: 'Newer-1B-q4f16_1-MLC', compat: 'Newer-1B-q4f32_1-MLC', previous: [{ model: TIER.model, compat: TIER.compat }, OLD] };
        expect((await tierUpdateStatus('small', newer, {}, localStorage)).state).toBe('update');
    });

    test('skipping one size leaves the others alone, and clearing removes only that size', () => {
        skipVersion(localStorage, 'small', TIER);
        skipVersion(localStorage, 'medium', { ...TIER, model: 'M-q4f16_1-MLC' });
        clearSkip(localStorage, 'small');
        expect(JSON.parse(localStorage.getItem(SKIP_KEY))).toEqual({ medium: 'M-q4f16_1-MLC' });
    });

    test('a damaged note is ignored, not an error', () => {
        localStorage.setItem(SKIP_KEY, '{nope');
        expect(isSkipped(localStorage, 'small', TIER)).toBe(false);
        localStorage.setItem(SKIP_KEY, '[1,2]');
        expect(isSkipped(localStorage, 'small', TIER)).toBe(false);
        skipVersion(localStorage, 'small', TIER);
        expect(isSkipped(localStorage, 'small', TIER)).toBe(true);
    });

    test('storage that refuses writes does not break anything', () => {
        const refusing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
        expect(() => skipVersion(refusing, 'small', TIER)).not.toThrow();
        expect(() => clearSkip(refusing, 'small')).not.toThrow();
    });
});

describe('buildToUse', () => {
    test('the older build only while the update is skipped; the current model in every other case', () => {
        expect(buildToUse(TIER, { state: 'skipped', old: OLD })).toBe(OLD);
        for (const state of ['none', 'current', 'update']) {
            expect(buildToUse(TIER, { state, old: state === 'update' ? OLD : null })).toEqual({ model: TIER.model, compat: TIER.compat });
        }
    });
});

function fakeCaches(initial) {
    const stores = {};
    for (const [scope, urls] of Object.entries(initial)) stores[scope] = new Set(urls);
    return {
        stores,
        open: async scope => {
            const set = (stores[scope] ||= new Set());
            return { keys: async () => [...set].map(url => ({ url })), delete: async req => set.delete(req.url) };
        },
    };
}
const files = id => ['mlc-chat-config.json', 'ndarray-cache.json', 'params_shard_0.bin'].map(f => `${modelFiles.MODEL_HOST}${id}/resolve/main/${f}`);

describe('removing an older build', () => {
    test('removeCachedModel deletes that model\'s files from the config and weights caches, and nothing else', async () => {
        const wasm = 'https://example.test/lib.wasm';
        const caches = fakeCaches({
            'webllm/config': [files(OLD.model)[0], files(TIER.model)[0]],
            'webllm/model': [...files(OLD.model).slice(1), ...files(TIER.model).slice(1)],
            'webllm/wasm': [wasm],
        });
        expect(await removeCachedModel(OLD.model, caches)).toBe(3);
        expect([...caches.stores['webllm/config']]).toEqual([files(TIER.model)[0]]);
        expect([...caches.stores['webllm/model']]).toEqual(files(TIER.model).slice(1));
        expect([...caches.stores['webllm/wasm']]).toEqual([wasm]);
    });

    test('a model whose id merely starts the same is not touched', async () => {
        const similar = 'Old-1B-q4f16_1-MLC-1k';
        const caches = fakeCaches({ 'webllm/config': [files(similar)[0]] });
        expect(await removeCachedModel(OLD.model, caches)).toBe(0);
        expect(caches.stores['webllm/config'].size).toBe(1);
    });

    test('removeSuperseded clears older builds only once the current model is completely in the browser', async () => {
        const caches = fakeCaches({ 'webllm/config': [files(OLD.model)[0], files(OLD.compat)[0]], 'webllm/model': [] });
        inBrowser = [OLD.model];                                     // the update has not happened (or failed)
        expect(await removeSuperseded(TIER, caches)).toEqual([]);
        expect(caches.stores['webllm/config'].size).toBe(2);         // the reader keeps the model they had

        inBrowser = [OLD.model, TIER.model];                         // the new one is in
        expect(await removeSuperseded(TIER, caches)).toEqual([OLD.model, OLD.compat]);
        expect(caches.stores['webllm/config'].size).toBe(0);
    });

    test('without cache storage there is nothing to do', async () => {
        expect(await removeSuperseded(TIER, undefined)).toEqual([]);
    });
});

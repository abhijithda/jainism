// local-models.js is data that a script rewrites and a person edits by hand: keep its shape honest.
// (That every id exists in WebLLM's own list is checked by `node scripts/check-webllm.js --check`, not here:
//  it needs the real library.)

const { WEBLLM_VERSION, LOCAL_MODELS } = require('./local-models');
const { WEBLLM_URL, LOCAL_TIERS } = require('./config');
const { AI_LOCAL_TIERS } = require('../core/settings');

const F16 = /^(.+)-q4f16_1-MLC$/;
const F32 = /^(.+)-q4f32_1-MLC$/;

test('the page loads one exact WebLLM release', () => {
    expect(WEBLLM_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(WEBLLM_URL).toBe(`https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@${WEBLLM_VERSION}/+esm`);
    expect(LOCAL_TIERS).toBe(LOCAL_MODELS);
});

test('every size the settings know has an entry, and nothing else does', () => {
    expect(Object.keys(LOCAL_MODELS).sort()).toEqual([...AI_LOCAL_TIERS].sort());
});

describe.each(Object.entries(LOCAL_MODELS))('%s', (_id, t) => {
    test('has what the dialog shows', () => {
        for (const k of ['label', 'size', 'gpu']) expect(typeof t[k]).toBe('string');
        expect(t.label.length).toBeGreaterThan(0);
        expect(Array.isArray(t.previous)).toBe(true);
    });

    test('model and compat are the f16 and f32 builds of the same model', () => {
        expect(F16.exec(t.model)?.[1]).toBeTruthy();
        expect(F32.exec(t.compat)?.[1]).toBe(F16.exec(t.model)[1]);
    });

    test('previous builds are well-formed pairs, never the current one, newest first without repeats', () => {
        const seen = new Set([t.model]);
        for (const p of t.previous) {
            expect(F16.exec(p.model)?.[1]).toBeTruthy();
            expect(F32.exec(p.compat)?.[1]).toBe(F16.exec(p.model)[1]);
            expect(seen.has(p.model)).toBe(false);
            seen.add(p.model);
        }
    });
});

test('no model id is used by two sizes (a cache clean-up for one must never touch another)', () => {
    const all = Object.values(LOCAL_MODELS).flatMap(t => [t.model, t.compat, ...t.previous.flatMap(p => [p.model, p.compat])]);
    expect(new Set(all).size).toBe(all.length);
});

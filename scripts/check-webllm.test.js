const { parseVersion, compareVersions, pickVersion, idsInUse, missingIds, rewriteVersion, newModelIds, report } = require('./check-webllm');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-12T00:00:00Z');
const ago = d => new Date(NOW - d * DAY).toISOString();

describe('versions', () => {
    test('plain releases parse, anything else does not', () => {
        expect(parseVersion('0.2.79')).toEqual([0, 2, 79]);
        for (const v of ['0.2.80-rc.1', 'latest', '1.2', '']) expect(parseVersion(v)).toBeNull();
    });

    test('compares numerically, not as text', () => {
        expect(compareVersions('0.2.9', '0.2.10')).toBe(-1);
        expect(compareVersions('0.3.0', '0.2.99')).toBe(1);
        expect(compareVersions('0.2.79', '0.2.79')).toBe(0);
    });
});

describe('pickVersion', () => {
    const times = { created: ago(900), modified: ago(1), '0.2.79': ago(200), '0.2.88': ago(30), '0.2.89': ago(25), '0.2.90': ago(3), '0.2.91-rc.1': ago(40), '0.2.70': ago(400) };

    test('the newest release that is old enough, never a brand-new one, a pre-release or an older one', () => {
        expect(pickVersion(times, '0.2.79', NOW)).toBe('0.2.89');
    });

    test('nothing when the pinned version is already the newest eligible', () => {
        expect(pickVersion(times, '0.2.89', NOW)).toBeNull();
        expect(pickVersion(times, '0.2.90', NOW)).toBeNull();
    });

    test('a release becomes eligible once it is 14 days old', () => {
        expect(pickVersion({ '0.2.90': ago(13.9) }, '0.2.89', NOW)).toBeNull();
        expect(pickVersion({ '0.2.90': ago(14) }, '0.2.89', NOW)).toBe('0.2.90');
    });
});

const MODELS = {
    small: { model: 'A-q4f16_1-MLC', compat: 'A-q4f32_1-MLC', previous: [{ model: 'O-q4f16_1-MLC', compat: 'O-q4f32_1-MLC' }] },
    large: { model: 'B-q4f16_1-MLC', compat: 'B-q4f32_1-MLC', previous: [] },
};

test('every id in use is listed with where it is used', () => {
    expect(idsInUse(MODELS).map(x => x.id)).toEqual(['A-q4f16_1-MLC', 'A-q4f32_1-MLC', 'O-q4f16_1-MLC', 'O-q4f32_1-MLC', 'B-q4f16_1-MLC', 'B-q4f32_1-MLC']);
    expect(idsInUse(MODELS)[2].where).toBe('small previous[0] (model)');
});

test('missingIds finds the ids a list lacks, previous builds included', () => {
    const all = idsInUse(MODELS).map(x => x.id);
    expect(missingIds(MODELS, all)).toEqual([]);
    expect(missingIds(MODELS, all.filter(id => id !== 'O-q4f32_1-MLC')).map(x => x.id)).toEqual(['O-q4f32_1-MLC']);
});

describe('rewriteVersion', () => {
    const src = "// comment mentioning WEBLLM_VERSION\nexport const WEBLLM_VERSION = '0.2.79';\n\nexport const LOCAL_MODELS = {};\n";

    test('changes the version line and nothing else', () => {
        expect(rewriteVersion(src, '0.2.89')).toBe(src.replace('0.2.79', '0.2.89'));
    });

    test('refuses a file where the line is missing or doubled', () => {
        expect(() => rewriteVersion('export const X = 1;', '0.2.89')).toThrow(/not found/);
        expect(() => rewriteVersion(src + src, '0.2.89')).toThrow(/not found/);
    });

    test('the real file is accepted', () => {
        const real = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'ai', 'local-models.js'), 'utf8');
        expect(rewriteVersion(real, '9.9.9')).toMatch(/WEBLLM_VERSION = '9\.9\.9';/);
    });
});

test('newModelIds lists new chat models only (f16 builds; no embeddings, vision, coder, math)', () => {
    const old = ['Qwen2.5-1.5B-Instruct-q4f16_1-MLC'];
    const next = [...old, 'Qwen3-4B-q4f16_1-MLC', 'Qwen3-4B-q4f32_1-MLC', 'snowflake-arctic-embed-m-q0f32-MLC-b32', 'Phi-3.5-vision-instruct-q4f16_1-MLC', 'Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC', 'gemma-4-E2B-it-q4f16_1-MLC'];
    expect(newModelIds(old, next)).toEqual(['Qwen3-4B-q4f16_1-MLC', 'gemma-4-E2B-it-q4f16_1-MLC']);
});

describe('report', () => {
    const base = { pinned: '0.2.79', version: '0.2.89', models: MODELS, available: ['Z-q4f16_1-MLC'], previousList: [] };

    test('a clean bump says only the version line changes and what to try before merging', () => {
        const text = report({ ...base, missing: [] });
        expect(text).toMatch(/Only the `WEBLLM_VERSION` line changes/);
        expect(text).toMatch(/Before merging/);
        expect(text).toMatch(/`Z-q4f16_1-MLC`/);
    });

    test('a blocked bump names every missing id', () => {
        const text = report({ ...base, missing: [{ id: 'A-q4f16_1-MLC', where: 'small (model)' }] });
        expect(text).toMatch(/Not bumped/);
        expect(text).toMatch(/`A-q4f16_1-MLC` — small \(model\)/);
    });
});

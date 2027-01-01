import { isPlainObject, lowerTrim } from './util.js';

test('isPlainObject accepts {…} only', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject({ a: 1 })).toBe(true);
    [null, undefined, [], 'x', 0, 5, true, () => {}].forEach(v => expect(isPlainObject(v)).toBe(false));
});

test('lowerTrim trims and lower-cases, and accepts non-strings', () => {
    expect(lowerTrim('  Jīva ')).toBe('jīva');
    expect(lowerTrim(42)).toBe('42');
    expect(lowerTrim(null)).toBe('null');
});

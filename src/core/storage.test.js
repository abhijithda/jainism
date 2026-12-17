import {
    safeStore, localStore, sessionStore,
    readText, writeText, removeKey, readJson, writeJson,
} from './storage.js';

const memory = (seed = {}) => {
    const data = { ...seed };
    return {
        getItem: k => (k in data ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: k => { delete data[k]; },
        data,
    };
};
const broken = () => {
    const boom = () => { throw new Error('denied'); };
    return { getItem: boom, setItem: boom, removeItem: boom };
};

describe('safeStore', () => {
    test('returns the named browser storage', () => {
        expect(safeStore('localStorage')).toBe(window.localStorage);
        expect(localStore()).toBe(window.localStorage);
        expect(sessionStore()).toBe(window.sessionStorage);
    });
    test('returns null for a name that does not exist', () => {
        expect(safeStore('nope')).toBeNull();
    });
    test('returns null when merely touching the storage throws', () => {
        const spy = jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
        expect(safeStore('localStorage')).toBeNull();
        spy.mockRestore();
    });
});

describe('text', () => {
    test('round-trips and removes', () => {
        const s = memory();
        expect(writeText('a', 5, s)).toBe(true);
        expect(readText('a', 'x', s)).toBe('5');
        expect(removeKey('a', s)).toBe(true);
        expect(readText('a', 'x', s)).toBe('x');
    });
    test('missing key gives the fallback (null by default)', () => {
        expect(readText('nope', undefined, memory())).toBeNull();
    });
    test('an empty stored string is a value, not a miss', () => {
        expect(readText('e', 'x', memory({ e: '' }))).toBe('');
    });
    test('a throwing store never throws out of the helpers', () => {
        const s = broken();
        expect(readText('a', 'fb', s)).toBe('fb');
        expect(writeText('a', 1, s)).toBe(false);
        expect(removeKey('a', s)).toBe(false);
    });
    test('no storage at all is handled', () => {
        expect(readText('a', 'fb', null)).toBe('fb');
        expect(writeText('a', 1, null)).toBe(false);
        expect(removeKey('a', null)).toBe(false);
    });
    test('defaults to localStorage', () => {
        window.localStorage.clear();
        expect(writeText('k', 'v')).toBe(true);
        expect(window.localStorage.getItem('k')).toBe('v');
        expect(readText('k')).toBe('v');
        expect(removeKey('k')).toBe(true);
        expect(readText('k', 'gone')).toBe('gone');
    });
});

describe('json', () => {
    test('round-trips objects', () => {
        const s = memory();
        expect(writeJson('o', { a: [1, 2] }, s)).toBe(true);
        expect(readJson('o', null, s)).toEqual({ a: [1, 2] });
    });
    test('corrupt JSON, a stored null and a missing key all give the fallback', () => {
        const s = memory({ bad: '{oops', nul: 'null' });
        expect(readJson('bad', 'fb', s)).toBe('fb');
        expect(readJson('nul', 'fb', s)).toBe('fb');
        expect(readJson('none', 'fb', s)).toBe('fb');
    });
    test('unserialisable values and throwing stores return false / the fallback', () => {
        const cyc = {}; cyc.self = cyc;
        expect(writeJson('c', cyc, memory())).toBe(false);
        expect(writeJson('o', {}, broken())).toBe(false);
        expect(readJson('o', 'fb', broken())).toBe('fb');
    });
});

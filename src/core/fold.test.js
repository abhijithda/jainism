const { foldForSearch, findFolded } = require('./fold');

describe('foldForSearch', () => {
    test('lower-cases', () => {
        expect(foldForSearch('Namo ARIHANTA')).toBe('namo arihanta');
    });

    test('drops the dot under a retroflex letter, so "namo" finds "Ṇamo" and "loe" finds "Ḷoe"', () => {
        expect(foldForSearch('Ṇamo Arihantaaṇam')).toBe('namo arihantanam');
        expect(foldForSearch('Namo Ḷoe')).toBe('namo loe');
        // The same letters typed as a base letter plus a combining dot behave the same.
        expect(foldForSearch('N\u0323amo')).toBe('namo');
        expect(foldForSearch('Ārya')).toBe('arya');
    });

    test('writes a doubled vowel as the single letter it stands for, so nobody has to type aa', () => {
        expect(foldForSearch('Jina Aagama')).toBe('jina agama');
        expect(foldForSearch('Namah Shree Vardhamaanaaya')).toBe('namah shri vardhamanaya');
        expect(foldForSearch('Saahooṇam')).toBe('sahunam');
        expect(foldForSearch('Pooja')).toBe('puja');
        expect(foldForSearch('Nirdhoota')).toBe('nirdhuta');
        // What a reader types folds to the same thing.
        for (const typed of ['jina agama', 'shri', 'sahunam', 'puja']) expect(foldForSearch(typed)).toBe(typed);
    });

    test('folds both sides alike, so an ordinary English word still finds itself', () => {
        expect(foldForSearch('good')).toBe(foldForSearch('GOOD'));
        expect(foldForSearch('meet')).toBe('mit');
    });

    test('a run of three is one long vowel and one short', () => {
        expect(foldForSearch('aaa')).toBe('aa');
    });

    test('leaves Kannada exactly as it is (its vowel signs must survive)', () => {
        const kn = 'ಣಮೋ ಳೋಏ ಸವ್ವ ಸಾಹೂಣಂ';
        expect(foldForSearch(kn)).toBe(kn);
    });

    test('copes with nothing', () => {
        expect(foldForSearch(undefined)).toBe('');
        expect(foldForSearch(null)).toBe('');
        expect(foldForSearch('')).toBe('');
    });
});

describe('findFolded', () => {
    test('gives the place of the hit in the ORIGINAL text, whole characters', () => {
        const line = 'Ṇamo Ḷoe Savva Saahooṇam';
        const hit = (q) => { const f = findFolded(line, foldForSearch(q)); return f && line.slice(f.index, f.index + f.length); };
        expect(hit('namo')).toBe('Ṇamo');
        expect(hit('loe')).toBe('Ḷoe');
        expect(hit('sahunam')).toBe('Saahooṇam');
        expect(hit('hunam')).toBe('hooṇam');
        expect(hit('savva sah')).toBe('Savva Saah');
    });

    test('null when it is not there, or the query is empty', () => {
        expect(findFolded('Namo Arihanta', 'xyz')).toBeNull();
        expect(findFolded('Namo', '')).toBeNull();
    });

    test('works in Kannada, where nothing is folded', () => {
        const line = 'ಜಿನ ಧರ್ಮ ಜಿನಾಗಮ';
        const f = findFolded(line, 'ಧರ್ಮ');
        expect(line.slice(f.index, f.index + f.length)).toBe('ಧರ್ಮ');
    });
});

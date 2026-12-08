const { titleTextGroups, buildTitleTextWrap } = require('./title-text');

const block = { content: { kn: ['ಒಂದು', ' ', 'ಎರಡು'], en: ['One', 'Two', 'Three'], hi: [] } };

describe('titleTextGroups', () => {
    test('one group per language that has text, in the order asked, without blank lines', () => {
        expect(titleTextGroups(block, ['en', 'kn'])).toEqual([
            { lang: 'en', lines: ['One', 'Two', 'Three'] },
            { lang: 'kn', lines: ['ಒಂದು', 'ಎರಡು'] },
        ]);
    });

    test('skips a language with no text and tolerates a missing block', () => {
        expect(titleTextGroups(block, ['hi', 'kn']).map(g => g.lang)).toEqual(['kn']);
        expect(titleTextGroups(null, ['kn'])).toEqual([]);
        expect(titleTextGroups(block, undefined)).toEqual([]);
    });
});

describe('buildTitleTextWrap', () => {
    const rules = w => w.querySelectorAll('.title-style-text-rule').length;

    test('frames the lines with a dash above and below, always', () => {
        const one = buildTitleTextWrap(block, ['kn'], { separate: true });
        expect(one.firstElementChild.classList.contains('title-style-text-rule')).toBe(true);
        expect(one.lastElementChild.classList.contains('title-style-text-rule')).toBe(true);
        expect(rules(one)).toBe(2);
    });

    test('draws a dash between languages only when asked to, and only between two', () => {
        const both = buildTitleTextWrap(block, ['kn', 'en'], { separate: true });
        expect(both.querySelectorAll('.title-style-lang-sep').length).toBe(1);
        const kids = [...both.children].map(c => c.className.split(' ')[0] + ':' + (c.classList.contains('title-style-lang-sep') ? 'sep' : c.textContent));
        expect(kids).toEqual([
            'title-style-text-rule:', 'title-style-text-line:ಒಂದು', 'title-style-text-line:ಎರಡು',
            'title-style-text-rule:sep', 'title-style-text-line:One', 'title-style-text-line:Two', 'title-style-text-line:Three',
            'title-style-text-rule:',
        ]);

        expect(buildTitleTextWrap(block, ['kn', 'en']).querySelector('.title-style-lang-sep')).toBeNull();   // a cover keeps its look
        expect(buildTitleTextWrap(block, ['kn'], { separate: true }).querySelector('.title-style-lang-sep')).toBeNull();
    });

    test('a language with no text brings no dash', () => {
        const w = buildTitleTextWrap(block, ['hi', 'kn'], { separate: true });
        expect(w.querySelector('.title-style-lang-sep')).toBeNull();
    });

    test('marks three or more lines as many-lines, counting lines only (the dashes do not count)', () => {
        expect(buildTitleTextWrap(block, ['kn']).classList.contains('many-lines')).toBe(false);          // 2 lines
        expect(buildTitleTextWrap(block, ['en']).classList.contains('many-lines')).toBe(true);           // 3 lines
        const two = { content: { kn: ['a'], en: ['b'] } };
        expect(buildTitleTextWrap(two, ['kn', 'en'], { separate: true }).classList.contains('many-lines')).toBe(false);
    });
});

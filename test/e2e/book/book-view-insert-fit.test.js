const { test, expect } = require('@playwright/test');
const { VIEWS } = require('../media-states');

// A text-only insert page (front matter such as the Namokara list, a section divider) must never be cut off by
// the page: when its two languages don't fit together each gets its own page, and when one language alone is
// still too tall it is shrunk a little. These are real-layout checks (jsdom has no layout); the unit tests in
// book-view.test.js cover the logic.

const lines = (n, w) => Array.from({ length: n }, (_, i) => `${w} line ${i + 1}`);
const textPage = (id, kn, en) => ({ id, type: 'insert', hideId: true, blocks: [{ id: `${id}_b_1`, type: 'mantra', content: { kn, en }, tags: [], videos: [], images: [] }] });
const cover = { id: 'ins_cover', type: 'insert', hideId: true, blocks: [{ id: 'ins_cover_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }] };
const qa = { id: 'a_1', type: 'answer', references: null, blocks: [{ id: 'a_1_b_1', type: 'paragraph', content: { kn: ['ಉತ್ತರ'], en: ['Answer'] }, tags: [], videos: [], images: [] }] };

async function open(page, data, { langs, size } = {}) {
    if (size) await page.setViewportSize(size);
    if (langs) await page.addInitScript(l => localStorage.setItem('settings', JSON.stringify({ langs: l })), langs);
    await page.route('**/data.json', route => route.fulfill({ json: data }));
    await page.goto('/');
    await VIEWS.book.open(page);
    await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
}

// Every text-only title page of the book: how many pages it is made of, the languages on each, and whether its
// text sits inside the page.
const measure = (page, idPrefix) => page.evaluate(prefix => {
    const cards = [...document.querySelectorAll(`#book-columns [id^="book-${prefix}"]`)];
    return cards.map(c => {
        const wrap = c.querySelector('.title-style-text-wrap');
        const cs = getComputedStyle(c);
        const room = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
        return {
            langs: [...new Set([...c.querySelectorAll('.title-style-text-line')].map(l => l.className.match(/lang-(\w+)/)[1]))],
            lines: c.querySelectorAll('.title-style-text-line').length,
            seps: c.querySelectorAll('.title-style-lang-sep').length,
            fits: wrap.offsetHeight <= room + 1,
        };
    });
}, idPrefix);

// The fit runs when the book first lays out (a moment after it opens), so wait for the pages to settle into the
// expected shape instead of reading them at once.
const settled = (page, prefix, expectedLangs) =>
    expect.poll(async () => (await measure(page, prefix)).map(p => p.langs.join('+')), { timeout: 5000 })
        .toEqual(expectedLangs.map(l => l.join('+')));

test.describe('Book View — text-only insert pages fit their page', () => {
    test('short text: both languages stay on one page, with a dash between them', async ({ page }) => {
        await open(page, [cover, textPage('ins_short', lines(4, 'ಕ'), lines(4, 'e')), qa]);
        expect(await measure(page, 'ins_short')).toEqual([{ langs: ['kn', 'en'], lines: 8, seps: 1, fits: true }]);
    });

    test('a long list in two languages is split into one page per language, each fully inside its page', async ({ page }) => {
        await open(page, [cover, textPage('ins_long', lines(17, 'ಕ'), lines(17, 'e')), qa], { size: { width: 1280, height: 800 } });
        await settled(page, 'ins_long', [['kn'], ['en']]);
        const pages = await measure(page, 'ins_long');
        expect(pages.every(p => p.lines === 17 && p.seps === 0 && p.fits)).toBe(true);
    });

    test('one language: a list that is a little too tall for a short window is shrunk, never cut off', async ({ page }) => {
        await open(page, [cover, textPage('ins_long', lines(17, 'ಕ'), lines(17, 'e')), qa], { langs: ['kn'], size: { width: 1280, height: 720 } });
        await settled(page, 'ins_long', [['kn']]);
        await expect.poll(async () => (await measure(page, 'ins_long'))[0].fits, { timeout: 5000 }).toBe(true);
    });

    test('on a phone the pages split and fit too', async ({ page }) => {
        await open(page, [cover, textPage('ins_long', lines(17, 'ಕ'), lines(17, 'e')), qa], { size: { width: 390, height: 844 } });
        await settled(page, 'ins_long', [['kn'], ['en']]);
        expect((await measure(page, 'ins_long')).every(p => p.fits)).toBe(true);
    });

    test('resizing the window splits and merges again as the page gets shorter and taller', async ({ page }) => {
        const data = [cover, textPage('ins_mid', lines(9, 'ಕ'), lines(9, 'e')), qa];   // 18 lines: needs a tall page
        await open(page, data, { size: { width: 1280, height: 1100 } });
        await settled(page, 'ins_mid', [['kn', 'en']]);

        await page.setViewportSize({ width: 1280, height: 640 });
        await settled(page, 'ins_mid', [['kn'], ['en']]);
        expect((await measure(page, 'ins_mid')).every(p => p.fits)).toBe(true);

        await page.setViewportSize({ width: 1280, height: 1100 });
        await settled(page, 'ins_mid', [['kn', 'en']]);
    });

    test('the cover is left alone, and printing ignores the on-screen shrink', async ({ page }) => {
        await open(page, [cover, textPage('ins_long', lines(17, 'ಕ'), lines(17, 'e')), qa], { langs: ['kn'], size: { width: 1280, height: 720 } });
        await settled(page, 'ins_long', [['kn']]);
        expect((await measure(page, 'ins_cover')).map(p => p.seps)).toEqual([0]);
        await page.emulateMedia({ media: 'print' });
        const scale = await page.evaluate(() => getComputedStyle(document.querySelector('[id^="book-ins_long"] .title-style-text-wrap')).getPropertyValue('--ts-scale').trim());
        expect(scale).toBe('1');
    });
});

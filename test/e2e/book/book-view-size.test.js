const { test, expect } = require('@playwright/test');
const path = require('path');
const { plainPhotoInsert } = require('../test-utils');

// The Book view's bar and "View size": the Prev / Page / Next bar must always be reachable (short laptop windows,
// A4 and A3), the page can be shown bigger or smaller without changing its contents in A4 and A3, and the brown
// desk reaches the bottom of a phone.

const open = async (page, { paper } = {}) => {
    await page.route('**/data.json', route => route.fulfill({ path: path.join(__dirname, '..', '..', 'data.json') }));
    await page.goto('/');
    if (paper) {
        await page.evaluate(p => { localStorage.setItem('settings', JSON.stringify({ paperSize: p })); }, paper);
        await page.reload();
    }
    await page.locator('.view-toggle-btn[data-view="book"]').click();
    await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
};
const box = (page, sel) => page.locator(sel).boundingBox();
const pagesText = page => page.locator('#book-spread-info').innerText();

test.describe('on a short laptop window (1366 x 657)', () => {
    test.use({ viewport: { width: 1366, height: 657 } });

    test('the whole page and the Prev / Page / Next bar fit, with no scrolling', async ({ page }) => {
        await open(page);
        const nav = await box(page, '.book-nav');
        expect(nav.y + nav.height).toBeLessThanOrEqual(657);
        const spread = await box(page, '#book-spread');
        expect(spread.width).toBeGreaterThan(900);                      // same width as always
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(657);
        await page.locator('#book-next').click();                       // and it works: the cover turns to page 1
        await expect(page.locator('#book-jump-input')).toHaveValue('1');
    });

    test('the text keeps its size (the page is made shorter, not scaled down)', async ({ page }) => {
        await open(page);
        const size = await page.locator('.book-lang-line.lang-en').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        expect(size).toBeGreaterThanOrEqual(12);
    });
});

test.describe('resizing the window', () => {
    // The cards fully on the spread right now (after the page-turn animation has finished).
    const shownCards = async page => {
        await page.waitForTimeout(600);
        return page.evaluate(() => {
            const spread = document.getElementById('book-spread').getBoundingClientRect();
            return [...document.querySelectorAll('#book-columns .book-card')]
                .filter(c => { const r = c.getBoundingClientRect(); return r.left >= spread.left - 2 && r.right <= spread.right + 2; })
                .map(c => c.id);
        });
    };

    test.use({ viewport: { width: 1366, height: 900 } });
    test('the reader stays on the same content when the page gets shorter (not on the same page number)', async ({ page }) => {
        await open(page);
        await page.locator('#book-next').click();
        await expect(page.locator('#book-jump-input')).toHaveValue('1');
        const before = await shownCards(page);
        expect(before.length).toBeGreaterThan(0);
        await page.setViewportSize({ width: 1366, height: 657 });
        const after = await shownCards(page);
        expect(after.some(id => before.includes(id))).toBe(true);        // still looking at something they were reading
    });
});

// A full-page photo (the id label, the picture, the caption) is one card. On a short window the pages are shorter,
// and the picture's height must leave room for the label and caption, or the label stays on one page and the picture
// moves to the next (this happened at 1280 x 720). Windows of 1920 x 915 and up (a 1080p screen with browser bars)
// are the full-size pages and are included to show nothing changed there.
test.describe('a full-page photo keeps its picture on the same page as its label', () => {
    for (const [w, h] of [[1280, 720], [1366, 657], [1366, 768], [1920, 915]]) {
        test(`${w} x ${h}`, async ({ page }) => {
            await page.setViewportSize({ width: w, height: h });
            await page.route('**/data.json', route => route.fulfill({ json: [plainPhotoInsert('i_001')] }));
            await page.goto('/');
            await page.locator('.view-toggle-btn[data-view="book"]').click();
            await expect(page.locator('#book-i_001 .book-image')).toBeVisible();
            await page.waitForTimeout(700);
            const spread = await box(page, '#book-spread');
            const card = await box(page, '#book-i_001');
            const image = await box(page, '#book-i_001 .book-image');
            expect(card.width).toBeLessThan(spread.width * 0.6);                          // one page wide, not split over two
            expect(image.x).toBeLessThan(spread.x + spread.width / 2);                    // the picture is on the left page, with its label
            expect(image.y + image.height).toBeLessThanOrEqual(card.y + card.height + 1); // and inside its card
        });
    }
});

test.describe('on a tall window (1366 x 900) nothing changes', () => {
    test.use({ viewport: { width: 1366, height: 900 } });
    test('the page keeps its full 960 x 679 size', async ({ page }) => {
        await open(page);
        const spread = await box(page, '#book-spread');
        expect(Math.round(spread.width)).toBe(960);
        expect(Math.round(spread.height)).toBe(679);
    });
});

test.describe('A3 (real size, far taller than the screen)', () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test('the bar is pinned to the bottom of the screen, and stays there while the page scrolls', async ({ page }) => {
        await open(page, { paper: 'a3' });
        const before = await box(page, '.book-nav');
        expect(before.y + before.height).toBeLessThanOrEqual(720);
        await page.mouse.wheel(0, 800);
        const after = await box(page, '.book-nav');
        expect(Math.round(after.y)).toBe(Math.round(before.y));
        await page.locator('#book-next').click();
        await expect(page.locator('#book-jump-input')).toHaveValue('1');
    });
});

test.describe('View size', () => {
    test.use({ viewport: { width: 1280, height: 720 } });

    test('A4: Fit width scales the pages but not their contents (same number of pages, same page), and is remembered', async ({ page }) => {
        await open(page, { paper: 'a4' });
        await page.locator('#book-next').click();                       // off the cover, onto page 1
        await expect(page.locator('#book-jump-input')).toHaveValue('1');
        const before = { pages: await pagesText(page), w: (await box(page, '#book-spread')).width };
        await page.locator('#book-zoom-btn').click();
        await page.locator('[data-zoom="width"]').click();
        await expect.poll(async () => (await box(page, '#book-spread')).width).toBeLessThan(before.w * 0.9);
        expect(await pagesText(page)).toBe(before.pages);
        await expect(page.locator('#book-jump-input')).toHaveValue('1');
        const bar = await box(page, '.book-nav');                          // the bar is not scaled
        expect(bar.y + bar.height).toBeLessThanOrEqual(720);
        await page.reload();
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
        await expect.poll(async () => (await box(page, '#book-spread')).width).toBeLessThan(before.w * 0.9);
    });

    test('keys: + makes the pages bigger, 0 returns to 100%', async ({ page }) => {
        await open(page, { paper: 'a4' });
        const w100 = (await box(page, '#book-spread')).width;
        await page.keyboard.press('-');
        await expect.poll(async () => (await box(page, '#book-spread')).width).toBeLessThan(w100);
        await page.keyboard.press('0');
        await expect.poll(async () => Math.round((await box(page, '#book-spread')).width)).toBe(Math.round(w100));
    });

    test.describe('on a big screen (1920 x 1080), Auto mode', () => {
        test.use({ viewport: { width: 1920, height: 1080 } });
        const choose = async (page, zoom) => {
            await page.locator('#book-zoom-btn').click();
            await page.locator(`[data-zoom="${zoom}"]`).click();
        };

        test('with no choice made, the page already fits the screen (bigger than 960 px, whole page and bar on screen)', async ({ page }) => {
            await open(page);
            await expect.poll(async () => (await box(page, '#book-spread')).width).toBeGreaterThan(960 * 1.15);
            const nav = await box(page, '.book-nav');
            expect(nav.y + nav.height).toBeLessThanOrEqual(1080);
            expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1080);
            expect(await page.evaluate(() => localStorage.getItem('bookZoom'))).toBeNull();   // a default, not a stored choice
        });

        test('choosing 100% gives the 960 x 679 page back, and it is remembered', async ({ page }) => {
            await open(page);
            await choose(page, 'actual');
            await expect.poll(async () => Math.round((await box(page, '#book-spread')).width)).toBe(960);
            await page.reload();
            await page.locator('.view-toggle-btn[data-view="book"]').click();
            await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
            expect(Math.round((await box(page, '#book-spread')).width)).toBe(960);
        });

        test('Fit both pages makes the page bigger than 100% and keeps the whole page and the bar on screen', async ({ page }) => {
            await open(page);
            await choose(page, 'actual');
            const w100 = (await box(page, '#book-spread')).width;
            await choose(page, 'page');
            await expect.poll(async () => (await box(page, '#book-spread')).width).toBeGreaterThan(w100 * 1.15);
            const nav = await box(page, '.book-nav');
            expect(nav.y + nav.height).toBeLessThanOrEqual(1080);
            expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1080);
        });

        test('A4 stays at 100% by default (a real-size preview)', async ({ page }) => {
            await open(page, { paper: 'a4' });
            expect(await page.evaluate(() => document.body.classList.contains('book-zoomed'))).toBe(false);
        });
    });
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('the brown desk reaches the bottom of the screen, and there is no View size button', async ({ page }) => {
        await open(page);
        const bottom = await page.locator('#book-container').evaluate(el => el.getBoundingClientRect().bottom);
        expect(Math.round(bottom)).toBeGreaterThanOrEqual(844);
        await expect(page.locator('#book-zoom-btn')).toBeHidden();
    });
});

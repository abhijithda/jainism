const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { hasClass } = require('../test-utils');

// Study companion: a screenshot of each state a reader meets, so a change to how the panel looks shows up as an image
// diff in the PR (and the baseline history in the commits). Same convention as the book and scroll view screenshot
// tests: Linux baselines only, written next to this file in study-companion-screenshots.test.js-snapshots/ by
//   npm run test:update-snapshots     (or the "Update Playwright Snapshots" workflow, which is the one that counts)
// Pictures are named by view and window width (study-scroll-1600-..., study-book-1280-..., study-book-a4-1600-...), never by
// device: what a "laptop" or a "phone" is depends on the screen, the width in the name is what is tested.
// Each test also checks, in numbers, the thing its pictures are about, so a broken layout fails even before anyone looks.
//
// This runs on test/study-data.json (a small book copied from the real one, with the Deva Moodhata / Loka Moodhata comparison
// the questions are built from) and test/study-config.json (the names they need), not on the real data.json, so editing the
// real book does not move the baselines. It is not merged into test/data.json: the book and scroll view screenshots are
// full-page, and more items there would make every one of those pictures longer (and bigger). The clock is fixed so that
// the dates History shows (today's) do not change the pictures from one day to the next.

const DATA = path.join(__dirname, '..', '..', 'study-data.json');
const CONFIG = path.join(__dirname, '..', '..', 'study-config.json');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const devaBlock = data.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes('Deva Moodhata') && !(b.tags || []).includes('Shasana Devata'));
const lokaNote = data.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));
const SHOT = { timeout: 20000 };

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-06T10:00:00'));
    await page.route('**/data.json', route => route.fulfill({ path: DATA }));
    await page.route('**/study-config.json', route => route.fulfill({ path: CONFIG }));
    await page.addInitScript(id => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify([id])); sessionStorage.setItem('seededRead', '1'); } }, lokaNote.id);
});

/** Opens the view and switches Study on (and, if asked, picks a paper size), leaving the settings menu closed. */
async function startStudy(page, view, paperSize) {
    await page.goto('/');
    await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
    await page.locator('#settings-btn').click();
    await page.locator('#toggle-study').check();
    if (paperSize) await page.locator('#paper-size-select').selectOption(paperSize);
    const phone = (page.viewportSize()?.width || 1280) <= 700;
    await expect(page.locator(phone ? '#progress-btn' : '#study-btn')).toBeVisible();
    await page.locator('#settings-btn').click();                          // close the menu
}

/** Ticks the Deva Moodhata block in the scroll view, which makes a question wait and shows the nudge. */
async function tickInScroll(page) {
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();
    await expect(page.locator('#study-nudge')).toBeVisible();
}

/** Opens the book at the page that holds the Deva Moodhata block (not the cover), then ticks it. */
async function tickInBook(page) {
    await page.evaluate(id => import('/src/views/book/book-view.js').then(m => m.jumpToBlock(id)), devaBlock.id);
    await page.locator(`#book-${devaBlock.id} .read-tick`).click();
    await expect(page.locator('#study-nudge')).toBeVisible();
}

const bodyHas = (page, cls) => hasClass(page.locator('body'), cls);

test('scroll view, 1600px wide: nudge, panel pushing the page, passages, History, delete, then a narrower window', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await expect(page).toHaveScreenshot('study-scroll-1600-1-nudge.png', SHOT);

    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'study-push')).toBe(true);
    const header = await page.locator('.app-header').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(header.x + header.width).toBeGreaterThan(1500);                 // the header keeps the full width
    expect(drawer.y).toBeGreaterThanOrEqual(header.y + header.height - 1);  // the panel starts under it
    await expect(page).toHaveScreenshot('study-scroll-1600-2-panel-pushes-page.png', SHOT);

    await page.locator('#study-body .study-answer').first().fill('worshipping devas as equal to Tirthankar');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await expect(page.locator('#study-body .study-primary').first()).toHaveText(/I got it/);
    await expect(page).toHaveScreenshot('study-scroll-1600-3-passages-shown.png', SHOT);

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await expect(page).toHaveScreenshot('study-scroll-1600-4-history.png', SHOT);
    const row = page.locator('#study-body .study-hrow').first();
    await row.locator('.study-hrow-head').click();
    await expect(row).toContainText('worshipping devas as equal to Tirthankar');
    await expect(page).toHaveScreenshot('study-scroll-1600-5-history-open.png', SHOT);
    await row.getByRole('button', { name: /Delete answers/ }).click();
    await expect(page).toHaveScreenshot('study-scroll-1600-6-delete-confirm.png', SHOT);
    await page.getByRole('button', { name: /^Delete$/ }).click();

    await page.locator('#study-drawer .ai-expand').click();                  // 900px wide: at 1600px that still leaves 700px, so it pushes
    expect(await bodyHas(page, 'study-push')).toBe(true);
    await page.setViewportSize({ width: 1400, height: 900 });                // 500px left would be too little for the page: overlay
    await expect.poll(() => bodyHas(page, 'study-push')).toBe(false);
    await expect(page).toHaveScreenshot('study-scroll-1400-7-wide-panel-overlays.png', SHOT);
});

test('book view, 1600px wide: two pages beside the panel; the nudge stands above the Prev / Next bar', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'book');
    await tickInBook(page);
    const nudge = await page.locator('#study-nudge').boundingBox();
    const nav = await page.locator('.book-nav').boundingBox();
    expect(nudge.y + nudge.height).toBeLessThanOrEqual(nav.y + 1);          // it does not cover the Prev / Next bar
    await expect(page).toHaveScreenshot('study-book-1600-1-nudge-above-bar.png', SHOT);

    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'study-push')).toBe(true);
    expect(await bodyHas(page, 'study-single')).toBe(false);                // 1180px left: room for two pages
    const spread = await page.locator('#book-spread').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(spread.x + spread.width).toBeLessThanOrEqual(drawer.x);          // the pages are not under the panel
    await expect(page).toHaveScreenshot('study-book-1600-2-two-pages-beside-panel.png', SHOT);
});

test('book view, 1280px wide: one page beside the panel, and two again when it closes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStudy(page, 'book');
    await tickInBook(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'study-single')).toBe(true);                 // 860px left: one page, not two cramped ones
    await expect(page.locator('#book-page-num-right')).toBeHidden();         // one page: no second page number
    await expect(page.locator('#book-page-num-left')).toHaveText(/^\d+$/);   // and not the cover
    await expect(page).toHaveScreenshot('study-book-1280-1-one-page-beside-panel.png', SHOT);
    await page.locator('#study-drawer .ai-close').click();
    expect(await bodyHas(page, 'study-single')).toBe(false);
    await expect(page.locator('#book-page-num-right')).toHaveText(/^\d+$/);  // the spread is back, on the same content
});

test('book view in A4, 1600px wide: the real-size pages scroll sideways beside the panel; the Prev / Next bar stays in the middle of the room', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'book', 'a4');
    await page.locator('#study-btn').click();
    expect(await bodyHas(page, 'study-push')).toBe(true);
    expect(await bodyHas(page, 'study-single')).toBe(false);                // A4 never gets one page
    const nav = await page.locator('.book-nav').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(nav.x + nav.width).toBeLessThanOrEqual(drawer.x);                // not under the panel
    await expect(page).toHaveScreenshot('study-book-a4-1600-1-beside-panel.png', SHOT);
});

test('scroll view, 360px wide: nudge under the header, the card, the passages, History', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    expect((await page.locator('#study-nudge').boundingBox()).y).toBeLessThan(120);
    await expect(page).toHaveScreenshot('study-scroll-360-1-nudge-under-header.png', SHOT);

    await page.locator('#study-nudge .study-nudge-open').click();
    await expect(page).toHaveScreenshot('study-scroll-360-2-card.png', SHOT);
    await page.locator('#study-body .study-answer').first().fill('adhogati');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    for (const b of await page.locator('#study-body .study-actions button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43);
    await expect(page).toHaveScreenshot('study-scroll-360-3-passages-shown.png', SHOT);

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await page.locator('#study-body .study-hrow-head').first().click();
    await expect(page).toHaveScreenshot('study-scroll-360-4-history-open.png', SHOT);
});

test('scroll view, 1280px wide: the panel pushes the page and the header stays whole', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'study-push')).toBe(true);
    await expect(page).toHaveScreenshot('study-scroll-1280-1-panel-pushes-page.png', SHOT);
});

test('scroll view, 1600px wide, full screen: the panel starts at the top, the Exit button stands to its left, and peeking the header puts the panel under it', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    await page.locator('#zen-mode-btn').click();
    await expect(page.locator('.app-header')).toBeHidden();
    const drawerBox = () => page.locator('#study-drawer').boundingBox();
    await expect.poll(async () => (await drawerBox()).y).toBeLessThanOrEqual(1);
    const exit = await page.locator('#zen-exit-btn').boundingBox();
    expect(exit.x + exit.width).toBeLessThanOrEqual((await drawerBox()).x);   // not under the panel
    await expect(page).toHaveScreenshot('study-scroll-1600-8-full-screen.png', SHOT);

    await page.locator('#zen-peek-btn').click();                              // the header comes back for a moment
    await expect(page.locator('.app-header')).toBeVisible();
    const header = await page.locator('.app-header').boundingBox();
    await expect.poll(async () => (await drawerBox()).y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    await expect(page).toHaveScreenshot('study-scroll-1600-9-full-screen-header-peeked.png', SHOT);
});

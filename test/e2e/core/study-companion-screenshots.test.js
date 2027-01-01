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
    // No page-turn slide, no fades: the pictures show where things END UP. The book slides its pages with a 0.4 s CSS
    // transition, and a screenshot could catch the page part-way, even with Playwright's own "disable animations".
    // core/motion.css switches transitions and animations off for this setting, which is also what a reader who asks
    // for less motion sees. (Off, not "0.01 ms": a 0.01 ms transition on everything makes the layout lag one frame behind
    // each class change, and the book then measured its page area before the side panel had pushed it in.)
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2026-12-06T10:00:00'));
    await page.route('**/data.json', route => route.fulfill({ path: DATA }));
    await page.route('**/study-config.json', route => route.fulfill({ path: CONFIG }));
    await page.addInitScript(id => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify([id])); sessionStorage.setItem('seededRead', '1'); } }, lokaNote.id);
});

/**
 * The screenshot, with the mouse parked in a corner first. The pointer is left wherever the last click was, and when the
 * layout changes under it (the panel opens, the book goes to one page) Chromium re-checks what is hovered on a timer,
 * so a tick or a card could be drawn hovered or not depending on how busy the machine was.
 */
async function shoot(page, name) {
    await page.mouse.move(2, page.viewportSize().height - 2);
    // The "you landed here" highlight stays on the card for ~2 s after a jump, so whether a picture has it depends on how
    // fast the machine is: a baseline written by a fast run has it, a slow run no longer does. Take it off for the picture.
    await page.evaluate(() => document.querySelectorAll('.jump-highlight').forEach(e => e.classList.remove('jump-highlight')));
    // The state of the book at this moment goes into the report (Playwright report > this test > Attachments), so a
    // picture that differs can be explained without reproducing the run.
    await test.info().attach(`layout-${name}.json`, { body: JSON.stringify(await layoutState(page), null, 2), contentType: 'application/json' });
    await expect(page).toHaveScreenshot(name, SHOT);
}

/** Numbers describing the book's layout right now: what a screenshot that looks wrong needs to be explained. */
function layoutState(page) {
    return page.evaluate(() => {
        const spread = document.getElementById('book-spread');
        const columns = document.getElementById('book-columns');
        const box = el => { const r = el?.getBoundingClientRect(); return r && { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
        return {
            innerWidth: window.innerWidth,
            bodyClasses: document.body.className,
            bodyMarginRight: getComputedStyle(document.body).marginRight,
            panelPush: document.body.style.getPropertyValue('--panel-push'),
            spreadClientWidth: spread?.clientWidth,
            spreadBox: box(spread),
            columnsBox: box(columns),
            columnsInlineTransform: columns?.style.transform,
            columnsComputedTransform: columns && getComputedStyle(columns).transform,
            columnsScrollWidth: columns?.scrollWidth,
            pageNumbers: [document.getElementById('book-page-num-left')?.textContent, document.getElementById('book-page-num-right')?.textContent],
            pageCount: document.getElementById('book-spread-info')?.textContent,
            reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
            jumpHighlights: document.querySelectorAll('.jump-highlight').length,
        };
    });
}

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

/**
 * Waits until the book has re-measured its pages for the room it now has (after the panel opens or closes).
 * book-view.js does that about 150 ms after a layout change (one pass after a burst of resizes), so right after the click the
 * OLD layout is still on screen: for the one-page case, the two-page spread squeezed into the one-page space and cut off
 * at the edges. That picture is "stable" too (two identical shots 100 ms apart), so on a slow machine the screenshot
 * caught it and the test flaked, and a baseline written by such a run holds the broken layout. The page numbers cannot
 * tell the two apart (the right one is hidden by CSS at once, the left one is already a digit). What does: when the book
 * has re-measured, renderCurrentSpread() has set the pages' offset to a whole number of page-area widths; the offset left
 * over from the old width is not one.
 */
async function bookSettled(page) {
    await expect.poll(() => page.evaluate(() => {
        const spread = document.getElementById('book-spread');
        const columns = document.getElementById('book-columns');
        if (!spread || !columns || !spread.clientWidth) return false;
        const offset = Math.abs(new DOMMatrixReadOnly(getComputedStyle(columns).transform).m41);
        const whole = Math.round(offset / spread.clientWidth) * spread.clientWidth;
        return Math.abs(offset - whole) < 1.5;
    }), { message: 'the book has not re-measured its pages for the room beside the panel', timeout: 5000 }).toBe(true);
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
    await shoot(page, 'study-scroll-1600-1-nudge.png');

    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'panel-push')).toBe(true);
    const header = await page.locator('.app-header').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(header.x + header.width).toBeGreaterThan(1500);                 // the header keeps the full width
    expect(drawer.y).toBeGreaterThanOrEqual(header.y + header.height - 1);  // the panel starts under it
    await shoot(page, 'study-scroll-1600-2-panel-pushes-page.png');

    await page.locator('#study-body .study-answer').first().fill('worshipping devas as equal to Tirthankar');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await expect(page.locator('#study-body .study-primary').first()).toHaveText(/I got it/);
    await shoot(page, 'study-scroll-1600-3-passages-shown.png');

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await shoot(page, 'study-scroll-1600-4-history.png');
    const row = page.locator('#study-body .study-hrow').first();
    await row.locator('.study-hrow-head').click();
    await expect(row).toContainText('worshipping devas as equal to Tirthankar');
    await shoot(page, 'study-scroll-1600-5-history-open.png');
    await row.getByRole('button', { name: /Delete answers/ }).click();
    await shoot(page, 'study-scroll-1600-6-delete-confirm.png');
    await page.getByRole('button', { name: /^Delete$/ }).click();

    await page.locator('#study-drawer .ai-expand').click();                  // 900px wide: at 1600px that still leaves 700px, so it pushes
    expect(await bodyHas(page, 'panel-push')).toBe(true);
    await page.setViewportSize({ width: 1400, height: 900 });                // 500px left would be too little for the page: overlay
    await expect.poll(() => bodyHas(page, 'panel-push')).toBe(false);
    await shoot(page, 'study-scroll-1400-7-wide-panel-overlays.png');
});

test('book view, 1600px wide: two pages beside the panel; the nudge stands above the Prev / Next bar', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'book');
    await tickInBook(page);
    const nudge = await page.locator('#study-nudge').boundingBox();
    const nav = await page.locator('.book-nav').boundingBox();
    expect(nudge.y + nudge.height).toBeLessThanOrEqual(nav.y + 1);          // it does not cover the Prev / Next bar
    await shoot(page, 'study-book-1600-1-nudge-above-bar.png');

    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'panel-push')).toBe(true);
    expect(await bodyHas(page, 'panel-single')).toBe(false);                // 1180px left: room for two pages
    const spread = await page.locator('#book-spread').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(spread.x + spread.width).toBeLessThanOrEqual(drawer.x);          // the pages are not under the panel
    await bookSettled(page);
    await shoot(page, 'study-book-1600-2-two-pages-beside-panel.png');
});

test('book view, 1280px wide: one page beside the panel, and two again when it closes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStudy(page, 'book');
    await tickInBook(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'panel-single')).toBe(true);                 // 860px left: one page, not two cramped ones
    await expect(page.locator('#book-page-num-right')).toBeHidden();         // one page: no second page number
    await expect(page.locator('#book-page-num-left')).toHaveText(/^\d+$/);   // and not the cover
    await bookSettled(page);                                                // the pages are re-measured: one whole page, not the old spread cut off
    await shoot(page, 'study-book-1280-1-one-page-beside-panel.png');
    await page.locator('#study-drawer .ai-close').click();
    expect(await bodyHas(page, 'panel-single')).toBe(false);
    await expect(page.locator('#book-page-num-right')).toHaveText(/^\d+$/);  // the spread is back, on the same content
});

test('book view in A4, 1600px wide: the real-size pages scroll sideways beside the panel; the Prev / Next bar stays in the middle of the room', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'book', 'a4');
    await page.locator('#study-btn').click();
    expect(await bodyHas(page, 'panel-push')).toBe(true);
    expect(await bodyHas(page, 'panel-single')).toBe(false);                // A4 never gets one page
    const nav = await page.locator('.book-nav').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(nav.x + nav.width).toBeLessThanOrEqual(drawer.x);                // not under the panel
    await shoot(page, 'study-book-a4-1600-1-beside-panel.png');
});

test('scroll view, 360px wide: nudge under the header, the card, the passages, History', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    expect((await page.locator('#study-nudge').boundingBox()).y).toBeLessThan(120);
    await shoot(page, 'study-scroll-360-1-nudge-under-header.png');

    await page.locator('#study-nudge .study-nudge-open').click();
    await shoot(page, 'study-scroll-360-2-card.png');
    await page.locator('#study-body .study-answer').first().fill('adhogati');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    for (const b of await page.locator('#study-body .study-actions button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43);
    await shoot(page, 'study-scroll-360-3-passages-shown.png');

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await page.locator('#study-body .study-hrow-head').first().click();
    await shoot(page, 'study-scroll-360-4-history-open.png');
});

test('scroll view, 1280px wide: the panel pushes the page and the header stays whole', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    expect(await bodyHas(page, 'panel-push')).toBe(true);
    await shoot(page, 'study-scroll-1280-1-panel-pushes-page.png');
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
    await shoot(page, 'study-scroll-1600-8-full-screen.png');

    await page.locator('#zen-peek-btn').click();                              // the header comes back for a moment
    await expect(page.locator('.app-header')).toBeVisible();
    const header = await page.locator('.app-header').boundingBox();
    await expect.poll(async () => (await drawerBox()).y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    await shoot(page, 'study-scroll-1600-9-full-screen-header-peeked.png');
});

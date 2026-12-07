const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// Study companion: screenshots of every state, for looking at (and sharing), not baselines to compare against.
//
//   npm run test:study-screens        (or: npx playwright test study-companion-screenshots)
//
// The pictures are written to test-results/study-screens/<name>.png (git-ignored, rewritten on each run) and are
// also attached to each test in the HTML report (playwright-report/). The names are numbered in the order a reader
// meets them: desktop-1-..., book-1-..., phone-1-..., laptop-1-.... Each test also checks the one thing its pictures
// are about, so a broken layout fails the run instead of only looking wrong.
//
// The setup (the data, the block that is ticked, switching Study on) mirrors study-companion.test.js.

const DATA = path.join(__dirname, '..', '..', '..', 'assets', 'data.json');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const devaBlock = data.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes('Deva Moodhata') && !(b.tags || []).includes('Shasana Devata'));
const lokaNote = data.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));
const SHOTS = path.join('test-results', 'study-screens');

test.beforeEach(async ({ page }) => {
    await page.route('**/data.json', route => route.fulfill({ path: DATA }));
    await page.addInitScript(id => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify([id])); sessionStorage.setItem('seededRead', '1'); } }, lokaNote.id);
});

async function startStudy(page, view) {
    await page.goto('/');
    await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
    await page.locator('#settings-btn').click();
    await page.locator('#toggle-study').check();
    const phone = (page.viewportSize()?.width || 1280) <= 700;
    await expect(page.locator(phone ? '#progress-btn' : '#study-btn')).toBeVisible();
    await page.locator('#settings-btn').click();                          // close the menu
}

async function shot(page, testInfo, name) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const file = path.join(SHOTS, `${name}.png`);
    await page.screenshot({ path: file });
    await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

/** Ticks the Deva Moodhata block in the scroll view, which makes a question wait and shows the nudge. */
async function tickInScroll(page) {
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();
    await expect(page.locator('#study-nudge')).toBeVisible();
}

/** Types an answer, shows the FAQs' passages and finishes the first question with "I got it". */
async function answerFirst(page, text) {
    await page.locator('#study-body .study-answer').first().fill(text);
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await page.getByRole('button', { name: /I got it/ }).first().click();
}

test('desktop, scroll view: nudge, panel pushing the page, passages, History, delete, wide panel', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await shot(page, testInfo, 'desktop-1-nudge');

    await page.locator('#study-nudge .study-nudge-open').click();
    await shot(page, testInfo, 'desktop-2-panel-pushes-page');
    const header = await page.locator('.app-header').boundingBox();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(header.x + header.width).toBeGreaterThan(1500);                 // the header keeps the full width
    expect(drawer.y).toBeGreaterThanOrEqual(header.y + header.height - 1);  // the panel starts under it

    await page.locator('#study-body .study-answer').first().fill('worshipping devas as equal to Tirthankar');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await shot(page, testInfo, 'desktop-3-passages-shown');
    await expect(page.locator('#study-body .study-primary').first()).toHaveText(/I got it/);

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await shot(page, testInfo, 'desktop-4-history');
    const row = page.locator('#study-body .study-hrow').first();
    await row.locator('.study-hrow-head').click();
    await expect(row).toContainText('worshipping devas as equal to Tirthankar');
    await shot(page, testInfo, 'desktop-5-history-open');
    await row.getByRole('button', { name: /Delete answers/ }).click();
    await shot(page, testInfo, 'desktop-6-delete-confirm');
    await page.getByRole('button', { name: /^Delete$/ }).click();
    await shot(page, testInfo, 'desktop-7-after-delete');

    await page.locator('#study-drawer .ai-expand').click();                  // 900px wide: too wide to share, so it overlays
    await expect(page.locator('body')).not.toHaveClass(/study-push/);
    await shot(page, testInfo, 'desktop-8-wide-panel-overlays');
});

test('desktop, book view: the nudge stands above the Prev / Next bar; the panel overlays the book', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'book');
    const tick = page.locator(`#book-${devaBlock.id} .read-tick`);
    for (let i = 0; i < 80 && !(await tick.isVisible()); i++) await page.keyboard.press('ArrowRight');
    await tick.click();
    await expect(page.locator('#study-nudge')).toBeVisible();
    await shot(page, testInfo, 'book-1-nudge-above-bar');
    const nudge = await page.locator('#study-nudge').boundingBox();
    const nav = await page.locator('.book-nav').boundingBox();
    expect(nudge.y + nudge.height).toBeLessThanOrEqual(nav.y + 1);          // it does not cover the Prev / Next bar
    await page.locator('#study-nudge .study-nudge-open').click();
    await shot(page, testInfo, 'book-2-panel-overlay');
    await expect(page.locator('body')).not.toHaveClass(/study-push/);
});

test('phone: nudge under the header, the card, the passages, History', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await shot(page, testInfo, 'phone-1-nudge-under-header');
    expect((await page.locator('#study-nudge').boundingBox()).y).toBeLessThan(120);

    await page.locator('#study-nudge .study-nudge-open').click();
    await shot(page, testInfo, 'phone-2-card');
    await page.locator('#study-body .study-answer').first().fill('adhogati');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await shot(page, testInfo, 'phone-3-passages-shown');
    for (const b of await page.locator('#study-body .study-actions button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43);

    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    await shot(page, testInfo, 'phone-4-history');
    await page.locator('#study-body .study-hrow-head').first().click();
    await shot(page, testInfo, 'phone-5-history-open');
});

test('laptop 1280x720, scroll view: the panel pushes the page and the header stays whole', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startStudy(page, 'scroll');
    await tickInScroll(page);
    await page.locator('#study-nudge .study-nudge-open').click();
    await expect(page.locator('body')).toHaveClass(/study-push/);
    await shot(page, testInfo, 'laptop-1-panel-pushes-page');
    await answerFirst(page, 'adhogati');
    await page.locator('#study-tabs [data-tab="history"]').click();
    await shot(page, testInfo, 'laptop-2-history');
});

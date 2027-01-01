const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { hasClass } = require('../test-utils');

// The Ask AI panel and the Study panel share one layout (src/core/panel-layout.js): on a wide window both push the page
// and start under the full-width header, on a narrow one both overlay, and only one is open at a time.
// Uses the same small test book as the Study tests (test/study-data.json) and a stubbed Cloud address, so nothing
// leaves the machine.

const DATA = path.join(__dirname, '..', '..', 'study-data.json');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const lokaNote = data.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));
const CONFIG = path.join(__dirname, '..', '..', 'study-config.json');
const CLOUD = 'https://pooja-ai-proxy.abhijith-da.workers.dev/**';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

test.beforeEach(async ({ page }) => {
    // One block already read, so the Study button has something to offer (as in the Study tests).
    await page.addInitScript(id => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify([id])); sessionStorage.setItem('seededRead', '1'); } }, lokaNote.id);
    await page.route('**/data.json', route => route.fulfill({ path: DATA }));
    await page.route('**/study-config.json', route => route.fulfill({ path: CONFIG }));
    await page.route(CLOUD, route => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ text: 'An answer [A-1.1].' }) }));
});

// The AI assistant and the Study companion are switched on from the Home page (as in the other e2e tests), then a view is opened.
async function start(page, view) {
    await page.goto('/');
    await page.locator('#home-ai-engine-select').selectOption('cloud');
    await page.locator('#home-toggle-study').check();
    await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
    await expect(page.locator('#ai-btn')).toBeVisible();
}

// The panel slides in: measure it only once it has stopped moving (two equal readings in a row).
async function settledBox(page, selector) {
    let prev = null;
    await expect.poll(async () => {
        const b = await page.locator(selector).boundingBox();
        const same = !!prev && !!b && prev.x === b.x && prev.y === b.y && prev.width === b.width;
        prev = b;
        return same;
    }).toBe(true);
    return page.locator(selector).boundingBox();
}

test('wide window, scroll view: Ask AI pushes the page and starts under the header, like Study', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    await expect(page.locator('#ai-drawer')).toBeVisible();
    expect(await hasClass(page.locator('body'), 'panel-push')).toBe(true);
    const header = await page.locator('.app-header').boundingBox();
    const drawer = await settledBox(page, '#ai-drawer');
    expect(drawer.y).toBeGreaterThanOrEqual(header.y + header.height - 1);          // under the header, which keeps the full width
    expect(header.x + header.width).toBeGreaterThanOrEqual(1600 - 2);
    const content = await page.locator('#scroll-container').boundingBox();
    expect(content.x + content.width).toBeLessThanOrEqual(drawer.x + 1);            // the page is not under the panel
});

test('opening Study closes Ask AI (and the other way round); the panel starts in the same place either way', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    const aiBox = await settledBox(page, '#ai-drawer');
    await expect(page.locator('#study-btn')).toBeVisible();
    await page.locator('#study-btn').click();
    await expect(page.locator('#ai-drawer')).toBeHidden();
    await expect(page.locator('#study-drawer')).toBeVisible();
    const studyBox = await settledBox(page, '#study-drawer');
    expect(studyBox.x).toBeCloseTo(aiBox.x, 0);
    expect(studyBox.y).toBeCloseTo(aiBox.y, 0);
    await page.locator('#ai-btn').click();
    await expect(page.locator('#study-drawer')).toBeHidden();
    await expect(page.locator('#ai-drawer')).toBeVisible();
});

test('narrow window: Ask AI is an overlay over the page', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    await expect(page.locator('#ai-drawer')).toBeVisible();
    expect(await hasClass(page.locator('body'), 'panel-push')).toBe(false);
});

test('full screen: the Exit full screen button stands clear of the Ask AI panel', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    await page.locator('#zen-mode-btn').click();
    await expect.poll(async () => (await page.locator('#ai-drawer').boundingBox()).y).toBeLessThanOrEqual(1);
    const exit = await page.locator('#zen-exit-btn').boundingBox();
    expect(exit.x + exit.width).toBeLessThanOrEqual((await page.locator('#ai-drawer').boundingBox()).x);
});

test('the close button gives focus back to the Ask AI button', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    await page.locator('#ai-drawer .ai-close').click();
    await expect(page.locator('#ai-drawer')).toBeHidden();
    await expect(page.locator('#ai-btn')).toBeFocused();
});

test('the Settings menu opens on top of the Ask AI panel, not behind it', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await start(page, 'scroll');
    await page.locator('#ai-btn').click();
    await expect(page.locator('#ai-drawer')).toBeVisible();
    await page.locator('#settings-btn').click();
    const menu = page.locator('#settings-menu');
    await expect(menu).toBeVisible();
    const box = await menu.boundingBox();
    const drawer = await settledBox(page, '#ai-drawer');
    expect(box.x + box.width).toBeGreaterThan(drawer.x);     // the menu hangs over the panel...
    const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('#settings-menu'), { x: box.x + box.width - 20, y: box.y + 20 });
    expect(onTop).toBe(true);                                // ...and what is under its corner is the menu, not the panel
});

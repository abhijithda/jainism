const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { hasClass } = require('../test-utils');

// Study companion (src/study/): questions after a block is marked read. It lives in
// src/core + src/study and works on both views, so it is tested here, not under book/ or scroll/.
// Uses test/study-data.json and test/study-config.json: a small book copied from the real one, with the Deva Moodhata /
// Loka Moodhata comparison the questions are built from. It is separate from test/data.json on purpose: that file is
// the page the book and scroll view screenshots are taken of, and adding items to it makes every full-page picture longer.

const DATA = path.join(__dirname, '..', '..', 'study-data.json');
const CONFIG = path.join(__dirname, '..', '..', 'study-config.json');
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
// A block tagged Deva Moodhata that is not also a Shasana Devata one, so the comparison offered is the Moodhata one.
const devaBlock = data.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes('Deva Moodhata') && !(b.tags || []).includes('Shasana Devata'));

// Questions only use what has been read, so the note that names Loka Moodhata counts as read in these tests
// (the tests below tick the Deva Moodhata block themselves).
const lokaNote = data.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));

test.beforeEach(async ({ page }) => {
    await page.route('**/data.json', route => route.fulfill({ path: DATA }));
    await page.route('**/study-config.json', route => route.fulfill({ path: CONFIG }));
    await page.addInitScript(id => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify([id])); sessionStorage.setItem('seededRead', '1'); } }, lokaNote.id);
});

async function startStudy(page, view) {
    await page.goto('/');
    await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
    await page.locator('#settings-btn').click();
    await page.locator('#toggle-study').check();
    // On a phone the Study button lives in the progress ring's card (the header has no room for it).
    const phone = (page.viewportSize()?.width || 1280) <= 700;
    await expect(page.locator(phone ? '#progress-btn' : '#study-btn')).toBeVisible();
    await expect(page.locator('#toggle-read-tracking')).toBeChecked();   // Study needs the ticks
    await page.locator('#settings-btn').click();                          // close the menu
}

test('scroll view: tick a block, get a nudge, open it, see the question and the book\u2019s words', async ({ page }) => {
    await startStudy(page, 'scroll');
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();

    const nudge = page.locator('#study-nudge');
    await expect(nudge).toBeVisible();
    await expect(nudge).toContainText('Deva Moodhata vs Loka Moodhata');
    await expect(page.locator('#study-drawer')).toBeHidden();             // offers, never interrupts

    await nudge.locator('.study-nudge-open').click();
    await expect(page.locator('#study-drawer')).toBeVisible();
    await expect(page.locator('#study-body')).toContainText('how it differs from Loka Moodhata');
    await page.getByRole('button', { name: 'Show what the FAQs say' }).first().click();
    await expect(page.locator('#study-body .ai-passage').first()).toBeVisible();
    await expect(page.locator('#study-body')).toContainText('What the FAQs say about Loka Moodhata');
    await page.screenshot({ path: 'test-results/study-scroll.png' });
});

test('book view: a chip in the panel opens that passage in the book', async ({ page }) => {
    await startStudy(page, 'book');
    // Turn pages until a tickable block of the Moodhata topic is on screen.
    const tick = page.locator(`#book-${devaBlock.id} .read-tick`);
    for (let i = 0; i < 80 && !(await tick.isVisible()); i++) await page.keyboard.press('ArrowRight');
    await tick.click();
    await page.locator('#study-btn').click();
    await page.getByRole('button', { name: 'Show what the FAQs say' }).first().click();
    const chip = page.locator('#study-body .ai-passage .ai-cite').first();
    const label = await chip.textContent();
    await chip.click();
    await expect(page.locator('#book-container')).toContainText(label);
    await page.screenshot({ path: 'test-results/study-book.png' });
});

test('"I got it" is remembered across a reload: the same question is not asked again', async ({ page }) => {
    await startStudy(page, 'scroll');
    await page.locator(`#${devaBlock.id} .read-tick`).click();
    await page.locator('#study-btn').click();
    await page.getByRole('button', { name: 'Show what the FAQs say' }).first().click();
    await page.getByRole('button', { name: /I got it/ }).first().click();

    await page.reload();
    await expect(page.locator('#study-drawer')).toBeVisible();            // the open panel comes back after a reload...
    await page.locator('#study-drawer .ai-close').click();                // ...close it to reach the header
    await page.locator('.view-toggle-btn[data-view="scroll"]').click();
    await page.locator('#settings-btn').click();
    await page.locator('#toggle-read-tracking').check();
    await page.locator('#settings-btn').click();
    await page.locator(`#${devaBlock.id} .read-tick`).click();            // un-tick (it was read)
    await page.locator(`#${devaBlock.id} .read-tick`).click();            // tick again
    await page.locator('#study-btn').click();
    await expect(page.locator('#study-body')).not.toContainText('differs from Loka Moodhata');
});

test('on a phone the panel and nudge fit the screen and the page does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await page.locator(`#${devaBlock.id} .read-tick`).click();
    const box = await page.locator('#study-nudge').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.locator('#study-nudge .study-nudge-open').click();
    const drawer = await page.locator('#study-drawer').boundingBox();
    expect(drawer.width).toBeLessThanOrEqual(360);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'test-results/study-phone.png' });
});

test('on a phone Study is reached from the progress ring: its card has the Study questions row and the ring shows the count', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await expect(page.locator('#study-btn')).toBeHidden();                 // no room in the header
    await page.locator(`#${devaBlock.id} .read-tick`).click();             // a question is now waiting
    await expect(page.locator('#progress-badge')).not.toBeEmpty();
    await page.locator('#progress-btn').click();
    await expect(page.locator('#progress-pop')).toBeVisible();
    const row = page.locator('#study-btn-pop');
    await expect(row).toBeVisible();
    const card = await page.locator('#progress-pop').boundingBox();
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(360);
    await row.click();
    await expect(page.locator('#study-drawer')).toBeVisible();
    await expect(page.locator('#progress-pop')).toBeHidden();
});

test('off by default, and nothing study-related shows in print', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#study-btn')).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#study-nudge')).toBeHidden();
    await expect(page.locator('#study-drawer')).toBeHidden();
});

test('Home page: the Study switch turns Study on, and Read tracking with it (both places show it, and it is locked)', async ({ page }) => {
    await page.goto('/');
    await page.locator('#home-btn').click();
    await page.locator('#home-toggle-study').check();
    await expect(page.locator('#home-toggle-study')).toBeChecked();
    await expect(page.locator('#home-toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#home-toggle-read-tracking')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#home-rt-lock-note')).toBeVisible();
    await expect(page.locator('#toggle-study')).toBeChecked();
    await expect(page.locator('#toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#study-btn')).toBeVisible();
    expect(await page.evaluate(() => document.body.classList.contains('show-read-tracking'))).toBe(true);

    await page.locator('#home-toggle-study').uncheck();                    // off again: Read tracking stays on, unlocked
    await expect(page.locator('#home-toggle-read-tracking')).toHaveAttribute('aria-disabled', 'false');
    await expect(page.locator('#home-rt-lock-note')).toBeHidden();
    await expect(page.locator('#home-toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#study-btn')).toBeHidden();
});

test('a saved "Study on, Read tracking off" is repaired on load: ticks show', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, readTracking: false })));
    await page.goto('/');
    await page.locator('.view-toggle-btn[data-view="scroll"]').click();
    await expect(page.locator('.read-tick').first()).toBeVisible();
    await page.locator('#settings-btn').click();
    await expect(page.locator('#toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#toggle-read-tracking')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#rt-lock-note')).toBeVisible();
});

test('trying to switch Read tracking off while Study is on: it stays on and a message says why (menu and Home)', async ({ page }) => {
    await page.addInitScript(() => { if (!sessionStorage.getItem('s2')) { localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, readTracking: true })); sessionStorage.setItem('s2', '1'); } });
    await page.goto('/');
    await page.locator('#settings-btn').click();
    await expect(page.locator('#rt-lock-note')).toContainText('Read tracking stays on while the study companion is on');
    await page.locator('label.switch:has(#toggle-read-tracking)').click({ force: true });
    await expect(page.locator('#toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#rt-lock-note')).toHaveClass(/rt-lock-flash/);
    await page.screenshot({ path: 'test-results/study-lock-menu.png' });
    await page.locator('#settings-btn').click();
    await page.locator('#home-btn').click();
    await expect(page.locator('#home-rt-lock-note')).toBeVisible();
    await page.locator('label.switch:has(#home-toggle-read-tracking)').click({ force: true });
    await expect(page.locator('#home-toggle-read-tracking')).toBeChecked();
    await expect(page.locator('#home-rt-lock-note')).toHaveClass(/rt-lock-flash/);
});

test('the Settings menu and the Home page list Study and Offline copy in the same order', async ({ page }) => {
    await page.goto('/');
    await page.locator('#settings-btn').click();
    const menu = await page.locator('input[type="checkbox"][id^="toggle-"]').evaluateAll(els => els.map(e => e.id).filter(id => /^toggle-(videos|qrs|read-tracking|study|offline)$/.test(id)));
    await page.locator('#settings-btn').click();
    await page.locator('#home-btn').click();
    const home = await page.locator('.home-settings input[type="checkbox"]').evaluateAll(els => els.map(e => e.id).filter(id => /^home-toggle-(videos|qrs|read-tracking|study|offline)$/.test(id)));
    expect(menu.map(i => i.replace('toggle-', ''))).toEqual(['videos', 'qrs', 'read-tracking', 'study', 'offline']);
    expect(home.map(i => i.replace('home-toggle-', ''))).toEqual(menu.map(i => i.replace('toggle-', '')));
});

test('book view: arrow keys while typing an answer move the caret and do not turn the page', async ({ page }) => {
    await startStudy(page, 'book');
    const tick = page.locator(`#book-${devaBlock.id} .read-tick`);
    for (let i = 0; i < 80 && !(await tick.isVisible()); i++) await page.keyboard.press('ArrowRight');
    await tick.click();
    await page.locator('#study-btn').click();
    const box = page.locator('#study-body .study-answer').first();
    await box.click();
    await box.pressSequentially('helo');
    const before = await page.locator('#book-page-num-left').textContent();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('PageDown');
    expect(await page.locator('#book-page-num-left').textContent()).toBe(before);
    await page.keyboard.type('l');                                        // the caret really moved: "helo" -> "hel" + "l" + "o"
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('l');
    expect(await box.inputValue()).toMatch(/l/);
    expect(await page.locator('#book-page-num-left').textContent()).toBe(before);
    // ...and on the page itself the arrow still turns it
    await page.locator('#study-drawer .ai-close').click();
    await page.locator('body').click({ position: { x: 5, y: 300 } });
    await page.keyboard.press('ArrowRight');
    expect(await page.locator('#book-page-num-left').textContent()).not.toBe(before);
});

test('Kannada only: the study question is in Kannada, with no English sentence', async ({ page }) => {
    await page.addInitScript(() => { if (!sessionStorage.getItem('s3')) { localStorage.setItem('settings', JSON.stringify({ studyCompanion: true, readTracking: true, langs: ['kn'] })); sessionStorage.setItem('s3', '1'); } });
    await page.goto('/');
    await page.locator('.view-toggle-btn[data-view="scroll"]').click();
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();
    await page.locator('#study-btn').click();
    const prompt = page.locator('#study-body .study-prompt').first();
    await expect(prompt).toContainText('ದೇವ ಮೂಢತೆ');                      // the topic is named in Kannada, not "Deva Moodhata"
    await expect(prompt).toContainText(/[\u0C80-\u0CFF]/);
    await expect(prompt).not.toContainText('Deva Moodhata');
    await expect(prompt).not.toContainText('You just read');
});

test('the panel has the Ask panel\u2019s width controls: the \u2922 button and the drag handle', async ({ page }) => {
    await startStudy(page, 'scroll');
    await page.locator('#study-btn').click();
    const drawer = page.locator('#study-drawer');
    const w0 = (await drawer.boundingBox()).width;
    await drawer.locator('.ai-expand').click();
    await expect.poll(async () => (await drawer.boundingBox()).width).toBeGreaterThan(w0 + 200);
    await drawer.locator('.ai-expand').click();
    await expect.poll(async () => Math.round((await drawer.boundingBox()).width)).toBe(420);
    const h = await page.locator('#study-resize').boundingBox();
    await page.mouse.move(h.x + 5, 300);
    await page.mouse.down();
    await page.mouse.move(h.x - 200, 300, { steps: 5 });
    await page.mouse.up();
    expect((await drawer.boundingBox()).width).toBeGreaterThan(w0 + 150);
    await page.screenshot({ path: 'test-results/study-wide.png' });
});

test('no more than two questions at a time', async ({ page }) => {
    await page.addInitScript(({ ids }) => { if (!sessionStorage.getItem('s4')) { localStorage.setItem('readBlocks', JSON.stringify(ids)); sessionStorage.setItem('s4', '1'); } }, { ids: data.flatMap(i => (i.blocks || []).map(b => b.id)) });
    await startStudy(page, 'scroll');
    for (const tag of ['Nishchaya Naya', 'Deva Moodhata', 'Shasana Devata']) {
        const id = data.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes(tag)).id;
        const tick = page.locator(`#${id} .read-tick`);
        await tick.scrollIntoViewIfNeeded();
        await tick.click();      // already read: un-ticks
        await tick.click();      // ticks again
    }
    await page.locator('#study-btn').click();
    await expect(page.locator('#study-body .study-answer')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /more waiting/ })).toBeVisible();
});

test('scroll view on a wide window: the open panel pushes the page, so nothing is covered, and the book view makes room too', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await page.locator('#study-btn').click();
    const drawer = await page.locator('#study-drawer').boundingBox();
    // The header keeps the full window width and the panel starts under it: Study, Settings and Full screen stay reachable.
    const header = await page.locator('.app-header').boundingBox();
    expect(header.x + header.width).toBeGreaterThan(1500);
    expect(drawer.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    const settings = await page.locator('#settings-btn').boundingBox();
    const topmost = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('#settings-btn') !== null, { x: settings.x + settings.width / 2, y: settings.y + settings.height / 2 });
    expect(topmost).toBe(true);
    // Every card's right edge (where the tick and share icons are) is left of the panel.
    const overlap = await page.evaluate(left => [...document.querySelectorAll('#scroll-container .card')].some(c => c.getBoundingClientRect().right > left + 1), drawer.x);
    expect(overlap).toBe(false);
    await page.locator('#study-drawer .ai-close').click();
    expect(await hasClass(page.locator('body'), 'study-push')).toBe(false);
    await page.locator('.view-toggle-btn[data-view="book"]').click();
    await page.locator('#study-btn').click();
    expect(await hasClass(page.locator('body'), 'study-push')).toBe(true);    // the book view makes room too: its pages are re-measured
});

test('at 360px wide (the up-to-700px layout) the nudge drops from the header (clear of the Prev button) and the buttons are finger-sized', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await startStudy(page, 'scroll');
    await page.locator(`#${devaBlock.id} .read-tick`).click();
    const nudge = await page.locator('#study-nudge').boundingBox();
    expect(nudge.y).toBeLessThan(120);
    await page.locator('#study-nudge .study-nudge-open').click();
    await page.locator('#study-body .study-primary').first().click();
    for (const sel of ['#study-body .study-primary', '#study-body .study-actions button', '#study-drawer .ai-close']) {
        for (const b of await page.locator(sel).all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43);
    }
});

test('History: a finished question is listed with the typed answer, and Try again brings it back', async ({ page }) => {
    await startStudy(page, 'scroll');
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();
    await page.locator('#study-nudge .study-nudge-open').click();
    await page.locator('#study-body .study-answer').first().fill('worshipping devas as equal to Tirthankar');
    await page.getByRole('button', { name: /Show what the FAQs say/ }).first().click();
    await page.getByRole('button', { name: /I got it/ }).first().click();
    await page.locator('#study-tabs [data-tab="history"]').click();
    const row = page.locator('#study-body .study-hrow').first();
    await expect(row.locator('.study-chip')).toHaveText('Got it');
    await row.locator('.study-hrow-head').click();
    await expect(row).toContainText('worshipping devas as equal to Tirthankar');
    await row.getByRole('button', { name: /Try again/ }).click();
    await expect(page.locator('#study-body .study-answer').first()).toHaveValue('');
    // a reload keeps History (typed answers are on this device)
    await page.reload();
    await expect(page.locator('#study-drawer')).toBeVisible();      // the open panel survives a reload (this tab)
    await page.locator('#study-tabs [data-tab="history"]').click();
    await page.locator('#study-body .study-hrow-head').first().click();
    await expect(page.locator('#study-body')).toContainText('worshipping devas as equal to Tirthankar');
});

test('full screen: the header slides away, so the panel starts at the top; leaving full screen puts it under the header again', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await page.locator('#study-btn').click();
    const header = await page.locator('.app-header').boundingBox();
    expect((await page.locator('#study-drawer').boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    await page.locator('#zen-mode-btn').click();
    await expect.poll(async () => (await page.locator('#study-drawer').boundingBox()).y).toBeLessThanOrEqual(1);
    expect(await hasClass(page.locator('body'), 'study-push')).toBe(true);     // the page still makes room for it
    const exit = await page.locator('#zen-exit-btn').boundingBox();
    expect(exit.x + exit.width).toBeLessThanOrEqual((await page.locator('#study-drawer').boundingBox()).x);   // the button is not under the panel
    await page.locator('#zen-exit-btn').click();
    await expect.poll(async () => (await page.locator('#study-drawer').boundingBox()).y).toBeGreaterThanOrEqual(header.height - 1);
});

test('Esc does one thing per press: leaves the answer box, then closes the panel; in full screen it never does both', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    const tick = page.locator(`#${devaBlock.id} .read-tick`);
    await tick.scrollIntoViewIfNeeded();
    await tick.click();                                                        // a question is now waiting
    await page.locator('#study-btn').click();
    const drawer = page.locator('#study-drawer');
    const box = page.locator('#study-body .study-answer').first();
    await box.fill('half an answer');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeVisible();                                       // the first Esc only left the box
    await expect(box).toHaveValue('half an answer');
    await expect(box).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();                                         // the next one closes the panel

    // Full screen with the panel open: Esc from the panel closes the panel and stays in full screen; the next one leaves it.
    await page.locator('#study-btn').click();
    await page.locator('#zen-mode-btn').click();
    await expect(page.locator('.app-header')).toBeHidden();
    await page.locator('#study-drawer .ai-close').focus();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.locator('.app-header')).toBeHidden();                    // still in full screen
    await page.keyboard.press('Escape');
    await expect(page.locator('.app-header')).toBeVisible();                   // now it is left

    // Focus on the page, panel open, full screen: Esc leaves full screen only; the panel stays until the next press.
    await page.locator('#study-btn').click();
    await page.locator('#zen-mode-btn').click();
    await expect(page.locator('.app-header')).toBeHidden();
    await page.locator('#scroll-container').click({ position: { x: 5, y: 200 } });   // focus goes to the page
    await page.keyboard.press('Escape');
    await expect(page.locator('.app-header')).toBeVisible();
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
});

test('full screen: peeking the header open puts the panel under it, and closing the peek puts it back at the top', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await startStudy(page, 'scroll');
    await page.locator('#study-btn').click();
    await page.locator('#zen-mode-btn').click();
    const drawerTop = async () => (await page.locator('#study-drawer').boundingBox()).y;
    await expect.poll(drawerTop).toBeLessThanOrEqual(1);
    await page.locator('#zen-peek-btn').click();                               // the header comes back (no animation: it is display none -> flex)
    await expect(page.locator('.app-header')).toBeVisible();
    const header = await page.locator('.app-header').boundingBox();
    await expect.poll(drawerTop).toBeGreaterThanOrEqual(header.y + header.height - 1);
    await page.locator('#zen-peek-btn').click();
    await expect(page.locator('.app-header')).toBeHidden();
    await expect.poll(drawerTop).toBeLessThanOrEqual(1);
});

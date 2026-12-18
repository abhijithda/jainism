const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// Keyboard shortcuts (docs/SHORTCUTS.md), in a real browser: the keys, the "?" list, the Esc layers, the Settings switch.
// The table, the guards and the Esc order are covered by the unit tests (src/core/shortcuts*.test.js, test/unit/esc-model.test.js);
// this file checks what only a browser can: real focus, real key events, the layout of the list.
//
// Screenshots: Linux baselines only, written next to this file in shortcuts.test.js-snapshots/ by
//   npm run test:update-snapshots     (or the "Update Playwright Snapshots" workflow, which is the one that counts)
// named by view and window width (shortcuts-help-book-1280.png), never by device. They are element screenshots of the list, so
// they do not depend on how long the page is, and nothing is added to test/data.json.
//
// Real browser fullscreen is switched off for these tests (requestFullscreen is removed): headless support is unreliable, and
// when the browser itself is in fullscreen it swallows the first Esc. The header-hiding "full screen" is what the app controls.

const DATA = path.join(__dirname, '..', '..', 'data.json');
const STUDY_DATA = path.join(__dirname, '..', '..', 'study-data.json');
const STUDY_CONFIG = path.join(__dirname, '..', '..', 'study-config.json');
const studyData = JSON.parse(fs.readFileSync(STUDY_DATA, 'utf8'));
// Questions only use what has been read, so (as in study-companion.test.js) the note that names Loka Moodhata starts as read
// and each test ticks the Deva Moodhata block itself: a block seeded as read would be UN-ticked by that click.
const devaBlock = studyData.flatMap(i => i.blocks || []).find(b => (b.tags || []).includes('Deva Moodhata') && !(b.tags || []).includes('Shasana Devata'));
const lokaNote = studyData.flatMap(i => i.blocks || []).find(b => /Loka Moodhata/.test((b.content?.en || []).join(' ')));
const SHOT = { timeout: 20000 };
// The class a tick has when read is exactly "read" (core/read-tick.js). A bare /read/ would also match its "read-tick" class, so it could never fail.
const READ = /(^|\s)read(\s|$)/;

async function open(page, { view = 'book', data = DATA } = {}) {
    await page.addInitScript(() => { Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined, configurable: true }); });
    await page.route('**/data.json', route => route.fulfill({ path: data }));
    await page.goto('/');
    await page.locator(`.view-toggle-btn[data-view="${view}"]`).click();
    await expect(page.locator(view === 'book' ? '#book-columns .book-card' : '#scroll-container .card').first()).toBeVisible();
}

const zen = page => page.evaluate(() => document.body.classList.contains('zen-mode'));
const headerShown = page => page.evaluate(() => document.body.classList.contains('zen-header-visible'));

test.describe('keys on the page', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => { await open(page); });

    test('/ focuses the search box, and the letters typed there are just letters', async ({ page }) => {
        await page.keyboard.press('/');
        await expect(page.locator('#search-bar')).toBeFocused();
        await page.keyboard.type('a s f t');
        await expect(page.locator('#search-bar')).toHaveValue('a s f t');
        await expect(page.locator('#study-drawer')).toBeHidden();
        await expect(page.locator('#shortcut-chip')).toBeHidden();
        expect(await zen(page)).toBe(false);
    });

    test('? opens the list; Esc closes it and focus goes back to where it was', async ({ page }) => {
        await page.locator('#settings-btn').focus();
        await page.keyboard.press('?');
        await expect(page.locator('#shortcuts-help')).toBeVisible();
        await expect(page.locator('#shortcuts-help .sc-close')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('#shortcuts-help')).toBeHidden();
        await expect(page.locator('#settings-btn')).toBeFocused();
    });

    test('while the list is open the single keys pause', async ({ page }) => {
        await page.keyboard.press('?');
        await page.keyboard.press('f');
        expect(await zen(page)).toBe(false);
    });

    test(', opens Settings and Esc closes it', async ({ page }) => {
        await page.keyboard.press(',');
        await expect(page.locator('#settings-menu')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#settings-menu')).toBeHidden();
    });

    test('f goes in and out of full screen', async ({ page }) => {
        await page.keyboard.press('f');
        await expect(page.locator('.app-header')).toBeHidden();
        await page.keyboard.press('f');
        await expect(page.locator('.app-header')).toBeVisible();
    });

    test('Ctrl+F is left to the browser (a modifier hands the key back)', async ({ page }) => {
        await page.keyboard.press('Control+f');
        expect(await zen(page)).toBe(false);
    });

    test('G then S, B and H go to Scroll view, Book view and Home', async ({ page }) => {
        await page.keyboard.press('g');
        await expect(page.locator('#shortcut-chip')).toContainText('Scroll view');
        await page.keyboard.press('s');
        await expect(page.locator('.view-toggle-btn[data-view="scroll"]')).toHaveClass(/active/);
        await expect(page.locator('#study-drawer')).toBeHidden();            // S after G is "Scroll", not "Study"
        await page.keyboard.press('g'); await page.keyboard.press('b');
        await expect(page.locator('.view-toggle-btn[data-view="book"]')).toHaveClass(/active/);
        await page.keyboard.press('g'); await page.keyboard.press('h');
        await expect(page.locator('#home-btn')).toHaveClass(/active/);
        await expect(page.locator('#home-view')).toBeVisible();
    });

    test('G works in full screen too, and Esc cancels a half-typed G', async ({ page }) => {
        await page.keyboard.press('f');
        await page.keyboard.press('g'); await page.keyboard.press('s');
        await expect(page.locator('.view-toggle-btn[data-view="scroll"]')).toHaveClass(/active/);
        expect(await zen(page)).toBe(true);
        await page.keyboard.press('g');
        await page.keyboard.press('Escape');
        await expect(page.locator('#shortcut-chip')).toBeHidden();
        expect(await zen(page)).toBe(true);                                   // that Esc only cancelled the G
    });

    test('with the "?" list open the book behind does not turn its pages; after Esc it does', async ({ page }) => {
        const left = page.locator('#book-page-num-left');
        const before = await left.textContent();
        await page.keyboard.press('?');
        await expect(page.locator('#shortcuts-help')).toBeVisible();
        await page.keyboard.press('PageDown');
        await page.keyboard.press('ArrowRight');
        await expect(left).toHaveText(before);
        await page.keyboard.press('Escape');
        await page.keyboard.press('ArrowRight');
        await expect(left).not.toHaveText(before);
    });

    test('the keys are in the tooltips', async ({ page }) => {
        await expect(page.locator('#home-btn')).toHaveAttribute('title', /\(G H\)$/);
        await expect(page.locator('.view-toggle-btn[data-view="book"]')).toHaveAttribute('title', /\(G B\)$/);
        await expect(page.locator('.view-toggle-btn[data-view="scroll"]')).toHaveAttribute('title', /\(G S\)$/);
        await expect(page.locator('#zen-mode-btn')).toHaveAttribute('title', 'Full screen (F, Esc to exit)');
        await expect(page.locator('#settings-btn')).toHaveAttribute('title', 'Settings (,)');
    });
});

test.describe('full screen: the header is hidden, the keys still reach everything', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => { await open(page); await page.keyboard.press('f'); await expect(page.locator('.app-header')).toBeHidden(); });

    test('/ brings the header in and focuses the search box', async ({ page }) => {
        await page.keyboard.press('/');
        await expect(page.locator('.app-header')).toBeVisible();
        await expect(page.locator('#search-bar')).toBeFocused();
    });

    test(', opens Settings; Esc closes the menu, then the header hides, then full screen ends: one thing per press', async ({ page }) => {
        await page.keyboard.press(',');
        await expect(page.locator('#settings-menu')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#settings-menu')).toBeHidden();
        expect(await headerShown(page)).toBe(true);
        await page.keyboard.press('Escape');
        expect(await headerShown(page)).toBe(false);
        expect(await zen(page)).toBe(true);
        await page.keyboard.press('Escape');
        expect(await zen(page)).toBe(false);
    });

    test('from there T S turns Study on without leaving full screen, and the toast says so', async ({ page }) => {
        await page.keyboard.press('t');
        await expect(page.locator('#shortcut-chip')).toBeVisible();
        await page.keyboard.press('s');
        await expect(page.locator('#shortcut-toast')).toContainText('Study questions on');
        await expect(page.locator('#toggle-study')).toBeChecked();
        expect(await zen(page)).toBe(true);
    });
});

test.describe('sequences', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => { await open(page); });

    test('T shows the hint, Esc cancels it and nothing else', async ({ page }) => {
        await page.keyboard.press(',');
        await page.keyboard.press('t');
        await expect(page.locator('#shortcut-chip')).toContainText('Ask AI');
        await page.keyboard.press('Escape');
        await expect(page.locator('#shortcut-chip')).toBeHidden();
        await expect(page.locator('#settings-menu')).toBeVisible();
    });

    test('T A asks which engine; nothing is chosen until C, L or O', async ({ page }) => {
        await page.keyboard.press('t');
        await page.keyboard.press('a');
        await expect(page.locator('#shortcut-chip')).toContainText('Cloud');
        await expect(page.locator('#shortcut-chip')).toContainText('Local');
        await expect(page.locator('#ai-engine-select')).toHaveValue('off');
        await page.keyboard.press('c');
        await expect(page.locator('#ai-engine-select')).toHaveValue('cloud');
        await expect(page.locator('#shortcut-toast')).toContainText('Ask AI: Cloud');
        await page.keyboard.press('t'); await page.keyboard.press('a'); await page.keyboard.press('o');
        await expect(page.locator('#ai-engine-select')).toHaveValue('off');
    });

    test('T T asks which theme; A, D or L choose it, keep it after a reload, and the toast says which', async ({ page }) => {
        await page.keyboard.press('t'); await page.keyboard.press('t');
        await expect(page.locator('#shortcut-chip')).toContainText('Dark');
        await expect(page.locator('#shortcut-chip')).toContainText('Light');
        await expect(page.locator('#theme-select')).toHaveValue('auto');   // nothing is chosen until A, D or L
        await page.keyboard.press('d');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await expect(page.locator('#theme-select')).toHaveValue('dark');
        await expect(page.locator('#shortcut-toast')).toContainText('Theme: Dark');
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await page.keyboard.press('t'); await page.keyboard.press('t'); await page.keyboard.press('l');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
        await page.keyboard.press('t'); await page.keyboard.press('t'); await page.keyboard.press('a');
        await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
        await expect(page.locator('#shortcut-toast')).toContainText('Auto');
    });

    test('T V and T Q press the Videos and QR switches', async ({ page }) => {
        const videos = await page.locator('#toggle-videos').isChecked();
        await page.keyboard.press('t'); await page.keyboard.press('v');
        expect(await page.locator('#toggle-videos').isChecked()).toBe(!videos);
        const qrs = await page.locator('#toggle-qrs').isChecked();
        await page.keyboard.press('t'); await page.keyboard.press('q');
        expect(await page.locator('#toggle-qrs').isChecked()).toBe(!qrs);
    });

    test('T R says why it cannot change while Study is on', async ({ page }) => {
        await page.keyboard.press('t'); await page.keyboard.press('s');
        await expect(page.locator('#toggle-study')).toBeChecked();
        await page.keyboard.press('t'); await page.keyboard.press('r');
        await expect(page.locator('#shortcut-toast')).toContainText('Read ticks stay on while Study is on');
        await expect(page.locator('#toggle-read-tracking')).toBeChecked();
    });
});

test.describe('languages', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => { await open(page); });

    test('T L then KN, EN or HI turns that language on or off; each code is one key in the hint', async ({ page }) => {
        await page.keyboard.press('t'); await page.keyboard.press('l');
        const chip = page.locator('#shortcut-chip');
        await expect(chip.locator('kbd')).toHaveText(['KN', 'EN', 'HI', 'Esc']);
        await page.keyboard.press('e');
        await expect(chip.locator('kbd')).toHaveText(['EN', 'Esc']);        // only the language you are typing is left
        await page.keyboard.press('n');
        await expect(page.locator('#lang-chk-en')).not.toBeChecked();
        await expect(page.locator('#shortcut-toast')).toHaveText('Kannada');
    });

    test('at least one stays on, two at most, and the toast says why', async ({ page }) => {
        const press = async keys => { for (const k of keys) await page.keyboard.press(k); };
        await press(['t', 'l', 'e', 'n']);                                    // English off: Kannada only
        await press(['t', 'l', 'k', 'n']);
        await expect(page.locator('#shortcut-toast')).toHaveText('At least one language stays on');
        await expect(page.locator('#lang-chk-kn')).toBeChecked();
        await press(['t', 'l', 'h', 'i']);
        await expect(page.locator('#shortcut-toast')).toHaveText('Kannada + Hindi');
        await press(['t', 'l', 'e', 'n']);
        await expect(page.locator('#shortcut-toast')).toHaveText('Two languages at most. Turn one off first.');
    });

    test('Esc closes the language list first, then Settings', async ({ page }) => {
        await page.keyboard.press(',');
        await page.locator('#lang-trigger').click();
        await expect(page.locator('#lang-panel')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#lang-panel')).toBeHidden();
        await expect(page.locator('#settings-menu')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#settings-menu')).toBeHidden();
    });
});

test.describe('Book view: Home and End', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('End goes to the last spread and Home back to the first', async ({ page }) => {
        await open(page);
        const left = page.locator('#book-page-num-left');
        const first = await left.textContent();
        await page.keyboard.press('End');
        await expect(left).not.toHaveText(first);
        await expect(page.locator('#book-next')).toBeDisabled();
        await page.keyboard.press('Home');
        await expect(left).toHaveText(first);
    });
});

test.describe('Scroll view: J, K and R', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => {
        await open(page, { view: 'scroll' });
        await page.keyboard.press('t'); await page.keyboard.press('r');          // read ticks on
        await expect(page.locator('#toggle-read-tracking')).toBeChecked();
    });
    const current = page => page.locator('#scroll-container .block-row.kb-current');

    test('they do nothing in Book view', async ({ page }) => {
        await page.keyboard.press('g'); await page.keyboard.press('b');
        await page.keyboard.press('j');
        await expect(page.locator('.kb-current')).toHaveCount(0);
    });

    test('J jumps to the next card and puts it just under the header; K comes back', async ({ page }) => {
        await page.keyboard.press('j');
        await expect(current(page)).toHaveCount(1);
        const header = await page.locator('.app-header').boundingBox();
        const box = await current(page).boundingBox();
        expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 2);
        expect(box.y).toBeLessThan(header.y + header.height + 60);
        const firstId = await current(page).getAttribute('id');
        await page.keyboard.press('j');
        const secondId = await current(page).getAttribute('id');
        expect(secondId).not.toBe(firstId);
        await page.keyboard.press('k');
        await expect(current(page)).toHaveAttribute('id', firstId);
    });

    test('R marks the current card read and unread, and says which', async ({ page }) => {
        await page.keyboard.press('j');
        const row = current(page);
        await page.keyboard.press('r');
        await expect(row.locator('.read-tick')).toHaveClass(READ);
        await expect(page.locator('#shortcut-toast')).toContainText('Marked read');
        await page.keyboard.press('r');
        await expect(row.locator('.read-tick')).not.toHaveClass(READ);
        await expect(page.locator('#shortcut-toast')).toContainText('Marked unread');
    });

    test('the marker follows the arrow keys, and goes away when the mouse is used', async ({ page }) => {
        await page.keyboard.press('j');
        const before = await current(page).getAttribute('id');
        for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowDown');
        await expect.poll(async () => current(page).getAttribute('id')).not.toBe(before);
        await page.mouse.move(400, 300);
        await page.mouse.move(520, 380);
        await expect(page.locator('.kb-current')).toHaveCount(0);
    });

    test('with the keys switched off in Settings they do nothing', async ({ page }) => {
        await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('settings') || '{}'); s.keyboardShortcuts = false; localStorage.setItem('settings', JSON.stringify(s)); });
        await page.reload();
        await page.keyboard.press('j');
        await expect(page.locator('.kb-current')).toHaveCount(0);
    });
});

test.describe('the Settings switch', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test.beforeEach(async ({ page }) => { await open(page); });

    test('turning it off stops the single keys, takes the keys out of the tooltips, and it stays off after a reload', async ({ page }) => {
        await page.locator('#settings-btn').click();
        await page.locator('label.switch:has(#toggle-shortcuts)').click();
        await expect(page.locator('#toggle-shortcuts')).not.toBeChecked();
        await page.locator('#settings-btn').click();
        await page.keyboard.press('/');
        await expect(page.locator('#search-bar')).not.toBeFocused();
        await expect(page.locator('#settings-btn')).toHaveAttribute('title', 'Settings');
        await page.reload();
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await page.keyboard.press('f');
        await expect(page.locator('.app-header')).toBeVisible();
        await expect(page.locator('#settings-btn')).toHaveAttribute('title', 'Settings');
    });

    test('the book zoom keys + - 0 follow the switch too', async ({ page }) => {
        await page.keyboard.press('+');
        const zoomed = await page.evaluate(() => localStorage.getItem('bookZoom'));
        expect(zoomed).not.toBeNull();
        await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('settings') || '{}'); s.keyboardShortcuts = false; localStorage.setItem('settings', JSON.stringify(s)); localStorage.removeItem('bookZoom'); });
        await page.keyboard.press('+');
        expect(await page.evaluate(() => localStorage.getItem('bookZoom'))).toBeNull();
    });
});

test.describe('the Study answer box', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('Ctrl+Enter presses the main button: Show, then I got it', async ({ page }) => {
        await page.route('**/study-config.json', route => route.fulfill({ path: STUDY_CONFIG }));
        await page.addInitScript(ids => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify(ids)); sessionStorage.setItem('seededRead', '1'); } }, [lokaNote.id]);
        await open(page, { view: 'scroll', data: STUDY_DATA });
        await page.keyboard.press('t'); await page.keyboard.press('s');
        await expect(page.locator('#study-btn')).toBeVisible();
        await page.locator(`#${devaBlock.id} .read-tick`).scrollIntoViewIfNeeded();
        await page.locator(`#${devaBlock.id} .read-tick`).click();
        await expect(page.locator('#study-nudge')).toBeVisible();
        await page.keyboard.press('s');
        await expect(page.locator('#study-drawer')).toBeVisible();
        const box = page.locator('#study-body .study-answer').first();
        await box.focus();
        await page.keyboard.type('they differ');
        await expect(box).toHaveValue('they differ');                       // the letters were typed, not taken as shortcuts
        await page.keyboard.press('Control+Enter');
        await expect(page.locator('#study-body .ai-passage').first()).toBeVisible();   // "Show what the FAQs say"
        await box.focus();
        await page.keyboard.press('Control+Enter');
        await expect(page.locator('#study-body .ai-passage')).toHaveCount(0);           // "I got it": this question is done (a next one, if any, starts closed)
    });

    test('Esc in the box leaves the box first (the panel stays), then closes the panel', async ({ page }) => {
        await page.route('**/study-config.json', route => route.fulfill({ path: STUDY_CONFIG }));
        await page.addInitScript(ids => { if (!sessionStorage.getItem('seededRead')) { localStorage.setItem('readBlocks', JSON.stringify(ids)); sessionStorage.setItem('seededRead', '1'); } }, [lokaNote.id]);
        await open(page, { view: 'scroll', data: STUDY_DATA });
        await page.keyboard.press('t'); await page.keyboard.press('s');
        await page.locator(`#${devaBlock.id} .read-tick`).scrollIntoViewIfNeeded();
        await page.locator(`#${devaBlock.id} .read-tick`).click();
        await expect(page.locator('#study-nudge')).toBeVisible();
        await page.keyboard.press('s');
        await expect(page.locator('#study-drawer')).toBeVisible();
        const box = page.locator('#study-body .study-answer').first();
        await expect(box).toBeVisible();
        await box.focus();
        await page.keyboard.press('Escape');
        await expect(box).not.toBeFocused();
        await expect(page.locator('#study-drawer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#study-drawer')).toBeHidden();
    });
});

for (const width of [1280, 390]) {
    test.describe(`the "?" list at ${width} px`, () => {
        test.use({ viewport: { width, height: 900 } });

        test(`looks the same (shortcuts-help-book-${width}.png) and fits the window`, async ({ page }) => {
            await open(page);
            // Wide windows use the key; a phone has no keyboard, so it gets there from the link in Settings.
            if (width > 700) await page.keyboard.press('?');
            else { await page.locator('#settings-btn').click(); await page.locator('#shortcuts-help-btn').click(); }
            const dialog = page.locator('#shortcuts-help');
            await expect(dialog).toBeVisible();
            const box = await dialog.boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(box.y + box.height).toBeLessThanOrEqual(900);
            // On a short window the list scrolls INSIDE the dialog, and a screenshot of the dialog only shows what is visible there
            // (it used to stop at "First or last page"). For the picture, make the window tall enough that nothing is cut off, and
            // fail loudly if the list ever outgrows even that, instead of quietly saving half of it.
            await page.setViewportSize({ width, height: 2800 });
            const hidden = await dialog.locator('.sc-body').evaluate(el => el.scrollHeight - el.clientHeight);
            expect(hidden, 'the whole list must be visible in the screenshot').toBeLessThanOrEqual(0);
            await expect(dialog).toHaveScreenshot(`shortcuts-help-book-${width}.png`, SHOT);
        });
    });
}

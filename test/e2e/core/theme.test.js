const { test, expect } = require('@playwright/test');
const path = require('path');

// Colour theme (Auto / Light / Dark) and reduced motion. The colours are tokens in core/tokens.css; here we check
// what the reader actually gets: the device default, the Settings choice overriding it, the choice surviving a
// reload without a white flash, print staying light, and motion switching off.

const LIGHT_PAGE = 'rgb(244, 247, 246)';   // --page, light
const DARK_PAGE = 'rgb(18, 20, 19)';        // --page, dark

const bodyBg = page => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const luminance = css => {
    const [r, g, b] = css.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

async function open(page, { theme, scheme = 'light', reducedMotion = 'no-preference' } = {}) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion });
    await page.route('**/data.json', route => route.fulfill({ path: path.join(__dirname, '..', '..', 'data.json') }));
    if (theme) await page.addInitScript(t => { if (!localStorage.getItem('settings')) localStorage.setItem('settings', JSON.stringify({ theme: t })); }, theme);
    await page.goto('/');
}

test.describe('Theme: choosing it', () => {
    test('Auto follows the device: dark device is dark, light device is light', async ({ page }) => {
        await open(page, { scheme: 'dark' });
        expect(await bodyBg(page)).toBe(DARK_PAGE);
        await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);

        await page.emulateMedia({ colorScheme: 'light' });   // the device switches live, no reload
        expect(await bodyBg(page)).toBe(LIGHT_PAGE);
    });

    test('a saved Light choice stays light on a dark device', async ({ page }) => {
        await open(page, { theme: 'light', scheme: 'dark' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
        expect(await bodyBg(page)).toBe(LIGHT_PAGE);
    });

    test('a saved Dark choice stays dark on a light device, and the browser bar colour follows', async ({ page }) => {
        await open(page, { theme: 'dark', scheme: 'light' });
        expect(await bodyBg(page)).toBe(DARK_PAGE);
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#1c1f1e');
    });

    test('the Home settings row switches the theme, and it is still there after a reload', async ({ page }) => {
        await open(page, { scheme: 'light' });
        const row = page.locator('.set-row:has(#home-theme-select)');
        await expect(row.locator('.seg button')).toHaveText(['Auto', 'Light', 'Dark']);

        await row.locator('.seg button[data-value="dark"]').click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        expect(await bodyBg(page)).toBe(DARK_PAGE);

        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        expect(await bodyBg(page)).toBe(DARK_PAGE);
        await expect(page.locator('.set-row:has(#home-theme-select) .seg button[aria-checked="true"]')).toHaveText('Dark');

        await page.locator('.set-row:has(#home-theme-select) .seg button[data-value="auto"]').click();
        await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
        expect(await bodyBg(page)).toBe(LIGHT_PAGE);
    });

    test('the saved choice is applied before the first paint (no white flash)', async ({ page }) => {
        await page.emulateMedia({ colorScheme: 'light' });
        await page.addInitScript(() => localStorage.setItem('settings', JSON.stringify({ theme: 'dark' })));
        await page.route('**/data.json', route => route.fulfill({ path: path.join(__dirname, '..', '..', 'data.json') }));
        // Watch the attribute from the first moment the document exists, before app.js (a module) has run.
        await page.addInitScript(() => {
            window.__firstTheme = 'unset';
            document.addEventListener('readystatechange', () => {
                if (window.__firstTheme === 'unset') window.__firstTheme = document.documentElement.getAttribute('data-theme');
            });
        });
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        expect(await page.evaluate(() => window.__firstTheme)).toBe('dark');
    });
});

test.describe('Theme: dark is readable and light is untouched', () => {
    test('scroll view in dark: cards are dark with readable text; the question/answer bars stay coloured', async ({ page }) => {
        await open(page, { theme: 'dark' });
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        const card = page.locator('#scroll-container .card.question').first();
        await expect(card).toBeVisible();
        const { bg, fg, bar } = await card.evaluate(el => {
            const cs = getComputedStyle(el);
            const text = el.querySelector('p, .col-kn, .col-en') || el;
            return { bg: cs.backgroundColor, fg: getComputedStyle(text).color, bar: cs.borderLeftColor };
        });
        expect(luminance(bg)).toBeLessThan(0.1);
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
        expect(bar).toBe('rgb(239, 83, 80)');   // --bar-q, dark
    });

    test('book view in dark: the page is dark paper and its text is readable', async ({ page }) => {
        await open(page, { theme: 'dark' });
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        const card = page.locator('#book-columns .book-card').first();
        await expect(card).toBeVisible();
        const { fg, pageBg } = await page.evaluate(() => {
            const pg = document.querySelector('.book-page, .book-shell') || document.body;
            const t = document.querySelector('#book-columns .book-card p, #book-columns .book-card');
            return { fg: getComputedStyle(t).color, pageBg: getComputedStyle(pg).backgroundColor };
        });
        expect(pageBg).not.toBe('rgb(251, 246, 236)');       // not the light paper
        expect(contrast(fg, pageBg === 'rgba(0, 0, 0, 0)' ? 'rgb(33, 27, 20)' : pageBg)).toBeGreaterThanOrEqual(4.5);
    });

    test('light is exactly what it was: the page, header and a question bar', async ({ page }) => {
        await open(page, { theme: 'light' });
        expect(await bodyBg(page)).toBe(LIGHT_PAGE);
        expect(await page.locator('.app-header').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        const bar = await page.locator('#scroll-container .card.question').first().evaluate(el => getComputedStyle(el).borderLeftColor);
        expect(bar).toBe('rgb(211, 47, 47)');
    });

    test('print is always light, even when Dark is chosen', async ({ page }) => {
        await open(page, { theme: 'dark', scheme: 'dark' });
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        await expect(page.locator('#scroll-container .card').first()).toBeVisible();
        await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
        expect(luminance(await bodyBg(page))).toBeGreaterThan(0.85);
        const card = await page.locator('#scroll-container .card.question').first().evaluate(el => getComputedStyle(el).backgroundColor);
        expect(luminance(card)).toBeGreaterThan(0.8);
        const ink = await page.locator('#scroll-container .card.question').first().evaluate(el => getComputedStyle(el.querySelector('p') || el).color);
        expect(luminance(ink)).toBeLessThan(0.2);
    });
});

test.describe('Reduced motion', () => {
    test('the Book page-turn and hover fades are instant when the device asks for less motion', async ({ page }) => {
        await open(page, { theme: 'light', reducedMotion: 'reduce' });
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
        const dur = await page.locator('#book-columns').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
        expect(dur).toBeLessThan(0.001);
    });

    test('the same page-turn still animates when motion is allowed', async ({ page }) => {
        await open(page, { theme: 'light', reducedMotion: 'no-preference' });
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
        const dur = await page.locator('#book-columns').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration));
        expect(dur).toBeCloseTo(0.4, 2);
    });

    test('scrolling to a referenced block jumps instead of gliding, and still highlights it', async ({ page }) => {
        await open(page, { theme: 'light', reducedMotion: 'reduce' });
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        await expect(page.locator('#scroll-container .card').first()).toBeVisible();
        const result = await page.evaluate(async () => {
            const { jumpToReference } = await import('/src/views/scroll/scroll-view.js');
            const rows = [...document.querySelectorAll('#scroll-container .block-row[id]')];
            const target = rows[rows.length - 1];
            let behavior = null;
            const orig = target.scrollIntoView.bind(target);
            target.scrollIntoView = opts => { behavior = opts.behavior; return orig(opts); };
            jumpToReference(target.id);
            await new Promise(r => setTimeout(r, 100));   // let the (near-zero) transition settle
            const cs = getComputedStyle(target);
            return { behavior, highlighted: target.classList.contains('jump-highlight'), animation: cs.animationName, bg: cs.backgroundColor };
        });
        expect(result.behavior).toBe('auto');
        expect(result.highlighted).toBe(true);
        expect(result.animation).toBe('none');
        expect(result.bg).toBe('rgb(255, 240, 166)');   // --mark, held as a plain highlight
    });
});

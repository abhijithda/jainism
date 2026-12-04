const { test, expect } = require('@playwright/test');
const path = require('path');
const { plainPhotoInsert } = require('../test-utils');

// Regression coverage for a real bug: .col-media's visibility used to be
// gated entirely on the Videos/QR toggles, so any photo (standalone item,
// media-only block inside an answer, or a photo sitting alongside a video)
// would vanish whenever both toggles were off. The 'has-images' class
// (see script.js/style.css) decouples photos from that gating — these
// tests assert the actual rendered behavior, independent of the CSS
// implementation detail, so a future specificity regression would be
// caught here even if the has-images unit tests in script.test.js pass.
test.describe('Media Visibility - Images independent of Video/QR toggles', () => {

    test.beforeEach(async ({ page }) => {
        await page.route('**/data.json', route => {
            route.fulfill({
                path: path.join(__dirname, '..', '..', 'data.json')
            });
        });

        await page.goto('/');
        // The app lands on the Home page first — switch to scroll
        // view explicitly before waiting on .card, since these tests are
        // scroll-view-specific.
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        await expect(page.locator('.card').first()).toBeVisible();

        await page.locator('#settings-btn').click();
        await expect(page.locator('#toggle-videos')).toBeVisible();
    });

    test('a standalone photo item stays visible when both toggles are off', async ({ page }) => {
        // Isolated fixture, not the shared small one — the shared fixture's
        // only standalone-image item is the cover (ins_001, hideId: true),
        // which deliberately renders with no findable DOM id at all; this
        // test needs a plain, referenceable standalone photo instead.
        await page.route('**/data.json', route => route.fulfill({
            json: [plainPhotoInsert('i_001')],
        }));
        await page.reload();
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        await expect(page.locator('.card').first()).toBeVisible();
        await page.locator('#settings-btn').click();
        await expect(page.locator('#toggle-videos')).toBeVisible();

        // Videos and QR are both ON by default — turn both off.
        await page.locator('#toggle-videos').uncheck();
        await page.locator('#toggle-qrs').uncheck();
        await page.waitForTimeout(300);

        await expect(page.locator('#i_001_b_1 .image-card img')).toBeVisible();
    });

    test('a media-only photo block inside a text-heavy answer stays visible when both toggles are off', async ({ page }) => {
        await page.locator('#toggle-videos').uncheck();
        await page.locator('#toggle-qrs').uncheck();
        await page.waitForTimeout(300);

        // a_002_b_4: content-less image block inside the a_002 answer item
        // — matches the real-world "I-13.5" case (photo inside an answer,
        // not a standalone item).
        await expect(page.locator('#a_002_b_4 .image-card img')).toBeVisible();
    });

    test('a photo stays visible (and its sibling video stays hidden) when both toggles are off', async ({ page }) => {
        await page.locator('#toggle-videos').uncheck();
        await page.locator('#toggle-qrs').uncheck();
        await page.waitForTimeout(300);

        // a_004_b_1: mixed-media block — both a video and an image together
        // ("video explains, photo shows something related"). The photo
        // must stay visible; the video must still respect its own toggle.
        const block = page.locator('#a_004_b_1');
        await expect(block.locator('.image-card img')).toBeVisible();
        await expect(block.locator('.video-card')).toBeHidden();
    });

    test('the video becomes visible again when the Videos toggle is re-enabled, alongside the still-visible photo', async ({ page }) => {
        await page.locator('#toggle-videos').uncheck();
        await page.waitForTimeout(300);
        await page.locator('#toggle-videos').check();
        await page.waitForTimeout(300);

        const block = page.locator('#a_004_b_1');
        await expect(block.locator('.image-card img')).toBeVisible();
        await expect(block.locator('.video-card')).toBeVisible();
    });
});

// A standalone photo (image + caption, no block.content) sits centred in the
// card, with its captions centred under it, and the small id label above it
// (the id is no longer a column beside the block). See "Standalone photos" in
// scroll-view.css.
test.describe('Media Layout - standalone photo alignment (screen)', () => {

    test.beforeEach(async ({ page }) => {
        await page.route('**/data.json', route => route.fulfill({
            json: [plainPhotoInsert('i_001')],
        }));
        await page.goto('/');
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        await expect(page.locator('.card').first()).toBeVisible();
    });

    test('the id label sits just above the photo, not beside it and not far above it', async ({ page }) => {
        const idBox = await page.locator('#i_001_b_1 .block-id').boundingBox();
        const imgBox = await page.locator('#i_001_b_1 .image-card img').boundingBox();
        expect(imgBox.y).toBeGreaterThanOrEqual(idBox.y + idBox.height - 1);
        expect(imgBox.y).toBeLessThan(idBox.y + idBox.height + 40);
    });

    test('the photo is centred in its column, even when narrower than the column', async ({ page }) => {
        const colBox = await page.locator('#i_001_b_1 .col-media').boundingBox();
        const imgBox = await page.locator('#i_001_b_1 .image-card img').boundingBox();
        const colMid = colBox.x + colBox.width / 2;
        const imgMid = imgBox.x + imgBox.width / 2;
        expect(Math.abs(imgMid - colMid)).toBeLessThanOrEqual(1);
    });

    test('the captions are centred under the photo', async ({ page }) => {
        const align = await page.locator('#i_001_b_1 .image-caption').first()
            .evaluate(el => getComputedStyle(el).textAlign);
        expect(align).toBe('center');
    });

    test('the photo stays inside its card and within the 80vh height cap', async ({ page }) => {
        const cardBox = await page.locator('#i_001').boundingBox();
        const imgBox = await page.locator('#i_001_b_1 .image-card img').boundingBox();
        const vh = page.viewportSize().height;
        expect(imgBox.x + imgBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
        expect(imgBox.height).toBeLessThanOrEqual(vh * 0.8 + 1);
    });

    test('the captions stay inside the image card and do not overflow onto the next block', async ({ page }) => {
        const cardBox = await page.locator('#i_001_b_1 .image-card').boundingBox();
        const captions = page.locator('#i_001_b_1 .image-caption');
        const n = await captions.count();
        expect(n).toBeGreaterThan(0);
        for (let i = 0; i < n; i++) {
            const c = await captions.nth(i).boundingBox();
            expect(c.y + c.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
        }
    });
});

test.describe('Media Layout - video play badge (scroll)', () => {

    test('a video thumbnail carries a small play badge in its bottom-left corner', async ({ page }) => {
        await page.route('**/data.json', route => {
            route.fulfill({ path: path.join(__dirname, '..', '..', 'data.json') });
        });
        await page.goto('/');
        await page.locator('.view-toggle-btn[data-view="scroll"]').click();
        const link = page.locator('.video-card a').first();
        await expect(link).toBeVisible();

        const badge = await link.evaluate(a => {
            const s = getComputedStyle(a, '::after');
            return { content: s.content, position: s.position, left: s.left, bottom: s.bottom };
        });
        expect(badge.content).toContain('▶');
        expect(badge.position).toBe('absolute');
        expect(parseFloat(badge.left)).toBeGreaterThanOrEqual(0);
        expect(parseFloat(badge.bottom)).toBeGreaterThanOrEqual(0);
    });
});

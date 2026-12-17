const { test, expect } = require('@playwright/test');

// The "Choose a local model" dialog (Settings > AI assistant > On this device > Choose model…), as a reader sees it.
// The unit tests (src/ai/ai-config.test.js) check the text, tags and buttons in jsdom; they can't see layout, which is
// what these screenshots are for: the chosen card has a frame and holds its own settings, the sizes sit under
// "Run a model in this browser", and nothing overflows on a phone.
//
// The page's state is built with REAL browser objects but no real model: a few small files put in the Cache API under
// the addresses the page looks for, and a folder in the origin-private file system (the same folder-handle interface
// showDirectoryPicker returns, but reachable without a picker dialog) remembered through the real IndexedDB code.
// The first run writes the baseline images: npm run test:update-snapshots (or the Update Playwright Snapshots workflow).

const SIZES = ['small', 'medium', 'large'];

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('seededDialog')) {
            localStorage.setItem('settings', JSON.stringify({ aiEngine: 'local', aiLocalModel: 'small' }));
            sessionStorage.setItem('seededDialog', '1');
        }
        // Chrome and Edge on a computer have a folder picker; the test never opens it, it only has to exist.
        window.showDirectoryPicker = async () => { throw new DOMException('not used in this test', 'AbortError'); };
    });
    await page.goto('/');
    await page.evaluate(async () => {
        for (const name of await caches.keys()) if (name.startsWith('webllm/')) await caches.delete(name);
        const root = await navigator.storage.getDirectory();
        try { await root.removeEntry('saved-models', { recursive: true }); } catch (_) { /* nothing to clean up */ }
        const memory = await import('/src/ai/engines/model-folder-memory.js');
        await memory.forgetFolder();
    });
});

/** Puts a complete (tiny) copy of these sizes in the browser's cache, under the addresses the page looks for. */
async function putInBrowser(page, sizes) {
    await page.evaluate(async sizes => {
        const m = await import('/src/ai/engines/model-files.js');
        const { LOCAL_TIERS } = await import('/src/ai/config.js');
        for (const size of sizes) {
            const base = m.locations({ model: m.MODEL_HOST + LOCAL_TIERS[size].model, model_lib: '' }).modelUrl;
            const put = async (scope, url, body) => (await caches.open(m.SCOPES[scope])).put(new Request(url), new Response(body));
            await put('config', base + 'mlc-chat-config.json', '{}');
            await put('model', base + 'ndarray-cache.json', JSON.stringify({ records: [{ dataPath: 'params_shard_0.bin', nbytes: 3 }] }));
            await put('model', base + 'params_shard_0.bin', new Uint8Array([1, 2, 3]));
        }
    }, sizes);
}

/** Saves these sizes (already in the cache) into a folder called "saved-models" and remembers it as the download folder. */
async function chooseFolderHolding(page, sizes) {
    await putInBrowser(page, sizes);
    await page.evaluate(async sizes => {
        const m = await import('/src/ai/engines/model-files.js');
        const memory = await import('/src/ai/engines/model-folder-memory.js');
        const { LOCAL_TIERS } = await import('/src/ai/config.js');
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('saved-models', { create: true });
        const models = sizes.map(size => ({
            modelId: LOCAL_TIERS[size].model,
            record: { model_id: LOCAL_TIERS[size].model, model: m.MODEL_HOST + LOCAL_TIERS[size].model, model_lib: '' },
        }));
        await m.saveModelsToFolder({ models, dir, caches });
        await memory.rememberFolder(dir);
    }, sizes);
}

async function clearBrowserCache(page) {
    await page.evaluate(async () => { for (const name of await caches.keys()) if (name.startsWith('webllm/')) await caches.delete(name); });
}

async function openDialog(page) {
    await page.locator('#settings-btn').click();
    await page.locator('#ai-config-btn').click();
    const dialog = page.locator('.ai-config');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#ai-config-title')).toHaveText('Choose a local model');
    return dialog;
}

const tags = (page, size) => page.locator(`#ai-tier-status-${size} .ai-config-tag`).allTextContents();

test.describe('Choose a local model dialog', () => {
    test('the chosen card is framed and holds the sizes and folder; the other card shows only its title', async ({ page }) => {
        await openDialog(page);
        const cards = page.locator('.ai-config-option');
        await expect(cards).toHaveCount(2);
        await expect(cards.nth(0).locator('label').first()).toContainText('Run a model in this browser');
        await expect(cards.nth(1).locator('label').first()).toContainText('Connect to a model server on this computer');

        // Everything about sizes and folders is inside the first card, none of it in the second.
        await expect(cards.nth(0).locator('.ai-config-size')).toHaveCount(3);
        await expect(cards.nth(0).locator('#ai-config-folder-note')).toBeVisible();
        await expect(cards.nth(1).locator('.ai-config-size')).toHaveCount(0);
        await expect(page.locator('#ai-config-server')).toBeHidden();

        // The chosen card has its own frame colour; the other one does not.
        const frame = i => cards.nth(i).evaluate(el => getComputedStyle(el).borderTopColor);
        expect(await frame(0)).not.toBe(await frame(1));
    });

    test('Run in this browser, a folder remembered: Medium is in the folder but not in the browser', async ({ page }) => {
        await chooseFolderHolding(page, ['medium']);
        await clearBrowserCache(page);
        await putInBrowser(page, ['small']);
        const dialog = await openDialog(page);
        await page.locator('#ai-tier-medium').check();

        await expect(page.locator('#ai-config-folder-name')).toHaveText('saved-models');
        await expect.poll(() => tags(page, 'small')).toEqual(['In browser']);
        await expect.poll(() => tags(page, 'medium')).toEqual(['Not in browser', 'In folder']);
        await expect.poll(() => tags(page, 'large')).toEqual(['Not downloaded']);
        await expect(page.locator('#ai-config-load-now')).toHaveText('Load Medium now');
        await expect(page.locator('#ai-config-download-now')).toBeHidden();
        await expect(page.locator('#ai-config-save-folder')).toBeHidden();

        await expect(dialog).toHaveScreenshot('model-dialog-browser-folder-medium.png', { timeout: 20000 });
    });

    test('Run in this browser, no folder yet: Small is in the browser and can be saved', async ({ page }) => {
        await putInBrowser(page, ['small']);
        const dialog = await openDialog(page);

        await expect(page.locator('#ai-config-folder-name')).toHaveText('No download folder chosen');
        await expect(page.locator('#ai-config-choose-folder')).toHaveText('Choose folder…');
        await expect.poll(() => tags(page, 'small')).toEqual(['In browser']);
        await expect(page.locator('#ai-config-save-folder')).toHaveText('Save Small to folder');
        await expect(page.locator('#ai-config-load-now')).toBeHidden();
        await expect(page.locator('#ai-config-forget-folder')).toBeHidden();

        await expect(dialog).toHaveScreenshot('model-dialog-browser-no-folder.png', { timeout: 20000 });
    });

    test('Connect to a model server: that card is framed and shows the address and model fields', async ({ page }) => {
        const dialog = await openDialog(page);
        await page.locator('label[for="ai-lsource-server"]').click();

        await expect(page.locator('#ai-config-server')).toBeVisible();
        await expect(page.locator('#ai-config-browser')).toBeHidden();
        await expect(page.locator('.ai-config-option').nth(1).locator('#ai-config-server')).toBeVisible();   // inside its own card
        await expect(dialog).toHaveScreenshot('model-dialog-server.png', { timeout: 20000 });
    });

    test.describe('on a phone', () => {
        test.use({ viewport: { width: 390, height: 844 } });

        test('nothing overflows sideways and the sizes still sit inside the chosen card', async ({ page }) => {
            await chooseFolderHolding(page, ['medium']);
            await clearBrowserCache(page);
            await putInBrowser(page, ['small']);
            const dialog = await openDialog(page);
            await page.locator('#ai-tier-medium').check();
            await expect.poll(() => tags(page, 'medium')).toEqual(['Not in browser', 'In folder']);

            const overflow = await dialog.evaluate(el => el.scrollWidth - el.clientWidth);
            expect(overflow).toBeLessThanOrEqual(0);
            await expect(page.locator('.ai-config-option').nth(0).locator('.ai-config-size')).toHaveCount(3);
            await expect(dialog).toHaveScreenshot('model-dialog-phone.png', { timeout: 20000 });
        });
    });
});

// Keeps the list of sizes in one place for anyone adding a case.
test('the dialog offers the three sizes', async ({ page }) => {
    await openDialog(page);
    for (const size of SIZES) await expect(page.locator(`#ai-tier-${size}`)).toBeAttached();
});

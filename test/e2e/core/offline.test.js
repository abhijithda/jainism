const { test, expect } = require('@playwright/test');

// Offline use is opt-in (Settings -> Offline copy) and the worker is skipped
// under automation on purpose (see core/offline.js), so these tests open the
// page with ?sw=on. They use the app's real data.json and images (no
// page.route mocking: a mocked request would bypass what is being tested).

const toggleOfflineCopy = async page => {
    await page.locator('#settings-btn').click();
    await page.locator('label.switch:has(#toggle-offline)').click();
    await page.locator('#settings-btn').click();          // close the menu again
};

const savedState = page => page.evaluate(async () => ({
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
    caches: await caches.keys(),
}));

test.describe('Offline copy (opt-in service worker)', () => {
    test('by default nothing is downloaded or registered, and the status line says it is not saved', async ({ page }) => {
        await page.goto('/?sw=on');
        await expect(page.locator('#toggle-offline')).not.toBeChecked();
        await expect(page.locator('#home-offline-status')).toHaveText('Not saved. Reading needs internet.');
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'off');
        await page.waitForTimeout(1500);                  // give a worker time to appear if it wrongly would
        expect(await savedState(page)).toEqual({ registrations: 0, caches: [] });
    });

    test('the study companion\u2019s per-book config is part of the saved copy, so its Kannada topic names work offline too', async ({ page }) => {
        test.setTimeout(60000);
        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });
        // Right after the save, before any later page load could add it: it is there because the install saved it.
        const saved = await page.evaluate(async () => {
            const out = [];
            for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
            return out;
        });
        expect(saved.some(p => p.endsWith('/assets/study-config.json'))).toBe(true);
    });

    test('turning it on saves a copy, then the book still opens with no network', async ({ page, context }) => {
        test.setTimeout(60000);

        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        const status = page.locator('#home-offline-status');
        await expect(status).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        // The choice is remembered, and both copies of the switch agree
        await page.reload();
        await expect(page.locator('#toggle-offline')).toBeChecked();
        await expect(page.locator('#home-toggle-offline')).toBeChecked();
        await expect(status).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        // Everything the page loaded from this site is in the saved copy
        const notSaved = await page.evaluate(async () => {
            const saved = new Set();
            for (const name of await caches.keys()) {
                for (const req of await (await caches.open(name)).keys()) saved.add(new URL(req.url).pathname);
            }
            return performance.getEntriesByType('resource')
                .map(r => new URL(r.name))
                .filter(u => u.origin === location.origin)
                .map(u => u.pathname)
                .filter(p => !p.endsWith('/sw.js') && !p.endsWith('/favicon.ico'))
                .filter(p => !saved.has(p));
        });
        expect(notSaved).toEqual([]);

        // Offline: the page comes back from the saved copy and says so
        await context.setOffline(true);
        await page.reload();
        await expect(status).toHaveAttribute('data-state', 'offline-ready');

        // ...and the book is readable
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
        await page.locator('#book-next').click();
        await expect(page.locator('#book-columns .book-card').first()).toBeVisible();
    });

    test('turning it off removes the worker and every saved file, and nothing is saved again', async ({ page }) => {
        test.setTimeout(60000);

        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        await toggleOfflineCopy(page);
        await expect.poll(() => savedState(page), { timeout: 10000 }).toEqual({ registrations: 0, caches: [] });
        await expect(page.locator('#home-toggle-offline')).not.toBeChecked();

        // Browsing afterwards must not quietly save the book again
        await page.locator('.view-toggle-btn[data-view="book"]').click();
        await page.locator('.view-toggle-btn[data-view="continuous"]').click();
        await page.waitForTimeout(1500);
        expect(await savedState(page)).toEqual({ registrations: 0, caches: [] });
    });

    // The status line flickered between "Saving… 7/7" and "incomplete — 0 pictures
    // not saved yet" when the browser handed back a worker that was switched off, or
    // whose app files were gone: every "incomplete" made the page ask for a retry
    // that could not fix it. These guard both ways into that state.
    test('turning it off and straight back on, without reloading, still saves a copy', async ({ page }) => {
        test.setTimeout(60000);
        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        await toggleOfflineCopy(page);                    // off
        await toggleOfflineCopy(page);                    // and on again, same page
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        const saved = await page.evaluate(async () => {
            const shell = await (await caches.open('pooja-shell-v1')).keys();
            return shell.map(r => new URL(r.url).pathname);
        });
        expect(saved.some(p => p.endsWith('/index.html'))).toBe(true);
        expect(saved.some(p => p.endsWith('/data.json'))).toBe(true);
    });

    test('if the saved app files go missing it repairs itself and the status settles (no flicker)', async ({ page }) => {
        test.setTimeout(60000);
        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        // app files gone, pictures still saved: the state seen in the bug reports
        await page.evaluate(() => caches.delete('pooja-shell-v1'));

        // Record the sequence of states from the start of the next page load. Progress
        // ticks ("Saving… 3/7") keep the same state, so they don't count; a loop shows up
        // as the state going back and forth (preparing, incomplete, preparing, ...).
        await page.addInitScript(() => {
            window.__states = [];
            setInterval(() => {
                const el = document.getElementById('home-offline-status');
                if (!el) return;
                const state = el.hidden ? '-' : el.dataset.state;
                if (window.__states[window.__states.length - 1] !== state) window.__states.push(state);
            }, 20);
        });
        await page.reload();
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });
        await page.waitForTimeout(3000);                  // a loop would keep going

        const states = await page.evaluate(() => window.__states);
        expect(states[states.length - 1], `states seen: ${states.join(' > ')}`).toBe('ready');
        expect(states.length, `states seen: ${states.join(' > ')}`).toBeLessThanOrEqual(6);
        expect(states.filter(s => s === 'incomplete').length, `states seen: ${states.join(' > ')}`).toBeLessThanOrEqual(1);

        const hasIndex = await page.evaluate(async () => {
            const keys = await (await caches.open('pooja-shell-v1')).keys();
            return keys.some(r => r.url.endsWith('/index.html'));
        });
        expect(hasIndex).toBe(true);
    });

    // Video thumbnails live in the project (images/thumbs/<videoId>.jpg). They are saved
    // best effort and are not counted: a video without one (new, or YouTube has none)
    // shows the plain "Video" tile, and that must never make the copy "incomplete".
    test('saves the video thumbnails the project has, and a missing one does not make the copy incomplete', async ({ page, context }) => {
        test.setTimeout(60000);
        await page.goto('/?sw=on');
        await toggleOfflineCopy(page);
        await expect(page.locator('#home-offline-status')).toHaveAttribute('data-state', 'ready', { timeout: 30000 });

        // Which thumbnails does the project actually have?
        const ids = await page.evaluate(async () => {
            const data = await (await fetch('assets/data.json')).json();
            const found = new Set();
            for (const item of data) for (const b of item.blocks || []) for (const v of b.videos || []) if (v.youtubeId) found.add(v.youtubeId);
            return [...found];
        });
        const have = [];
        for (const id of ids) {
            const res = await page.request.get(`assets/images/thumbs/${id}.jpg`);
            if (res.ok()) have.push(id);
        }
        test.skip(have.length === 0, 'no thumbnails in the project yet (run npm run thumbs)');

        // Every one of them is in the saved copy already, before any video card was shown
        const missing = await page.evaluate(async ids => {
            const keys = (await (await caches.open('pooja-images-v1')).keys()).map(r => new URL(r.url).pathname);
            return ids.filter(id => !keys.some(k => k.endsWith(`/assets/images/thumbs/${id}.jpg`)));
        }, have);
        expect(missing).toEqual([]);

        // ...and with no network the cards still show their saved thumbnails
        await context.setOffline(true);
        await page.reload();
        await page.locator('.view-toggle-btn[data-view="continuous"]').click();
        await expect(page.locator('#continuous-container .card').first()).toBeVisible();
        await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.video-card img')]
            .filter(i => i.getAttribute('src').startsWith('assets/images/thumbs/') && i.naturalWidth > 0).length)).toBeGreaterThan(0);
        // none of them is left as a broken-image box: each is either a picture or the plain tile
        const broken = await page.evaluate(() => [...document.querySelectorAll('.video-card')]
            .filter(c => !c.classList.contains('thumb-failed') && c.querySelector('img').naturalWidth === 0).length);
        expect(broken).toBe(0);
    });

    test('is not registered when the page is opened by automation without ?sw=on', async ({ page }) => {
        await page.goto('/');
        const count = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
        expect(count).toBe(0);
    });
});

/** @jest-environment node */
// sw.test.js — The offline service worker, loaded for real (sw.js) with small fakes for what a browser gives it
// (`self`, `caches`, `fetch`). Covers: what install saves, that a half-saved app never becomes active, cleanup of old
// copies, and how requests are answered online, offline and on a slow connection.

const SCOPE = 'https://reader.test/jainism/';
const at = path => new URL(path, SCOPE).href;

// A site as the worker would crawl it: index.html -> app.js -> a module, a stylesheet with a font, the data file.
const SITE = {
    'index.html': '<link rel="stylesheet" href="src/a.css"><script type="module" src="src/app.js"></script><img src="assets/images/logo.png">',
    'src/app.js': "import { x } from './mod.js';\nexport * from './more.js';\nconst lazy = () => import('./lazy.js');",
    'src/mod.js': "import './side.js'; // nothing else",
    'src/more.js': 'export const m = 1;',
    'src/lazy.js': 'export const l = 1;',
    'src/side.js': 'export const s = 1;',
    'src/a.css': "@import 'b.css'; .x { background: url(font.woff2); } .y { background: url(\"https://cdn.other/x.png\"); }",
    'src/b.css': '.b {}',
    'src/font.woff2': 'FONT',
    'assets/data.json': JSON.stringify([{ blocks: [
        { images: [{ src: 'one.jpg' }, { src: 'https://remote/x.jpg' }, null], videos: [{ youtubeId: 'abcdefghijk' }, { youtubeId: 'bad' }] },
        { images: [{ src: 'one.jpg' }, { src: 'two.jpg' }] },
    ] }]),
    'assets/study-config.json': '{}',
    'assets/images/one.jpg': 'I1',
    'assets/images/two.jpg': 'I2',
    'assets/images/thumbs/abcdefghijk.jpg': 'T1',
};

function makeCaches() {
    const stores = new Map();
    const open = async name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const s = stores.get(name);
        return {
            match: async url => (s.has(url) ? s.get(url).clone() : undefined),
            put: async (url, res) => { s.set(url, res); },
        };
    };
    return {
        stores, open,
        has: async name => stores.has(name),
        keys: async () => [...stores.keys()],
        delete: async name => stores.delete(name),
    };
}

const basic = (body, status = 200) => {
    const res = new Response(body, { status });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
};

/** Loads a fresh copy of sw.js and returns handles to fire its events. */
function loadWorker({ files = SITE, fetchImpl } = {}) {
    jest.resetModules();
    const listeners = {};
    const clients = [{ postMessage: jest.fn() }];
    global.self = {
        registration: { scope: SCOPE, unregister: jest.fn(async () => true) },
        addEventListener: (type, fn) => { listeners[type] = fn; },
        skipWaiting: jest.fn(async () => {}),
        clients: { claim: jest.fn(async () => {}), matchAll: async () => clients },
    };
    global.caches = makeCaches();
    const requested = [];
    global.fetch = jest.fn(async (href, opts) => {
        requested.push(href);
        if (fetchImpl) return fetchImpl(href, opts);
        const key = href.replace(SCOPE, '');
        return key in files ? basic(files[key]) : basic('nope', 404);
    });
    require('./sw.js');

    const fire = async (type, event = {}) => {
        const pending = [];
        event.waitUntil = p => pending.push(p);
        listeners[type](event);
        await Promise.all(pending);
        return event;
    };
    const request = (path, { method = 'GET', destination = '', mode = 'cors' } = {}) => ({ url: at(path), method, destination, mode });
    const respond = async req => {
        const event = { request: req, waitUntil: jest.fn(), respondWith: jest.fn() };
        listeners.fetch(event);
        return event.respondWith.mock.calls.length ? event.respondWith.mock.calls[0][0] : null;
    };
    return { listeners, clients, requested, fire, respond, request, caches: global.caches };
}

afterEach(() => { delete global.self; delete global.caches; delete global.fetch; jest.useRealTimers(); });

describe('install', () => {
    test('saves the page and everything it needs: scripts, imports of imports, stylesheets, fonts, data', async () => {
        const w = loadWorker();
        await w.fire('install');
        const saved = [...w.caches.stores.get('pooja-shell-v1').keys()].map(k => k.replace(SCOPE, ''));
        expect(saved).toEqual(expect.arrayContaining([
            'index.html', 'src/app.js', 'src/mod.js', 'src/more.js', 'src/lazy.js', 'src/side.js',
            'src/a.css', 'src/b.css', 'src/font.woff2', 'assets/data.json', 'assets/study-config.json', '',
        ]));
        expect(global.self.skipWaiting).toHaveBeenCalled();
    });

    test('leaves pictures and other sites alone (they are saved separately, or not at all)', async () => {
        const w = loadWorker();
        await w.fire('install');
        expect(w.requested.some(u => u.includes('logo.png'))).toBe(false);
        expect(w.requested.some(u => u.includes('cdn.other'))).toBe(false);
    });

    test('the page opened at the folder URL is the same saved page as index.html', async () => {
        const w = loadWorker();
        await w.fire('install');
        const shell = await w.caches.open('pooja-shell-v1');
        expect(await (await shell.match(SCOPE)).text()).toBe(SITE['index.html']);
    });

    test('a missing file stops the install, so a half-saved app never becomes the active one', async () => {
        const broken = loadWorker({ fetchImpl: async href => (href.endsWith('side.js') ? basic('gone', 404) : basic(SITE[href.replace(SCOPE, '')] ?? '')) });
        await expect(broken.fire('install')).rejects.toThrow(/side\.js: HTTP 404/);
        expect(global.self.skipWaiting).not.toHaveBeenCalled();
    });

    test('the optional config files may be missing or unreachable without stopping the install', async () => {
        const { 'assets/study-config.json': _gone, ...withoutStudy } = SITE;
        const w = loadWorker({ files: withoutStudy });
        await expect(w.fire('install')).resolves.toBeDefined();

        const flaky = loadWorker({ fetchImpl: async href => {
            if (href.includes('-config.json')) throw new Error('offline');
            return basic(SITE[href.replace(SCOPE, '')] ?? '');
        } });
        await expect(flaky.fire('install')).resolves.toBeDefined();
    });
});

describe('activate', () => {
    test('forgets copies from older versions, keeps the current ones and anything not its own', async () => {
        const w = loadWorker();
        for (const name of ['pooja-shell-v0', 'pooja-images-v0', 'pooja-shell-v1', 'pooja-images-v1', 'someone-elses']) await w.caches.open(name);
        await w.fire('activate');
        expect(await w.caches.keys()).toEqual(expect.arrayContaining(['pooja-shell-v1', 'pooja-images-v1', 'someone-elses']));
        expect(await w.caches.keys()).not.toContain('pooja-shell-v0');
        expect(await w.caches.keys()).not.toContain('pooja-images-v0');
        expect(global.self.clients.claim).toHaveBeenCalled();
    });

    test('then saves the pictures and thumbnails named in the data (not remote ones, not bad ids), once each', async () => {
        const w = loadWorker();
        await w.fire('install');
        await w.fire('activate');
        const images = [...w.caches.stores.get('pooja-images-v1').keys()].map(k => k.replace(SCOPE, '')).sort();
        expect(images).toEqual(['assets/images/one.jpg', 'assets/images/thumbs/abcdefghijk.jpg', 'assets/images/two.jpg'].sort());
    });
});

describe('answering requests', () => {
    const installed = async opts => { const w = loadWorker(opts); await w.fire('install'); return w; };

    test('ignores what it should not touch: other methods, other sites, and its own file', async () => {
        const w = await installed();
        expect(await w.respond(w.request('x', { method: 'POST' }))).toBeNull();
        expect(await w.respond({ url: 'https://elsewhere.test/jainism/x', method: 'GET' })).toBeNull();
        expect(await w.respond(w.request('sw.js'))).toBeNull();
    });

    test('online: the fresh copy is served and the saved one is updated', async () => {
        const w = await installed();
        const res = await (await w.respond(w.request('src/mod.js')));
        expect(res.status).toBe(200);
        const shell = await w.caches.open('pooja-shell-v1');
        expect(await (await shell.match(at('src/mod.js'))).text()).toBe(SITE['src/mod.js']);
    });

    test('with nothing saved yet it simply uses the network', async () => {
        const w = loadWorker();
        const res = await w.respond(w.request('src/mod.js'));
        expect((await res).status).toBe(200);
    });

    test('offline: the saved copy is served; a page navigation falls back to index.html', async () => {
        const w = await installed();
        global.fetch.mockImplementation(async () => { throw new TypeError('offline'); });
        expect(await (await w.respond(w.request('src/mod.js'))).text()).toBe(SITE['src/mod.js']);
        expect(await (await w.respond(w.request('some/page', { mode: 'navigate' }))).text()).toBe(SITE['index.html']);
    });

    test('a server error falls back to the saved copy too', async () => {
        const w = await installed();
        global.fetch.mockImplementation(async () => basic('boom', 503));
        expect(await (await w.respond(w.request('src/mod.js'))).text()).toBe(SITE['src/mod.js']);
    });

    test('a slow network: waits a few seconds, then uses the saved copy, and skips the wait for a while after', async () => {
        const w = await installed();
        jest.useFakeTimers();
        global.fetch.mockImplementation(() => new Promise(() => {}));   // never answers
        const first = w.respond(w.request('src/mod.js'));
        await jest.advanceTimersByTimeAsync(3100);
        expect(await (await first).text()).toBe(SITE['src/mod.js']);

        const second = await w.respond(w.request('src/more.js'));       // answered at once this time
        expect(await (await second).text()).toBe(SITE['src/more.js']);
    });

    test('pictures: the saved one at once, refreshed quietly; unsaved ones come from the network and are kept', async () => {
        const w = await installed({ files: { ...SITE, 'assets/images/one.jpg': 'IMG1', 'assets/images/two.jpg': 'IMG2', 'assets/images/new.jpg': 'NEW' } });
        await w.fire('activate');
        expect(await (await w.respond(w.request('assets/images/one.jpg', { destination: 'image' }))).text()).toBe('IMG1');
        expect(await (await w.respond(w.request('assets/images/new.jpg', { destination: 'image' }))).text()).toBe('NEW');
        const images = await w.caches.open('pooja-images-v1');
        expect(await images.match(at('assets/images/new.jpg'))).toBeDefined();
    });
});

describe('messages from the page', () => {
    const ask = async (w, type) => {
        const source = { postMessage: jest.fn() };
        await w.fire('message', { data: { type }, source });
        return source.postMessage.mock.calls[0]?.[0];
    };

    test('status: "incomplete" before anything is saved, "ready" once the app and its pictures are', async () => {
        const w = loadWorker();
        expect(await ask(w, 'get-status')).toMatchObject({ state: 'incomplete', reason: 'app' });
        await w.fire('install');
        await w.fire('activate');
        expect(await ask(w, 'get-status')).toMatchObject({ state: 'ready', done: 2, total: 2 });
    });

    test('enable / retry repair a missing copy, and tell the open pages how it went', async () => {
        const w = loadWorker();
        await w.fire('message', { data: { type: 'enable' } });
        expect(await ask(w, 'get-status')).toMatchObject({ state: 'ready' });
        expect(w.clients[0].postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'offline-status' }));
        await expect(w.fire('message', { data: { type: 'retry' } })).resolves.toBeDefined();
    });

    test('a repair that cannot reach the network reports the copy as incomplete instead of failing', async () => {
        const w = loadWorker({ fetchImpl: async () => { throw new TypeError('offline'); } });
        await w.fire('message', { data: { type: 'retry' } });
        expect(await ask(w, 'get-status')).toMatchObject({ state: 'incomplete', reason: 'app' });
    });

    test('uninstall deletes every saved file, unregisters, and from then on answers nothing', async () => {
        const w = loadWorker();
        await w.fire('install');
        await w.fire('message', { data: { type: 'uninstall' } });
        expect(await w.caches.keys()).toEqual([]);
        expect(global.self.registration.unregister).toHaveBeenCalled();
        expect(await ask(w, 'get-status')).toMatchObject({ state: 'off' });
        expect(await w.respond(w.request('src/mod.js'))).toBeNull();
    });

    test('messages without a type, or with an unknown one, are ignored', async () => {
        const w = loadWorker();
        await expect(w.fire('message', { data: null })).resolves.toBeDefined();
        await expect(w.fire('message', { data: { type: 'dance' } })).resolves.toBeDefined();
    });
});

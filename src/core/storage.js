// core/storage.js — The one place the app touches localStorage / sessionStorage.
//
// Browsers can refuse storage altogether (Safari private mode, "block all cookies", a full quota), and
// then even *reading* `window.localStorage` can throw. Every helper here catches that, so callers never
// need a try/catch of their own: a read gives back the fallback, a write returns false, and the app
// carries on (the choice just isn't remembered). Each helper takes an optional `store` (a Storage, or a
// mock with getItem/setItem/removeItem) so it can be tested, and so a module that already receives its
// storage as a parameter keeps working unchanged.

/** The named browser storage ('localStorage' | 'sessionStorage'), or null when it isn't available. */
export function safeStore(name) {
    try { return typeof window !== 'undefined' ? window[name] || null : null; } catch (_) { return null; }
}

export const localStore = () => safeStore('localStorage');
export const sessionStore = () => safeStore('sessionStorage');

/** The stored string for `key`, or `fallback` when nothing is stored or storage is unavailable. */
export function readText(key, fallback = null, store = localStore()) {
    try {
        const v = store ? store.getItem(key) : null;
        return v === null || v === undefined ? fallback : v;
    } catch (_) { return fallback; }
}

/** Stores a string. Returns true when it was saved. */
export function writeText(key, value, store = localStore()) {
    try {
        if (!store) return false;
        store.setItem(key, String(value));
        return true;
    } catch (_) { return false; }
}

/** Removes `key`. Returns true when storage accepted the request. */
export function removeKey(key, store = localStore()) {
    try {
        if (!store) return false;
        store.removeItem(key);
        return true;
    } catch (_) { return false; }
}

/** The parsed JSON for `key`, or `fallback` when it is missing, unreadable or not valid JSON. */
export function readJson(key, fallback = null, store = localStore()) {
    const raw = readText(key, null, store);
    if (raw === null) return fallback;
    try {
        const v = JSON.parse(raw);
        return v === null || v === undefined ? fallback : v;
    } catch (_) { return fallback; }
}

/** Stores `value` as JSON. Returns true when it was saved. */
export function writeJson(key, value, store = localStore()) {
    let text;
    try { text = JSON.stringify(value); } catch (_) { return false; }
    return writeText(key, text, store);
}

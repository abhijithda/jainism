// ai/engines/model-update.js — A newer model for a size the reader already has.
//
// When a size's model id changes in local-models.js, a reader who downloaded the old one must not be sent
// 1–5 GB again without being asked. This works out, from what the browser's cache holds, which of four
// situations a size is in, and carries out the reader's choice:
//
//   'none'    nothing of this size is downloaded: the first use downloads the current model, as always
//   'current' the current model is in the browser
//   'update'  only an older build (listed in `previous`) is in the browser: offer Update / Skip this version
//   'skipped' the same, and the reader chose "Skip this version" for this model: keep using the older build
//
// "Skip this version" is remembered for the current model id only, so the next new model is offered again.
// It is per device (the cache is), so it lives under its own key, not in the settings that can sync.
// Updating removes the older build's files from the browser's cache once the new one has loaded; a copy
// saved in a download folder is never touched. Nothing here downloads anything.

import { MODEL_HOST, SCOPES, isModelCached } from './model-files.js';

export const SKIP_KEY = 'aiLocalSkip';

function readSkips(storage) {
    try {
        const v = JSON.parse(storage?.getItem(SKIP_KEY));
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (_) { return {}; }
}

export function isSkipped(storage, tierId, tier) {
    return readSkips(storage)[tierId] === tier.model;
}

/** Remember that the reader skipped the current model of this size. */
export function skipVersion(storage, tierId, tier) {
    try { storage?.setItem(SKIP_KEY, JSON.stringify({ ...readSkips(storage), [tierId]: tier.model })); } catch (_) { /* a convenience only */ }
}

export function clearSkip(storage, tierId) {
    const skips = readSkips(storage);
    if (!(tierId in skips)) return;
    delete skips[tierId];
    try { storage?.setItem(SKIP_KEY, JSON.stringify(skips)); } catch (_) { /* a convenience only */ }
}

// A size's build is "in the browser" when either of its two variants (normal or compatibility) is complete.
const hasBuild = async (build, caches) => (await isModelCached(build.model, caches)) || (await isModelCached(build.compat, caches));

/**
 * @param {string} tierId
 * @param {{model: string, compat: string, previous?: Array<{model: string, compat: string}>}} tier
 * @returns {Promise<{state: 'none'|'current'|'update'|'skipped', old: ({model: string, compat: string}|null)}>}
 */
export async function tierUpdateStatus(tierId, tier, caches, storage) {
    if (!caches) return { state: 'none', old: null };
    if (await hasBuild(tier, caches)) return { state: 'current', old: null };
    for (const old of tier.previous || []) {
        if (await hasBuild(old, caches)) return { state: isSkipped(storage, tierId, tier) ? 'skipped' : 'update', old };
    }
    return { state: 'none', old: null };
}

/** The build the engine should load for this status: the older one only while the reader skipped the update. */
export function buildToUse(tier, status) {
    return status.state === 'skipped' && status.old ? status.old : { model: tier.model, compat: tier.compat };
}

/** Deletes one model's files from WebLLM's config and weights caches. Returns how many entries went. */
export async function removeCachedModel(modelId, caches) {
    const prefix = `${MODEL_HOST}${modelId}/`;
    let removed = 0;
    for (const scope of [SCOPES.config, SCOPES.model]) {
        const cache = await caches.open(scope);
        for (const request of await cache.keys()) {
            if (request.url.startsWith(prefix) && await cache.delete(request)) removed++;
        }
    }
    return removed;
}

/**
 * After the current model of a size has loaded: drop the older builds of that size from the browser's cache
 * (they would only take up disk space). Does nothing unless the current model is completely there, so a failed
 * update never costs the reader the model they had. Resolves to the sizes' ids that were cleared.
 */
export async function removeSuperseded(tier, caches) {
    if (!caches || !(await hasBuild(tier, caches))) return [];
    const cleared = [];
    for (const old of tier.previous || []) {
        for (const id of [old.model, old.compat]) {
            try { if ((await removeCachedModel(id, caches)) > 0) cleared.push(id); } catch (_) { /* leftovers are harmless */ }
        }
    }
    return cleared;
}

// ai/engines/local.js — On-device model via WebLLM (WebGPU). Nothing leaves
// the browser. The library and model load only after the reader picks
// "Local" and confirms; WebLLM caches the weights itself, so later visits —
// including offline ones — don't download again.
//
// WebGPU shader-compile failures ("Invalid ShaderModule ...") are a known
// failure class on some browser/GPU/driver combinations, and a stale cached
// WebLLM wasm file can cause them too. So a failed load is retried once after
// clearing that cached file, and if it still fails the reader gets a plain
// message plus a "compatibility mode" that loads the f32 build of the model
// (bigger, slower, but avoids half-precision shaders).

import { WEBLLM_URL, LOCAL_MODEL_ID, LOCAL_MODEL_ID_COMPAT, WEBLLM_WASM_CACHE, MAX_ANSWER_TOKENS } from '../config.js';
import { cachedState, recordLookup } from './model-files.js';
import { requestPersistentStorage } from './model-folder-memory.js';

export const LOCAL_GPU_FAILED = 'LOCAL_GPU_FAILED';

// Once compatibility mode has actually worked on this device, remember it, so a
// reload goes straight to it instead of failing the f16 build first. This is a
// device-capability note, not a reader preference (a different browser or GPU
// would differ), so it lives under its own key rather than in the settings
// object. It expires, so a driver update gets a fresh chance at the faster
// build, and it only counts for the model id that worked.
export const COMPAT_STORAGE_KEY = 'aiLocalCompat';
const COMPAT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function readCompat(storage, model, now) {
    try {
        const v = JSON.parse(storage.getItem(COMPAT_STORAGE_KEY));
        return !!v && v.model === model && now - v.at >= 0 && now - v.at < COMPAT_TTL_MS;
    } catch (_) { return false; }
}
function writeCompat(storage, model, now) {
    try { storage.setItem(COMPAT_STORAGE_KEY, JSON.stringify({ model, at: now })); } catch (_) {}
}
function clearCompat(storage) {
    try { storage.removeItem(COMPAT_STORAGE_KEY); } catch (_) {}
}

const GPU_ERROR = /ShaderModule|GPUPipelineError|WebGPU|GPUValidation|GPUDevice|out of memory/i;

// Failures that compatibility mode can NOT fix, and that need different advice:
//  - the graphics device was lost (the browser or OS reset the GPU, which can happen while a tab sits idle);
//  - the GPU ran out of memory (the f32 compatibility build needs even more, so offering it would make it worse).
const DEVICE_LOST = /device (was )?lost|DeviceLost|lost.{0,20}(device|context)/i;
const OUT_OF_MEMORY = /out of memory|\bOOM\b|insufficient (gpu |graphics )?memory|maxBufferSize|maxStorageBufferBindingSize/i;
export const LOCAL_GPU_LOST = 'LOCAL_GPU_LOST';

export function gpuRuntimeError(cause) {
    const msg = String(cause?.message || cause);
    const oom = OUT_OF_MEMORY.test(msg);
    const lost = !oom && DEVICE_LOST.test(msg);
    const err = new Error(oom
        ? 'The on-device model ran out of graphics memory. Choose a smaller size under Configure, close other tabs that use the graphics card, or switch to Cloud in Settings.'
        : lost
            ? 'The graphics processor was reset (this can happen while a tab sits idle). Ask again and the model will reload from this device; it won\u2019t download again.'
            : 'The on-device model stopped working (a graphics error). Ask again to reload it; if it keeps happening, switch to Cloud in Settings.');
    err.code = LOCAL_GPU_LOST;       // not LOCAL_GPU_FAILED: no "compatibility mode" button for these
    err.cause = cause;
    return err;
}

export function friendlyGpuError(cause, compat) {
    const err = new Error(compat
        ? 'The on-device model still couldn\u2019t start on this browser or graphics card. Try Microsoft Edge, update your graphics driver, or switch to Cloud in Settings.'
        : 'Your browser or graphics driver couldn\u2019t run the on-device model. You can try compatibility mode (a larger download), try Microsoft Edge, or switch to Cloud in Settings.');
    err.code = LOCAL_GPU_FAILED;
    err.compat = !!compat;
    err.cause = cause;
    return err;
}

async function defaultClearCache() {
    if (typeof caches !== 'undefined') await caches.delete(WEBLLM_WASM_CACHE);
}

export function createLocalEngine({
    loadLibrary, modelId = LOCAL_MODEL_ID, compatModelId = LOCAL_MODEL_ID_COMPAT, clearCache = defaultClearCache,
    storage = (typeof localStorage !== 'undefined' ? localStorage : null), now = () => Date.now(),
    cacheStorage = (typeof caches !== 'undefined' ? caches : null),
    persist = requestPersistentStorage,
} = {}) {
    // The URL goes through a variable on purpose: sw.js's crawler follows any
    // dynamic import written with a plain quoted path, and this is a CDN module it
    // should leave alone. The crawler reads comments as code too, so don't write
    // example import paths in comments in this folder (sw-crawl.test.js checks).
    const load = loadLibrary || (() => import(/* webpackIgnore: true */ WEBLLM_URL));
    let engine = null;
    let loading = null;
    let compat = !!storage && readCompat(storage, compatModelId, now());

    const currentModel = () => (compat ? compatModelId : modelId);

    return {
        id: 'local',

        available() {
            if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
                return { ok: false, reason: 'This browser can\u2019t run the on-device model (it needs WebGPU). Try Chrome or Edge on a recent computer or phone, or use Cloud.' };
            }
            return { ok: true };
        },

        get compatMode() { return compat; },

        /** Frees the model's graphics memory (used when the reader picks a different size). */
        dispose() {
            const e = engine;
            engine = null;
            loading = null;
            try { e?.unload?.(); } catch (_) { /* already gone */ }
        },

        /**
         * Points the engine at a different build of the same size (the older one while the reader has skipped an
         * update, the current one otherwise). Frees what is loaded; the next prepare() loads the new ids.
         * Does nothing when the ids are the ones already in use.
         */
        setModels(model, compatModel) {
            if (model === modelId && compatModel === compatModelId) return;
            this.dispose();
            modelId = model;
            compatModelId = compatModel;
            compat = !!storage && readCompat(storage, compatModelId, now());
        },

        /** Switches to the f32 build of the model. The next prepare() loads it. */
        setCompatMode(on) {
            if (compat === !!on) return;
            compat = !!on;
            engine = null;
            loading = null;
        },

        /**
         * Downloads/initialises the model. onProgress({ text, progress 0..1 }). Safe to call repeatedly.
         * beforeDownload({ modelIds }) runs only when the model is not in the browser's cache yet, just before the
         * download would start: the page can use it to offer loading a saved copy from a folder, or downloading into one
         * first (modelId is the build about to be used). If it throws, the download simply goes ahead; an AbortError stops.
         */
        prepare(onProgress, { beforeDownload } = {}) {
            if (engine) return Promise.resolve();
            if (!loading) {
                let failed = false;
                // Progress callbacks can still arrive after a failure; don't show them.
                const report = p => { if (!failed && onProgress) onProgress({ text: p.text, progress: p.progress }); };

                loading = (async () => {
                    // Asked here, in the click that starts the first use (never at page load): the browser may show a
                    // prompt (Firefox) or decide quietly (Chrome). Not waited for, and a refusal changes nothing.
                    try { Promise.resolve(persist()).catch(() => {}); } catch (_) { /* a convenience only */ }
                    // The WebGPU API can exist while no usable GPU does (blocklisted
                    // driver, remote desktop, VM). Say so before downloading anything.
                    if (typeof navigator !== 'undefined' && navigator.gpu?.requestAdapter) {
                        const adapter = await navigator.gpu.requestAdapter().catch(() => null);
                        if (!adapter) {
                            const err = new Error('This device has no usable graphics adapter for the on-device model. Try Microsoft Edge or Chrome with graphics acceleration on, or switch to Cloud in Settings.');
                            err.code = 'LOCAL_NO_GPU';
                            throw err;
                        }
                    }
                    const lib = await load();
                    if (beforeDownload && cacheStorage) {
                        try {
                            const record = recordLookup(lib)(currentModel());
                            if (record && !(await cachedState(record, cacheStorage)).complete) {
                                await beforeDownload({ modelIds: [modelId, compatModelId], modelId: currentModel() });
                            }
                        } catch (err) { if (err?.name === 'AbortError') throw err; /* anything else: the download goes ahead */ }
                    }
                    const create = () => lib.CreateMLCEngine(currentModel(), { initProgressCallback: report });
                    try {
                        engine = await create();
                        if (compat && storage) writeCompat(storage, compatModelId, now());
                    } catch (err) {
                        if (!GPU_ERROR.test(String(err?.message || err))) throw err;
                        report({ text: 'Retrying with a fresh copy of the model\u2019s code\u2026', progress: 0 });
                        try { await clearCache(); } catch (_) {}
                        try {
                            engine = await create();
                            if (compat && storage) writeCompat(storage, compatModelId, now());
                        } catch (err2) {
                            if (OUT_OF_MEMORY.test(String(err2?.message || err2))) throw gpuRuntimeError(err2);
                            if (GPU_ERROR.test(String(err2?.message || err2))) {
                                // A remembered compatibility mode that no longer works is forgotten,
                                // so the next try starts from the normal build again.
                                if (compat && storage) clearCompat(storage);
                                throw friendlyGpuError(err2, compat);
                            }
                            throw err2;
                        }
                    }
                })().catch(err => { failed = true; loading = null; throw err; });
            }
            return loading;
        },

        async generate(messages, { signal, onToken } = {}) {
            await this.prepare();
            let text = '';
            try {
                const stream = await engine.chat.completions.create({
                    messages, stream: true, temperature: 0.2, max_tokens: MAX_ANSWER_TOKENS,
                });
                for await (const chunk of stream) {
                    if (signal?.aborted) { try { engine.interruptGenerate(); } catch (_) {} break; }
                    text += chunk.choices?.[0]?.delta?.content || '';
                    if (onToken) onToken(text);
                }
            } catch (err) {
                if (err?.name === 'AbortError') throw err;
                const msg = String(err?.message || err);
                if (DEVICE_LOST.test(msg) || OUT_OF_MEMORY.test(msg) || GPU_ERROR.test(msg)) {
                    // The model object is unusable after this, and prepare() would think it still is.
                    // Drop it, so the reader's next question loads it afresh instead of failing until a page reload.
                    this.dispose();
                    throw gpuRuntimeError(err);
                }
                throw err;
            }
            if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
            return text;
        },
    };
}

// study/study-answers.js — The reader's own typed answers and how each try went (localStorage `studyAnswers`).
// It sits beside the study log (study-log.js), which only says "got it" / "review later" per question. Both travel
// through sync (sync/sync-merge.js), so History is the same on every device the reader signs in on.
//
//   { <questionId>: { kind, title, desc?, focus?, cleared?, tries: [{ at, text, status }] } }
//
//   kind     'compare' | 'recall' (rebuilt from `desc`) | 'ai' (rebuilt from the passages around block `focus`)
//   title    the question as the reader saw it, so History reads the same even if the book changes later
//   tries    oldest first; `text` is what they typed ('' when nothing was typed or answers are not kept)
//   cleared  when the reader last chose "Delete answers" for this question: typed text from before then is gone on
//            every device (without it, a deleted answer would come back from another device at the next sync)

export const STUDY_ANSWERS_KEY = 'studyAnswers';
export const MAX_TRIES = 10;          // per question: the most recent ones
export const MAX_QUESTIONS = 300;     // the most recently answered ones
export const MAX_TEXT = 5000;         // characters kept per answer (the answer box stops there too)
export const MAX_TOTAL_TEXT = 1000000; // all typed text together: the oldest questions go first. The limit that matters is the browser's localStorage (about 5 million characters for the whole site), not Google Drive
const STATUSES = ['got', 'again'];
const KINDS = ['compare', 'recall', 'ai'];
import { isPlainObject } from '../core/util.js';
import { localStore, readJson, writeJson } from '../core/storage.js';

function cleanTry(t) {
    if (!isPlainObject(t) || !Number.isFinite(t.at) || !STATUSES.includes(t.status)) return null;
    return { at: t.at, text: typeof t.text === 'string' ? t.text.slice(0, MAX_TEXT) : '', status: t.status };
}

/** One saved question, cleaned, or null when it is not one (also used on what comes back from Drive: never trusted). */
export function cleanEntry(v) {
    if (!isPlainObject(v) || !KINDS.includes(v.kind) || typeof v.title !== 'string' || !Array.isArray(v.tries)) return null;
    const entry = { kind: v.kind, title: v.title, tries: v.tries.map(cleanTry).filter(Boolean).slice(-MAX_TRIES) };
    if (isPlainObject(v.desc)) entry.desc = v.desc;
    if (typeof v.focus === 'string') entry.focus = v.focus;
    if (Number.isFinite(v.cleared) && v.cleared > 0) entry.cleared = v.cleared;
    return entry;
}

/** @returns {Object} id -> {kind, title, desc?, focus?, cleared?, tries[]}; anything unreadable is dropped, never thrown. */
export function loadAnswers(storage = localStore()) {
    const saved = readJson(STUDY_ANSWERS_KEY, null, storage);   // unreadable: start fresh
    const out = {};
    if (!isPlainObject(saved)) return out;
    for (const [id, v] of Object.entries(saved)) {
        const entry = cleanEntry(v);
        if (entry) out[id] = entry;
    }
    return out;
}

const textSize = entry => entry.tries.reduce((n, t) => n + t.text.length, 0);

/**
 * The most recent questions that fit the caps (insertion order is time order); the oldest go first. The newest question
 * is always kept, even if it alone were over the total (it cannot be today: one question holds at most
 * MAX_TRIES * MAX_TEXT characters, far under MAX_TOTAL_TEXT, but the loop must stay safe if the constants change).
 */
export function capAnswers(map) {
    const entries = Object.entries(map).slice(-MAX_QUESTIONS);
    let total = entries.reduce((n, [, e]) => n + textSize(e), 0);
    while (total > MAX_TOTAL_TEXT && entries.length > 1) total -= textSize(entries.shift()[1]);
    return Object.fromEntries(entries);
}

export function saveAnswers(map, storage = localStore()) {
    return writeJson(STUDY_ANSWERS_KEY, capAnswers(map), storage);   // false when storage is full or blocked
}

/** Pure: a new map with one more try for `id` (the question moves to the end, as the most recent). */
export function recordTry(map, id, meta, attempt) {
    const t = cleanTry(attempt);
    if (!t || !KINDS.includes(meta?.kind)) return map;
    const next = { ...map };
    const before = next[id]?.tries || [];
    // A try is told by its time (that is how two devices' histories are merged), so two tries of one question never share one.
    const last = before.at(-1)?.at || 0;
    if (t.at <= last) t.at = last + 1;
    delete next[id];
    const entry = { kind: meta.kind, title: String(meta.title || ''), tries: [...before, t].slice(-MAX_TRIES) };
    if (isPlainObject(meta.desc)) entry.desc = meta.desc;
    if (meta.focus != null) entry.focus = String(meta.focus);
    if (map[id]?.cleared) entry.cleared = map[id].cleared;
    next[id] = entry;
    return next;
}

/**
 * Pure: the typed text of every try for `id` removed; the tries themselves (date and status) stay. `now` is remembered
 * as `cleared`, so the deletion also wins over the same answers on another device when sync merges them.
 */
export function clearText(map, id, now = Date.now()) {
    if (!map[id]) return map;
    return { ...map, [id]: { ...map[id], cleared: now, tries: map[id].tries.map(t => ({ ...t, text: '' })) } };
}

/**
 * Pure: two devices' versions of the answers, merged: every try from either side (a try is told by its time), typed
 * text from before the latest `cleared` removed, the most recent tries kept. merge(a, b) equals merge(b, a).
 */
export function mergeAnswers(a, b) {
    const out = {};
    const ids = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    const lastAt = e => e.tries.at(-1)?.at || 0;
    const merged = [];
    for (const id of ids) {
        const x = a?.[id], y = b?.[id];
        if (!x || !y) { merged.push([id, x || y]); continue; }
        const cleared = Math.max(x.cleared || 0, y.cleared || 0);
        const byTime = new Map();
        for (const t of [...x.tries, ...y.tries]) {
            const seen = byTime.get(t.at);
            // The same try on both sides: keep the text that is there, and "review later" over "got it" (the safer way to be wrong).
            byTime.set(t.at, !seen ? t : { at: t.at, text: seen.text.length >= t.text.length ? seen.text : t.text, status: seen.status === 'again' || t.status === 'again' ? 'again' : 'got' });
        }
        const tries = [...byTime.values()].sort((p, q) => p.at - q.at).map(t => (t.at <= cleared ? { ...t, text: '' } : t)).slice(-MAX_TRIES);
        const meta = lastAt(y) > lastAt(x) ? y : x;       // the side that was answered most recently names the question; a tie: a
        const entry = { kind: meta.kind, title: meta.title, tries };
        if (meta.desc) entry.desc = meta.desc;
        if (meta.focus) entry.focus = meta.focus;
        if (cleared) entry.cleared = cleared;
        merged.push([id, entry]);
    }
    // Oldest first (by last try), so the caps and the "most recent" order mean the same on every device.
    merged.sort(([ia, e], [ib, f]) => lastAt(e) - lastAt(f) || (ia < ib ? -1 : ia > ib ? 1 : 0));
    merged.forEach(([id, e]) => { out[id] = e; });
    return capAnswers(out);
}

export const hasText = entry => !!entry && entry.tries.some(t => t.text);

/** Tells other parts of the page (sync) that the saved answers changed. */
export const ANSWERS_CHANGED_EVENT = 'pooja:study-answers-changed';


// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, { STUDY_ANSWERS_KEY, ANSWERS_CHANGED_EVENT, MAX_TRIES, MAX_QUESTIONS, MAX_TEXT, MAX_TOTAL_TEXT, cleanEntry, loadAnswers, capAnswers, saveAnswers, recordTry, clearText, mergeAnswers, hasText });
}

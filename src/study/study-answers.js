// study/study-answers.js — The reader's own typed answers and how each try went, kept on this device only
// (localStorage `studyAnswers`). It sits beside the study log (study-log.js), which only says "got it" / "review
// later" per question and is what sync carries. This file is not synced: typed answers stay on the device.
//
//   { <questionId>: { kind, title, desc?, focus?, tries: [{ at, text, status }] } }
//
//   kind   'compare' | 'recall' (rebuilt from `desc`) | 'ai' (rebuilt from the passages around block `focus`)
//   title  the question as the reader saw it, so History reads the same even if the book changes later
//   tries  oldest first; `text` is what they typed ('' when nothing was typed or answers are not kept)

export const STUDY_ANSWERS_KEY = 'studyAnswers';
export const KEEP_ANSWERS_KEY = 'studyKeepAnswers';
export const MAX_TRIES = 5;           // per question: the most recent ones
export const MAX_QUESTIONS = 300;     // the most recently answered ones
export const MAX_TEXT = 2000;         // characters kept per answer
const STATUSES = ['got', 'again'];
const KINDS = ['compare', 'recall', 'ai'];
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

function cleanTry(t) {
    if (!isObj(t) || !Number.isFinite(t.at) || !STATUSES.includes(t.status)) return null;
    return { at: t.at, text: typeof t.text === 'string' ? t.text.slice(0, MAX_TEXT) : '', status: t.status };
}

/** @returns {Object} id -> {kind, title, desc?, focus?, tries[]}; anything unreadable is dropped, never thrown. */
export function loadAnswers(storage) {
    let saved;
    try { saved = JSON.parse(storage.getItem(STUDY_ANSWERS_KEY)); } catch (_) { /* unreadable: start fresh */ }
    const out = {};
    if (!isObj(saved)) return out;
    for (const [id, v] of Object.entries(saved)) {
        if (!isObj(v) || !KINDS.includes(v.kind) || typeof v.title !== 'string' || !Array.isArray(v.tries)) continue;
        const entry = { kind: v.kind, title: v.title, tries: v.tries.map(cleanTry).filter(Boolean).slice(-MAX_TRIES) };
        if (isObj(v.desc)) entry.desc = v.desc;
        if (typeof v.focus === 'string') entry.focus = v.focus;
        out[id] = entry;
    }
    return out;
}

export function saveAnswers(map, storage) {
    const entries = Object.entries(map).slice(-MAX_QUESTIONS);   // insertion order is time order
    try { storage.setItem(STUDY_ANSWERS_KEY, JSON.stringify(Object.fromEntries(entries))); } catch (_) { /* full or blocked */ }
}

/** Pure: a new map with one more try for `id` (the question moves to the end, as the most recent). */
export function recordTry(map, id, meta, attempt) {
    const t = cleanTry(attempt);
    if (!t || !KINDS.includes(meta?.kind)) return map;
    const next = { ...map };
    const before = next[id]?.tries || [];
    delete next[id];
    const entry = { kind: meta.kind, title: String(meta.title || ''), tries: [...before, t].slice(-MAX_TRIES) };
    if (isObj(meta.desc)) entry.desc = meta.desc;
    if (meta.focus != null) entry.focus = String(meta.focus);
    next[id] = entry;
    return next;
}

/** Pure: the typed text of every try for `id` removed; the tries themselves (date and status) stay. */
export function clearText(map, id) {
    if (!map[id]) return map;
    return { ...map, [id]: { ...map[id], tries: map[id].tries.map(t => ({ ...t, text: '' })) } };
}

export const hasText = entry => !!entry && entry.tries.some(t => t.text);

/** Keeping typed answers is on unless the reader switched it off. */
export const keepAnswers = storage => { try { return storage.getItem(KEEP_ANSWERS_KEY) !== '0'; } catch (_) { return true; } };
export function setKeepAnswers(storage, on) { try { storage.setItem(KEEP_ANSWERS_KEY, on ? '1' : '0'); } catch (_) { /* blocked */ } }

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, { STUDY_ANSWERS_KEY, KEEP_ANSWERS_KEY, MAX_TRIES, MAX_QUESTIONS, MAX_TEXT, loadAnswers, saveAnswers, recordTry, clearText, hasText, keepAnswers, setKeepAnswers });
}

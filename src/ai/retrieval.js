// ai/retrieval.js — In-browser search over data.json. No build step, no
// network: the whole book is ~40 KB of text, so it is indexed in memory the
// first time the assistant is opened and ranked with BM25 (plus a tag boost).
//
// This is the v1 baseline. The public surface — createIndex / search /
// getContext — is deliberately all the rest of ai/ depends on, so a semantic
// (embedding) retriever can replace it later without touching the engines or
// the panel, if the eval harness shows lexical search is not good enough.
//
// Kannada is agglutinative (a root takes many suffixes), so Kannada-script
// words are indexed as character trigrams: "ಅಭಿಷೇಕವನ್ನು" still overlaps with
// "ಅಭಿಷೇಕ". Latin words are lower-cased, lightly stemmed, and stop-worded.
// Known gap: nothing maps Kannada script <-> transliterated Latin yet
// (ಅಭಿಷೇಕ vs "abhisheka"), apart from the Latin tags on blocks.
//
// Transliterated Latin is spelled many ways ("Pujyapada" / "Poojyapaada",
// "Moodhata" / "Mudhata", "Shripala" / "Shreepala"), so every Latin term is
// also folded to a rough sound-key (see foldLatin): the book, the tags and the
// reader's query all go through the same fold and meet in the middle.
//
// Blocks with no text of their own (a photo) are indexed too when they carry
// tags, so a tag can find them; they are marked `textless` and left out of what
// the model and the passage cards get (there is nothing to read in them).

import { buildBlockIndex, formatIdForDisplay, resolveReference, hasAnyText } from '../core/blocks.js';
import { LANG_CODES } from '../core/langs.js';

const K1 = 1.2;           // BM25 term-frequency saturation
const B = 0.75;           // BM25 length normalisation
const TAG_WEIGHT = 3;     // a tag hit counts as this many body hits
const TAG_PHRASE_BOOST = 2; // bonus when a multi-word tag's tokens appear together in order in the query
const OOV_PREFIX_KEY = 4;   // bucket key length for bounded OOV Latin prefix lookup
const OOV_MIN_LEN = 5;      // only fall back for longer unknown Latin tokens
const OOV_MIN_PREFIX = 5;   // minimum shared prefix length with a known corpus term
const OOV_WEIGHT = 0.5;     // conservative discount so exact matches always outrank fallbacks
const SYNONYM_WEIGHT = 0.7; // discount for query-time synonym expansion from optional config
const LATIN_WORD = /^[a-z]+$/;
// Kannada and Devanagari (Hindi/Sanskrit/Marathi) are agglutinative or carry vowel signs that Latin folding would
// strip, so both are indexed as character trigrams. (Devanagari matters for the Hindi video transcripts.)
// eslint-disable-next-line no-misleading-character-class -- a plain range of Kannada and Devanagari code points, matched as such
const KANNADA = /[\u0C80-\u0CFF\u0900-\u097F]/;
const WORD = /[\p{L}\p{M}\p{N}]+/gu;

const STOPWORDS = new Set((
    'a an and are as at be but by do does for from how i if in is it its of on or so than that the their ' +
    'then there these this to was what when where which who whom why will with you your can could should would'
).split(' '));

/**
 * Folds a lower-case Latin word to a rough sound-key so that the common
 * spellings of one transliterated word meet: long vowels (aa ee oo ii uu), w/v,
 * sh/s, the aspirate h (bh dh gh kh th ... -> b d g k t), doubled letters, and
 * a final "a" on longer words (abhisheka / abhishek). It is deliberately
 * coarse: it only has to bring the readers' spellings together, and it runs on
 * both sides (index and query), so two words that fold alike simply match.
 * @param {string} word  lower-case Latin word
 */
export function foldLatin(word) {
    let w = word.normalize('NFD').replace(/\p{M}/gu, '');
    w = w.replace(/aa/g, 'a').replace(/ee|ii/g, 'i').replace(/oo|uu/g, 'u')
        .replace(/w/g, 'v')
        .replace(/sh/g, 's')
        .replace(/([bcdgjkpt])h/g, '$1')
        .replace(/([a-z])\1+/g, '$1');
    if (w.length > 4 && w.endsWith('a')) w = w.slice(0, -1);
    return w;
}

/** Splits text into search terms (see header comment for the Kannada/Latin handling). */
export function tokenize(text) {
    const terms = [];
    const words = String(text ?? '').normalize('NFC').toLowerCase().match(WORD) || [];
    for (const word of words) {
        if (KANNADA.test(word)) {
            const chars = Array.from(word);
            if (chars.length <= 3) { terms.push(word); continue; }
            for (let i = 0; i + 3 <= chars.length; i++) terms.push(chars.slice(i, i + 3).join(''));
        } else {
            if (STOPWORDS.has(word) || word.length < 2) continue;
            let stem = word;
            if (word.length > 4 && word.endsWith('ies')) stem = `${word.slice(0, -3)}y`;
            else if (word.length > 5 && /(?:sh|ch|ss|x|z)es$/.test(word)) stem = word.slice(0, -2);
            else if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) stem = word.slice(0, -1);
            terms.push(foldLatin(stem));
        }
    }
    return terms;
}

/**
 * Builds a folded-token -> sibling-folded-tokens map from optional synonym groups.
 * Accepts either an array of string arrays or `{ groups: string[][] }`.
 */
export function buildSynonymMap(raw) {
    const groups = Array.isArray(raw) ? raw : (Array.isArray(raw?.groups) ? raw.groups : []);
    const map = new Map();
    for (const group of groups) {
        if (!Array.isArray(group)) continue;
        // Skip multi-token / trigram-split entries so individual character trigrams aren't cross-mapped across languages.
        const terms = [...new Set(group.flatMap(entry => {
            if (typeof entry !== 'string') return [];
            const toks = tokenize(entry);
            return toks.length === 1 ? toks : [];
        }))];
        if (terms.length < 2) continue;
        for (const t of terms) {
            let set = map.get(t);
            if (!set) { set = new Set(); map.set(t, set); }
            for (const other of terms) {
                if (other !== t) set.add(other);
            }
        }
    }
    return map;
}

/**
 * Loads optional synonym groups from JSON next to data.json. Never fails the page:
 * returns [] when the file is absent, unreachable, or malformed.
 */
export async function loadSynonyms(url = 'assets/search-synonyms.json') {
    try {
        const res = await fetch(url);
        if (!res.ok) return [];
        const raw = await res.json();
        return Array.isArray(raw) ? raw : (Array.isArray(raw?.groups) ? raw.groups : []);
    } catch (_) {
        return [];
    }
}

/**
 * Turns the dataset into one searchable chunk per block that has text, plus
 * one per tagged block without text (a photo), marked `textless`.
 * @param {Array} data  parsed data.json
 * @param {{synonyms?: Array|Object}} [opts]  optional dataset-specific synonym groups
 */
export function createIndex(data, { synonyms = [] } = {}) {
    const { blockById, itemById } = buildBlockIndex(data);
    const chunks = [];

    for (const item of data) {
        for (const block of item.blocks || []) {
            const hasText = hasAnyText(block);
            if (!hasText && !(block.tags || []).length) continue;
            const text = {};
            for (const lang of LANG_CODES) {
                const lines = (block.content?.[lang] || []).filter(l => l.trim() !== '');
                if (lines.length) text[lang] = lines.join(' ');
            }
            const tags = block.tags || [];
            const tagPhrases = [];
            const tf = new Map();
            const add = (term, n) => tf.set(term, (tf.get(term) || 0) + n);
            Object.values(text).forEach(t => tokenize(t).forEach(term => add(term, 1)));
            tags.forEach(tag => {
                const tagTerms = tokenize(tag);
                tagTerms.forEach(term => add(term, TAG_WEIGHT));
                if (tagTerms.length >= 2) tagPhrases.push(tagTerms);
            });
            let length = 0;
            tf.forEach(n => { length += n; });
            chunks.push({
                id: block.id,
                label: formatIdForDisplay(block),
                itemId: item.id,
                itemType: item.type,
                blockType: block.type,
                tags, tagPhrases, text, tf, length,
                textless: !hasText,
            });
        }
    }

    const df = new Map();
    chunks.forEach(c => c.tf.forEach((_, term) => df.set(term, (df.get(term) || 0) + 1)));
    const byPrefix = new Map();
    for (const term of df.keys()) {
        if (term.length < OOV_MIN_LEN || !LATIN_WORD.test(term)) continue;
        const key = term.slice(0, OOV_PREFIX_KEY);
        let bucket = byPrefix.get(key);
        if (!bucket) { bucket = []; byPrefix.set(key, bucket); }
        bucket.push(term);
    }
    const avgLength = chunks.length ? chunks.reduce((s, c) => s + c.length, 0) / chunks.length : 0;
    const synonymMap = buildSynonymMap(synonyms);
    return { chunks, df, byPrefix, synonymMap, avgLength, blockById, itemById, data };
}

function containsPhrase(haystack, needle) {
    if (needle.length > haystack.length) return false;
    for (let i = 0; i <= haystack.length - needle.length; i++) {
        let match = true;
        for (let j = 0; j < needle.length; j++) {
            if (haystack[i + j] !== needle[j]) { match = false; break; }
        }
        if (match) return true;
    }
    return false;
}

function commonPrefixLen(a, b) {
    const len = Math.min(a.length, b.length);
    let i = 0;
    while (i < len && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    return i;
}

/** Finds the single best corpus term matching an unknown Latin query term by shared prefix (bounded). */
function resolveOovTerm(index, term) {
    if (term.length < OOV_MIN_LEN || !LATIN_WORD.test(term)) return null;
    const bucket = index.byPrefix?.get(term.slice(0, OOV_PREFIX_KEY));
    if (!bucket?.length) return null;
    let best = null;
    let bestLen = 0;
    let bestRatio = 0;
    for (let i = 0; i < bucket.length; i++) {
        const cand = bucket[i];
        const prefix = commonPrefixLen(term, cand);
        if (prefix < OOV_MIN_PREFIX) continue;
        const ratio = prefix / cand.length;
        if (ratio < 0.75) continue;
        if (prefix > bestLen || (prefix === bestLen && ratio > bestRatio)) {
            best = cand;
            bestLen = prefix;
            bestRatio = ratio;
        }
    }
    return best;
}

/**
 * BM25 ranking. Returns up to `k` chunks, best first, each with its score.
 * `textOnly` leaves out blocks that have no text of their own (photos found
 * through their tags), for callers that need something to read.
 * @returns {{chunk: Object, score: number}[]}
 */
export function search(index, query, { k = 6, textOnly = false } = {}) {
    const queryTerms = tokenize(query);
    const unique = [...new Set(queryTerms)];
    if (!unique.length || !index.chunks.length) return [];
    const termWeights = new Map();
    const addWeight = (t, w) => {
        if (index.df.has(t) && w > (termWeights.get(t) || 0)) termWeights.set(t, w);
    };
    for (const term of unique) {
        if (index.df.has(term)) {
            addWeight(term, 1);
        } else {
            const fallback = resolveOovTerm(index, term);
            if (fallback) addWeight(fallback, OOV_WEIGHT);
        }
        const syns = index.synonymMap?.get(term);
        if (syns) {
            for (const syn of syns) addWeight(syn, SYNONYM_WEIGHT);
        }
    }
    if (!termWeights.size) return [];
    const N = index.chunks.length;
    const scored = [];
    for (const chunk of index.chunks) {
        if (textOnly && chunk.textless) continue;
        let score = 0;
        for (const [term, weight] of termWeights) {
            const f = chunk.tf.get(term);
            if (!f) continue;
            const n = index.df.get(term) || 0;
            const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
            score += weight * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * chunk.length / (index.avgLength || 1)));
        }
        if (score > 0 && chunk.tagPhrases?.length) {
            for (const phrase of chunk.tagPhrases) {
                if (containsPhrase(queryTerms, phrase)) score += TAG_PHRASE_BOOST;
            }
        }
        if (score > 0) scored.push({ chunk, score });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, k);
}

function passageFrom(chunk, langs) {
    const text = {};
    langs.forEach(lang => { if (chunk.text[lang]) text[lang] = chunk.text[lang]; });
    // A block with nothing in the reader's languages falls back to whatever it has.
    return { id: chunk.id, label: chunk.label, tags: chunk.tags, text: Object.keys(text).length ? text : chunk.text };
}

/**
 * The passages to show the model for a question: the best-matching blocks,
 * each followed by the block it replies to (an answer is hard to read without
 * its question — `references` is how the book links them), trimmed to a
 * character budget so a small local model's context is not blown.
 * @param {Object} index
 * @param {string} query
 * @param {{langs?: string[], k?: number, budgetChars?: number, minScore?: number}} [opts]
 * @returns {{id:string,label:string,tags:string[],text:Object,viaReference?:boolean}[]}
 */
export function getContext(index, query, { langs = LANG_CODES, k = 5, budgetChars = 6000, minScore = 0.5 } = {}) {
    const hits = search(index, query, { k, textOnly: true }).filter(h => h.score >= minScore);
    const out = [];
    const seen = new Set();
    let used = 0;
    const size = p => Object.values(p.text).reduce((s, t) => s + t.length, 0);

    const push = (passage) => {
        if (seen.has(passage.id)) return true;
        const n = size(passage);
        if (out.length && used + n > budgetChars) return false;
        seen.add(passage.id);
        used += n;
        out.push(passage);
        return true;
    };

    for (const { chunk } of hits) {
        if (!push(passageFrom(chunk, langs))) break;
        const item = index.itemById[chunk.itemId];
        for (const refId of item?.references || []) {
            const refBlock = resolveReference(refId, index.blockById, index.itemById);
            const refChunk = refBlock && index.chunks.find(c => c.id === refBlock.id);
            if (refChunk && !refChunk.textless) push({ ...passageFrom(refChunk, langs), viaReference: true });
        }
    }
    return out;
}

/**
 * More passages that match a question, past the ones already shown: for "show
 * me everything about X". Best match first, same minimum score as getContext.
 * @param {Object} index
 * @param {string} query
 * @param {{langs?: string[], exclude?: string[], limit?: number, minScore?: number}} [opts]
 */
export function moreMatches(index, query, { langs = LANG_CODES, exclude = [], limit = 12, minScore = 0.5 } = {}) {
    const skip = new Set(exclude);
    return search(index, query, { k: 60, textOnly: true })
        .filter(h => h.score >= minScore && !skip.has(h.chunk.id))
        .slice(0, limit)
        .map(h => passageFrom(h.chunk, langs));
}

// fold.js — how text is compared when the reader searches.
//
// The shlokas and mantras are spelled so an English reader can pronounce them: a dot under the retroflex letters
// (ṇ, ḷ) and a doubled vowel for a long one (Aagama, Shree, Pooja, Saahooṇam). Nobody types either, so
// "arihantanam" has to find "Arihantaaṇam" and "namo" has to find "Ṇamo". Folding, applied to both the text and
// what the reader typed:
//   - lower-cases;
//   - drops the combining marks of LATIN letters (ṇ -> n, ḷ -> l, ā -> a);
//   - writes a doubled vowel as the single letter it stands for (aa -> a, ee/ii -> i, oo/uu -> u).
// Kannada and Devanagari are left exactly as they are (their vowel signs are marks too, and stripping those
// would destroy the words). Both sides are folded the same way, so a normal English word still finds itself
// ("good" and "gud" both fold to "gud").
//
// Folding can shorten the text, so a hit is located with findFolded, which maps it back to the original
// characters (core/search.js cuts its excerpt there).

const LATIN_WITH_MARKS = /[\u00c0-\u024f\u1e00-\u1eff]/;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const COMBINING_MARK = /[\u0300-\u036f]/;
const LONG_VOWEL = { aa: 'a', ee: 'i', ii: 'i', oo: 'u', uu: 'u' };

// { text, starts, ends }: the folded text, and for each folded character where it begins and ends in the original.
function foldWithMap(source) {
    const original = String(source == null ? '' : source);
    const chars = [], starts = [], ends = [];
    let at = 0;
    for (const ch of original) {
        const from = at, to = at + ch.length;
        at = to;
        for (const piece of ch.toLowerCase()) {
            if (COMBINING_MARK.test(piece)) continue;
            const folded = LATIN_WITH_MARKS.test(piece) ? piece.normalize('NFD').replace(COMBINING_MARKS, '') : piece;
            for (const f of folded) { chars.push(f); starts.push(from); ends.push(to); }
        }
    }
    // Doubled vowels, left to right ("aaa" is one long a and a short one).
    let text = '';
    const outStarts = [], outEnds = [];
    for (let i = 0; i < chars.length; i++) {
        const pair = chars[i] + (chars[i + 1] || '');
        if (LONG_VOWEL[pair]) {
            text += LONG_VOWEL[pair]; outStarts.push(starts[i]); outEnds.push(ends[i + 1]);
            i += 1;
        } else {
            text += chars[i]; outStarts.push(starts[i]); outEnds.push(ends[i]);
        }
    }
    return { text, starts: outStarts, ends: outEnds };
}

export function foldForSearch(text) {
    return foldWithMap(text).text;
}

/**
 * Where `foldedQuery` (already folded) occurs in `text`, as { index, length } in the ORIGINAL text, or null.
 * The match always covers whole original characters, so "sahunam" in "Saahooṇam" gives the whole word.
 */
export function findFolded(text, foldedQuery) {
    if (!foldedQuery) return null;
    const { text: folded, starts, ends } = foldWithMap(text);
    const at = folded.indexOf(foldedQuery);
    if (at < 0) return null;
    const lastFolded = at + [...foldedQuery].length - 1;
    const index = starts[at];
    return { index, length: ends[lastFolded] - index };
}

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, { foldForSearch, findFolded });

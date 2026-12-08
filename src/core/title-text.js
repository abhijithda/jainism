// title-text.js — the text of a title-style insert page (cover, section divider, front-matter page), shared by
// book view and scroll view so both draw it the same way.
//
//   dash
//   lines of the first language
//   dash          <- only between languages, and only on a page without a picture (`separate`)
//   lines of the second language
//   dash
//
// The dash above and below is the page's frame and is always drawn; the dash between languages echoes the thin
// line a normal block draws between its languages.

/** [{lang, lines}] for each of `langs` that has at least one non-blank line in `block`, in the order of `langs`. */
export function titleTextGroups(block, langs) {
    return (langs || [])
        .map(lang => ({ lang, lines: ((block && block.content && block.content[lang]) || []).filter(l => typeof l === 'string' && l.trim()) }))
        .filter(g => g.lines.length > 0);
}

// Three or more lines step the font down so a longer text still fits the page (see book-view.css).
const MANY_LINES = 3;

/**
 * @param {object} block  the insert's block (block.content.<lang> = array of lines)
 * @param {string[]} langs  the languages to draw
 * @param {{separate?: boolean}} [opts]  separate: draw a dash between languages
 * @returns {HTMLElement}
 */
export function buildTitleTextWrap(block, langs, { separate = false } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'title-style-text-wrap';
    const rule = extra => {
        const r = document.createElement('div');
        r.className = 'title-style-text-rule' + (extra ? ' ' + extra : '');
        return r;
    };

    wrap.appendChild(rule());
    let count = 0;
    titleTextGroups(block, langs).forEach((group, i) => {
        if (i > 0 && separate) wrap.appendChild(rule('title-style-lang-sep'));
        group.lines.forEach(line => {
            const el = document.createElement('div');
            el.className = `title-style-text-line lang-${group.lang}`;
            el.textContent = line;
            wrap.appendChild(el);
            count += 1;
        });
    });
    wrap.appendChild(rule());
    if (count >= MANY_LINES) wrap.classList.add('many-lines');
    return wrap;
}

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, { titleTextGroups, buildTitleTextWrap });

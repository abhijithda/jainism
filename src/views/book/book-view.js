// book-view.js — Book spread view powered by CSS Multi-column Layout.

import { createVideoCard, appendLinkedText } from '../../core/media.js';
import { hydrateIcons } from '../../core/icons.js';
import { initBookZoom } from './book-zoom.js';
import { getBookTitle } from '../../core/book-title.js';
import { getReadBlocks, isBlockTrackable, countTrackableBlocks, updateProgressDisplay } from '../../core/read-tracking.js';
import { buildReadTick } from '../../core/read-tick.js';
import { buildShareButton } from '../../core/share-ui.js';
import { formatIdForDisplay, resolveReference, buildBlockIndex, classifyInsert, langsWithText, imageUrl } from '../../core/blocks.js';
import { buildTitleTextWrap, titleTextGroups } from '../../core/title-text.js';
import { isModalOpen } from '../../core/esc-layers.js';
import { readText, writeText } from '../../core/storage.js';

const state = {
    data: [],
    blockById: {},
    itemById: {},
    totalBlockCount: 0,
    currentSpread: 0,
    activeLangs: ['kn', 'en']
};

// ── Pages per spread ──────────────────────────────────────────────────────
// Two on a normal screen (a real double-page spread), one on a phone in
// Dynamic paper size. Must stay in step with the `@media screen and (max-width: 700px)` block at the
// end of book-view.css. matchMedia is missing in jsdom (the unit tests), where
// this falls back to the desktop two-page behaviour.
//
// One more case: a side panel (Ask AI or Study) is open beside the book and leaves too little room for two pages
// (core/panel-layout.js sets body.panel-single). Then Dynamic shows one page, laid out like the phone, from the
// mirrored `body.panel-single` block at the end of book-view.css.
const SINGLE_PAGE_QUERY = '(max-width: 700px)';

function pagesPerSpread() {
    if (typeof window === 'undefined') return 2;
    // A4 / A3 are a deliberate real-paper preview: keep the two-page spread
    // (and let it scroll sideways) exactly as on desktop. Only Dynamic adapts.
    const paper = document.body && document.body.dataset ? document.body.dataset.paperSize : 'dynamic';
    const realPaper = paper === 'a4' || paper === 'a3';
    if (!realPaper && document.body && document.body.classList.contains('panel-single')) return 1;
    if (typeof window.matchMedia !== 'function') return 2;
    if (!window.matchMedia(SINGLE_PAGE_QUERY).matches) return 2;
    return realPaper ? 2 : 1;
}

// The saved position means something different in each mode (a spread of two
// pages vs a single page), so each mode keeps its own.
function storageKey(ppp = pagesPerSpread()) {
    return ppp === 1 ? 'bookPage' : 'bookSpread';
}

function saveSpread() {
    writeText(storageKey(), state.currentSpread);
}

// ── Card factory (VERBATIM from your original code) ───────────────────────
function createBookCard(entry, activeLangs, readBlocks) {
    const { item, block, showExcerpt } = entry;

    const card = document.createElement('div');
    card.className = `book-card ${item.type}${block.type && block.type !== item.type ? ' ' + block.type : ''}`;
    card.id = `book-${block.id}`;

    if (showExcerpt && item.references) {
        item.references.forEach(refId => {
            const refBlock = resolveReference(refId, state.blockById, state.itemById);
            if (!refBlock) return;
            const strip = document.createElement('div');
            strip.className = 'book-excerpt';
            const refLabel = document.createElement('span');
            refLabel.className = 'book-ref';
            refLabel.textContent = `Ref: ${formatIdForDisplay(refBlock)}`;
            strip.appendChild(refLabel);
            // The first chosen language the referred block actually has: some have English only, and must not show blank.
            const previewLang = langsWithText(refBlock, activeLangs)[0];
            const previewLines = previewLang ? refBlock.content[previewLang] : [];
            if (previewLines.length) {
                const preview = document.createElement('span');
                preview.className = 'book-excerpt-preview';
                const text = previewLines.join(' ');
                preview.textContent = text.length > 80 ? text.slice(0, 80) + '…' : text;
                strip.appendChild(preview);
            }
            // The whole strip is the link: tap (or Enter / Space) turns to the referred block.
            strip.setAttribute('role', 'button');
            strip.tabIndex = 0;
            strip.title = `Go to ${formatIdForDisplay(refBlock)}`;
            strip.addEventListener('click', () => jumpToBookReference(refBlock.id));
            strip.addEventListener('keydown', e => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                jumpToBookReference(refBlock.id);
            });
            card.appendChild(strip);
        });
    }

    const bid = document.createElement('span');
    bid.className = 'book-bid';
    bid.textContent = formatIdForDisplay(block);
    card.appendChild(bid);

    const langLines = langsWithText(block, activeLangs);
    langLines.forEach((lang, i) => {
        const line = document.createElement('div');
        line.className = `book-lang-line lang-${lang}`;
        line.dataset.lang = lang;
        appendLinkedText(line, block.content[lang].join('\n'));
        card.appendChild(line);
        if (i < langLines.length - 1) {
            const sep = document.createElement('div');
            sep.className = 'book-lang-sep';
            card.appendChild(sep);
        }
    });

    // Same markup as scroll view (.media-wrap > .video-card + .qr-code),
    // so the play badge, thumbnail and QR are styled by one set of rules;
    // only the LAYOUT differs per view (see ".book-card .media-wrap" in
    // book-view.css). Visibility follows the body.show-videos / show-qrs
    // classes, exactly as in scroll view.
    (block.videos || []).forEach(v => card.insertAdjacentHTML('beforeend', createVideoCard(v.url)));

    if (block.images && block.images.length > 0) {
        block.images.forEach(img => {
            const wrap = document.createElement('div');
            wrap.className = 'book-image-wrap';
            const imgEl = document.createElement('img');
            imgEl.src = imageUrl(img.src);
            imgEl.alt = img.caption?.[activeLangs[0]] || img.caption?.kn || img.caption?.en || '';
            imgEl.className = 'book-image';
            wrap.appendChild(imgEl);

            const availCaps = Object.entries(img.caption || {}).filter(([, v]) => v && v.trim());
            if (availCaps.length > 0) {
                const langsToShow = activeLangs.filter(lang => img.caption?.[lang]?.trim());
                (langsToShow.length > 0 ? langsToShow : [availCaps[0][0]]).forEach(lang => {
                    const cap = img.caption[lang];
                    if (!cap) return;
                    const capEl = document.createElement('p');
                    capEl.className = `book-image-caption lang-${lang}`;
                    capEl.textContent = cap;
                    wrap.appendChild(capEl);
                });
            }
            card.appendChild(wrap);
        });
    }

    // Read tick — only for trackable blocks (has text or video). A block
    // with neither (e.g. an inline image-only block) has nothing to mark
    // read; see read-tracking.js's isBlockTrackable for the shared rule.
    if (isBlockTrackable(block)) {
        card.appendChild(buildReadTick(block, {
            isRead: readBlocks.has(block.id),
            totalBlockCount: state.totalBlockCount,
        }));
    }

    card.appendChild(buildShareButton({ blockId: block.id }));

    return card;
}
// ── Insert pages (cover, dividers, front matter, plain photos) ─────────────
// `langs` is the set of languages to draw: normally the reader's active ones, or a single one when a text page
// is split by language (see fitTextInserts). `cardId` overrides the DOM id (the extra pages of a split).
function createInsertCard(item, langs, cardId) {
    const { block: insertBlock, image: imgData, kind, showId } = classifyInsert(item, langs);
    const titleStyle = kind === 'title'; // block.content present -> big style

    const card = document.createElement('div');
    card.className = `book-card ${titleStyle ? 'title-style-page' : 'standalone-image'}`;
    card.id = cardId || `book-${item.id}`;

    // Same id badge every normal card gets (see createBookCard's
    // `bid` below) — suppressed only by `hideId: true` (meant for
    // the front cover), matching scroll view's id-badge rule
    // exactly. An earlier version never rendered this badge at all
    // for inserts, in either style, which was a book-view-only
    // regression once scroll view's badge was restored.
    if (showId) {
        const bid = document.createElement('span');
        bid.className = 'book-bid';
        bid.textContent = formatIdForDisplay(insertBlock);
        card.appendChild(bid);
    }

    if (imgData) {
        const wrap = document.createElement('div');
        wrap.className = titleStyle ? 'book-image-wrap title-style-image-wrap' : 'book-image-wrap';
        const imgEl = document.createElement('img');
        imgEl.src = imageUrl(imgData.src);
        imgEl.className = titleStyle ? 'book-image title-style-image' : 'book-image';
        wrap.appendChild(imgEl);

        if (!titleStyle) {
            // Small per-image caption — the old plain "images" look.
            langs.forEach(lang => {
                const capText = imgData.caption?.[lang];
                if (capText && capText.trim()) {
                    const capEl = document.createElement('p');
                    capEl.className = `book-image-caption lang-${lang}`;
                    capEl.textContent = capText;
                    wrap.appendChild(capEl);
                }
            });
        }

        card.appendChild(wrap);
    }

    // block.content.<lang> is an array of lines/paragraphs, so an
    // insert's title-style text can span multiple lines just as
    // easily as a single short title. A page without a picture also
    // gets a short dash between its languages.
    if (titleStyle) {
        card.appendChild(buildTitleTextWrap(insertBlock, langs, { separate: !imgData }));
        // A text-only page is measured against the page after layout (fitTextInserts): when its languages don't fit
        // together they are shown one per page, and when one language alone is still too tall it is shrunk to fit.
        if (!imgData) card.dataset.fitItem = item.id;
    }
    return card;
}

// The height a title-style page can give its text (its own height less padding), or 0 before layout (e.g. jsdom).
function pageRoom(card) {
    if (!(card.clientHeight > 0)) return 0;
    const cs = getComputedStyle(card);
    return card.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
}

// Does the text of a title-style page need more room than the page has? (Always false before layout.)
function insertOverflows(card) {
    const wrap = card.querySelector('.title-style-text-wrap');
    const room = pageRoom(card);
    return !!wrap && room > 0 && wrap.offsetHeight > room + 1;
}

// The smallest the text of a page is ever shrunk to (a share of its normal size). Below this it would be
// unreadable, so a page that still doesn't fit is left as it is rather than made tiny.
export const MIN_TEXT_SCALE = 0.6;

// Shrinks the text of a page that is too tall (font size and the gaps between lines, via --ts-scale in
// book-view.css) until it fits, down to MIN_TEXT_SCALE. Lines don't shrink in proportion to the font because of
// the fixed minimum size of the font, so it measures again and corrects a few times.
function shrinkToFit(card) {
    const wrap = card.querySelector('.title-style-text-wrap');
    if (!wrap) return;
    wrap.style.removeProperty('--ts-scale');
    for (let i = 0; i < 5; i++) {
        const room = pageRoom(card);
        const height = wrap.offsetHeight;
        if (!(room > 0) || height <= room + 1) return;
        const now = parseFloat(wrap.style.getPropertyValue('--ts-scale')) || 1;
        const next = Math.max(MIN_TEXT_SCALE, now * (room / height) * 0.98);
        if (next >= now) return;
        wrap.style.setProperty('--ts-scale', next.toFixed(3));
    }
}

// A text-only insert (e.g. the Namokara list, 17 lines per language) can be too tall for one page. Cutting it
// off is never acceptable, and shrinking two languages into one page makes them unreadable, so when the
// languages don't fit together each gets its own page, in the order of the active languages. When they fit
// together they stay on one page. A page that is still too tall (one language, or a short window) is shrunk a
// little (shrinkToFit). Rebuilds each such page from scratch, so it also merges a split back when the page has
// become big enough (a taller window).
export function fitTextInserts(columns = document.getElementById('book-columns')) {
    if (!columns) return;
    const cards = [...columns.querySelectorAll('.title-style-page[data-fit-item]')];
    const done = new Set();
    cards.forEach(first => {
        const id = first.dataset.fitItem;
        if (done.has(id)) return;
        done.add(id);
        const item = state.itemById[id];
        if (!item) return;
        const pieces = cards.filter(c => c.dataset.fitItem === id);
        let result = [createInsertCard(item, state.activeLangs)];
        first.before(result[0]);
        pieces.forEach(c => c.remove());
        if (insertOverflows(result[0])) {
            const { block } = classifyInsert(item, state.activeLangs);
            const groups = titleTextGroups(block, state.activeLangs);
            if (groups.length > 1) {
                const parts = groups.map((g, i) =>
                    createInsertCard(item, [g.lang], i === 0 ? undefined : `book-${item.id}-${g.lang}`));
                result[0].replaceWith(...parts);
                result = parts;
            }
            result.forEach(shrinkToFit);
        }
    });
}

// Runs the fit when the page size, text size or languages changed since the last time (and the book is on
// screen at all: a hidden book has no size to measure). Returns true when it ran.
function refitInserts() {
    const spread = document.getElementById('book-spread');
    const columns = document.getElementById('book-columns');
    if (!spread || !columns || !(spread.clientHeight > 0)) return false;
    const scale = getComputedStyle(spread).getPropertyValue('--font-scale');
    const key = `${spread.clientWidth}x${spread.clientHeight}|${scale}|${state.activeLangs.join()}|${pagesPerSpread()}`;
    if (key === state.fitKey) return false;
    state.fitKey = key;
    fitTextInserts(columns);
    return true;
}

// ── View population ───────────────────────────────────────────────────────
function populateBookColumns() {
    const columns = document.getElementById('book-columns');
    if (!columns) return;
    columns.innerHTML = '';
    state.fitKey = null;   // fresh cards: measure them again
    const readBlocks = getReadBlocks();

    state.data.forEach(item => {
        // --- 0. HANDLE "insert" ITEMS ---
        // The front cover, section dividers, plain standalone photos and
        // pure blank pages are one item type; core/blocks.js's
        // classifyInsert() tells them apart (title / photo / blank). Each is
        // forced onto its own column, so it never shares a page with
        // anything else. See createInsertCard.
        if (item.type === 'insert') {
            columns.appendChild(createInsertCard(item, state.activeLangs));
            return;
        }

        // --- 1. HANDLE STANDARD Q&A / SHLOKA CARDS ---
        const refs = item.references || [];
        item.blocks.forEach((block, blockIdx) => {
            const showExcerpt = blockIdx === 0 && refs.length > 0;
            const entry = { item, block, showExcerpt };
            columns.appendChild(createBookCard(entry, state.activeLangs, readBlocks));
        });
    });
}

// ── Reading position, by content ─────────────────────────────────────────
// A page number means nothing across layouts (a phone page holds far less than
// a desktop spread), so besides the page index we remember WHICH CARD the reader
// is looking at: the first card that starts on the current spread, or, when the
// spread only holds the tail of a long card, the last card that started before
// it. After the layout changes (rotate, resize) we jump to the spread that now
// contains that card. Uses offsetLeft, which ignores the
// sliding transform.
function findAnchorId(columns, spreadWidth, spreadIndex) {
    if (!columns || !(spreadWidth > 0)) return null;
    const start = spreadIndex * spreadWidth;
    const end = start + spreadWidth;
    let before = null;
    for (const card of columns.querySelectorAll('.book-card')) {
        const left = card.offsetLeft;
        if (left >= start - 1 && left < end) return card.id || null;
        if (left < start) before = card;
        else break;
    }
    return before ? (before.id || null) : null;
}

// A fingerprint of how the pages are laid out right now (page size and how many columns the book makes). When it
// changes the same page number holds different content, so the reader is re-anchored to the card they were on.
function layoutKeyOf(spread, columns) {
    return spread && columns ? `${spread.clientWidth}x${spread.clientHeight}:${columns.scrollWidth}` : '';
}

// ── Spread rendering & Navigation ─────────────────────────────────────────
export function renderCurrentSpread() {
    const columns = document.getElementById('book-columns');
    const spread = document.getElementById('book-spread');
    const info = document.getElementById('book-spread-info');
    
    // Grab our new footer elements
    const leftNum = document.getElementById('book-page-num-left');
    const rightNum = document.getElementById('book-page-num-right');
    
    if (!columns || !spread) return;

    refitInserts();   // may add or remove pages, so before the page count below

    const spreadWidth = spread.clientWidth;
    const totalSpreads = Math.max(1, Math.ceil(columns.scrollWidth / spreadWidth));

    if (state.currentSpread >= totalSpreads) state.currentSpread = totalSpreads - 1;
    if (state.currentSpread < 0) state.currentSpread = 0;

    columns.style.transform = `translateX(-${state.currentSpread * spreadWidth}px)`;
    state.anchorId = findAnchorId(columns, spreadWidth, state.currentSpread);
    state.layoutKey = layoutKeyOf(spread, columns);

    // Cover spread (spread 0, when present) is a title page: no running
    // head/footer, no page number — matching how a real printed book
    // treats its title page. Numbering for every spread after it shifts
    // back by one spread so the first real content page still reads "1".
    const onCoverSpread = state.hasCoverPage && state.currentSpread === 0;
    spread.classList.toggle('cover-spread', onCoverSpread);
    const spreadOffset = state.hasCoverPage ? 1 : 0;
    const ppp = pagesPerSpread();
    const numberedSpreads = Math.max(0, totalSpreads - spreadOffset);
    const totalNumberedPages = numberedSpreads * ppp;

    // Actual page numbers (first numbered spread = pages 1 & 2, or just 1 on
    // a phone, where each spread is a single page)
    const leftPage = ((state.currentSpread - spreadOffset) * ppp) + 1;
    const rightPage = leftPage + 1;

    if (leftNum) leftNum.textContent = onCoverSpread ? '' : leftPage;
    if (rightNum) rightNum.textContent = (onCoverSpread || ppp === 1) ? '' : rightPage;
    if (info) info.textContent = onCoverSpread ? '' : `(of ${totalNumberedPages})`;

    // Sync the input box with the current page ---
    const jumpInput = document.getElementById('book-jump-input');
    // Only update if the user isn't currently typing in it
    if (jumpInput && document.activeElement !== jumpInput) {
        jumpInput.value = onCoverSpread ? '' : leftPage;
    }

    const prevBtn = document.getElementById('book-prev');
    const nextBtn = document.getElementById('book-next');
    if (prevBtn) prevBtn.disabled = state.currentSpread <= 0;
    if (nextBtn) nextBtn.disabled = state.currentSpread >= totalSpreads - 1;

    // The thin line under the bar: how far through the book this spread is.
    const fill = document.getElementById('book-progress-fill');
    if (fill) fill.style.width = `${totalSpreads > 1 ? Math.round(((state.currentSpread + 1) / totalSpreads) * 100) : 100}%`;

}

export function goToPrevSpread() {
    if (state.currentSpread <= 0) return;
    state.currentSpread--;
    renderCurrentSpread();
    saveSpread();
}

export function goToNextSpread() {
    state.currentSpread++;
    renderCurrentSpread();
    saveSpread();
}

export function goToFirstSpread() {
    if (state.currentSpread <= 0) return;
    state.currentSpread = 0;
    renderCurrentSpread();
    saveSpread();
}

export function goToLastSpread() {
    state.currentSpread = Number.MAX_SAFE_INTEGER;     // renderCurrentSpread() clamps it to the last spread
    renderCurrentSpread();
    saveSpread();
}

export function jumpToPage(pageNumber) {
    // Translate the desired (real, numbered) Page Number back into a
    // Spread Index — offset by the cover's own spread when present, since
    // "page 1" is the first spread *after* the unnumbered cover. Typing 0
    // (the cover has no number of its own to type) jumps to the cover.
    const spreadOffset = state.hasCoverPage ? 1 : 0;
    if (state.hasCoverPage && pageNumber <= 0) {
        state.currentSpread = 0;
    } else {
        state.currentSpread = spreadOffset + Math.max(0, Math.floor((pageNumber - 1) / pagesPerSpread()));
    }
    renderCurrentSpread();
    saveSpread();
}

/**
 * Turns to the spread that holds a block's card and flashes it, so a link from
 * elsewhere (the AI assistant's citations) lands in the view the reader is
 * already using. Returns false when the book has no card for it (e.g. the
 * block has no text in the selected languages).
 */
export function jumpToBlock(blockId) {
    const columns = document.getElementById('book-columns');
    const spread = document.getElementById('book-spread');
    if (!columns || !spread) return false;
    const card = document.getElementById(`book-${blockId}`);
    if (!card) return false;
    const spreadWidth = spread.clientWidth;
    if (!(spreadWidth > 0)) return false;
    state.currentSpread = Math.max(0, Math.floor(card.offsetLeft / spreadWidth));
    renderCurrentSpread();
    saveSpread();
    card.classList.add('jump-highlight');
    setTimeout(() => card.classList.remove('jump-highlight'), 1800);
    return true;
}

// ── Reference links, and the way back ─────────────────────────────────────
// The button is shared with Scroll view (#back-to-message, index.html); app.js sends its click to the view on screen.
// Remembered by card, not page number, so it still lands right after a resize.
let backStack = [];

function showBackButton(show) {
    const btn = document.getElementById('back-to-message');
    if (btn) btn.style.display = show ? 'block' : 'none';
}

export function jumpToBookReference(blockId) {
    const from = { id: state.anchorId, spread: state.currentSpread };
    if (!jumpToBlock(blockId)) return;   // no card for it in the chosen languages: stay put
    backStack.push(from);
    showBackButton(true);
}

export function goBackInBook() {
    const from = backStack.pop();
    if (from) {
        const id = from.id?.replace(/^book-/, '');
        if (!id || !jumpToBlock(id)) {
            state.currentSpread = from.spread;
            renderCurrentSpread();
            saveSpread();
        }
    }
    showBackButton(backStack.length > 0);
}

// ── Search ────────────────────────────────────────────────────────────────
// ── Print ─────────────────────────────────────────────────────────────────
// (Video / QR visibility needs no code here: it is the body.show-videos /
// body.show-qrs classes that header.js's updateMediaVisibility() maintains,
// same as scroll view.)

// Stub function to prevent errors from your existing app.js calls
export function renderPrintBook() { }

export function onBookLangChange(activeLangs) {
    state.activeLangs = activeLangs;
    populateBookColumns();
    // Allow CSS engine to reflow the columns before resetting bounds
    setTimeout(renderCurrentSpread, 100);
}

// ── Init ──────────────────────────────────────────────────────────────────
export function initBookView(data, activeLangs, containerId = 'book-container') {
    const container = document.getElementById(containerId);
    if (!container) return;

    state.data = data;
    state.activeLangs = activeLangs;
    state.containerId = containerId;
    ({ blockById: state.blockById, itemById: state.itemById } = buildBlockIndex(data));
    state.totalBlockCount = countTrackableBlocks(data);
    backStack = [];
    showBackButton(false);
    // A cover item, when present, is always the very first entry and always
    // occupies exactly one spread (image page + title page) — see
    // populateBookColumns. Page numbering treats it like a real book's
    // title page: unnumbered, with the first real content page starting
    // at "1" rather than "3".
    state.hasCoverPage = data[0]?.type === 'insert';

    // Added the static footers to the HTML!
    container.innerHTML = `
        <div class="book-shell">
            <div class="book-spread" id="book-spread">
                <div class="book-spine"></div>
                <div class="book-static-head left"></div>
                <div class="book-static-head right"></div>

                <div class="book-columns" id="book-columns"></div>

                <div class="book-static-foot left" id="book-page-num-left"></div>
                <div class="book-static-foot right" id="book-page-num-right"></div>
            </div>
        </div>

        <div class="book-nav">
            <div class="book-nav-side">
                <button class="book-nav-btn" id="book-prev" aria-label="Previous page"><span class="ic" data-icon="chevron-left"></span><span class="book-nav-text">Prev</span></button>
            </div>
            <div class="book-jump">
                <span class="book-jump-label">Page</span>
                <input type="number" id="book-jump-input" min="1" placeholder="1" title="Jump to page" aria-label="Page number">
                <span class="book-jump-label" id="book-spread-info"></span>
                <button class="book-jump-go" id="book-jump-go">Go</button>
            </div>
            <div class="book-nav-side book-nav-side--end">
                <button class="book-nav-btn" id="book-next" aria-label="Next page"><span class="book-nav-text">Next</span><span class="ic" data-icon="chevron-right"></span></button>
                <div class="book-zoom">
                    <button class="book-nav-btn book-zoom-btn" id="book-zoom-btn" aria-haspopup="true" aria-expanded="false" aria-controls="book-zoom-menu" aria-label="View size" title="View size"><span class="ic" data-icon="zoom-in-area"></span></button>
                    <div class="book-zoom-menu" id="book-zoom-menu" role="menu" aria-label="View size" hidden>
                        <button type="button" class="book-zoom-row" role="menuitemradio" aria-checked="false" data-zoom="page"><span class="ic" data-icon="viewport-tall"></span><span>Fit both pages</span><span class="ic book-zoom-check" data-icon="check"></span></button>
                        <button type="button" class="book-zoom-row" role="menuitemradio" aria-checked="false" data-zoom="width"><span class="ic" data-icon="viewport-wide"></span><span>Fit width</span><span class="ic book-zoom-check" data-icon="check"></span></button>
                        <button type="button" class="book-zoom-row" role="menuitemradio" aria-checked="true" data-zoom="actual"><span class="ic" data-icon="zoom-scan"></span><span>100%</span><em>actual size</em><span class="ic book-zoom-check" data-icon="check"></span></button>
                        <div class="book-zoom-step">
                            <button type="button" data-step="-1" aria-label="Smaller"><span class="ic" data-icon="minus"></span></button>
                            <b id="book-zoom-pct">100%</b>
                            <button type="button" data-step="1" aria-label="Bigger"><span class="ic" data-icon="plus"></span></button>
                        </div>
                    </div>
                </div>
            </div>
            <div class="book-progress" aria-hidden="true"><i id="book-progress-fill"></i></div>
        </div>`;
    hydrateIcons(container);

    // Running heads: the title comes from data.json, never hard-coded.
    const bookTitle = getBookTitle(data);
    container.querySelector('.book-static-head.left').textContent = bookTitle.kn.title;
    container.querySelector('.book-static-head.right').textContent = bookTitle.en.title;

    document.getElementById('book-prev').addEventListener('click', goToPrevSpread);
    document.getElementById('book-next').addEventListener('click', goToNextSpread);

    const jumpInput = document.getElementById('book-jump-input');
    const jumpGo = document.getElementById('book-jump-go');
    const doJump = () => { const v = parseInt(jumpInput.value, 10); if (!isNaN(v)) jumpToPage(v); };
    jumpGo.addEventListener('click', doJump);
    jumpInput.addEventListener('keydown', e => { if (e.key === 'Enter') doJump(); });

    jumpInput.addEventListener('focus', () => {
        jumpInput.value = ''; 
    });
    jumpInput.addEventListener('blur', () => {
        if (jumpInput.value === '') {
            const spreadOffset = state.hasCoverPage ? 1 : 0;
            jumpInput.value = ((state.currentSpread - spreadOffset) * pagesPerSpread()) + 1;
        }
    });

    populateBookColumns();
    updateProgressDisplay(getReadBlocks(), state.totalBlockCount);
    state.mode = pagesPerSpread();
    state.currentSpread = parseInt(readText(storageKey(), '0'), 10);
    if (!Number.isFinite(state.currentSpread) || state.currentSpread < 0) state.currentSpread = 0;
    attachSwipe(document.getElementById('book-spread'));

    initBookZoom({ reflow: reflowBookView });
    setTimeout(renderCurrentSpread, 150);
}

// ── Touch: swipe left/right to turn the page ──────────────────────────────
// Only a clearly horizontal drag counts (wider than 50px and more sideways
// than down), so reading by scrolling, pinch-zoom and text selection are
// untouched. touch-action: pan-y on .book-spread (CSS) leaves vertical
// scrolling to the browser.
const SWIPE_MIN_PX = 50;

export function attachSwipe(el) {
    if (!el) return;
    let startX = 0, startY = 0, tracking = false;
    el.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) { tracking = false; return; }
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
    }, { passive: true });
    el.addEventListener('touchend', e => {
        if (!tracking) return;
        tracking = false;
        const t = e.changedTouches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if (dx < 0) goToNextSpread(); else goToPrevSpread();
    }, { passive: true });
    el.addEventListener('touchcancel', () => { tracking = false; }, { passive: true });
}

// Crossing the phone breakpoint (rotate, resize, fold) changes what one
// "spread" is and re-flows every page. Keep the reader on the same CONTENT:
// land on the spread that now holds the card they were reading (state.anchorId,
// recorded by renderCurrentSpread under the old layout).
function syncModeAfterResize() {
    refitInserts();   // a new page size can split or merge text pages; do it before measuring where the reader is
    const ppp = pagesPerSpread();
    const spread = document.getElementById('book-spread');
    const columns = document.getElementById('book-columns');
    if (state.mode) {
        // The pages hold different content when the mode changed (phone <-> desktop) or when the page size changed
        // (window height, paper size, text size, View size). Then the reader stays on the same content, not the same
        // page number. When nothing changed this is skipped, so resizing never nudges the reader.
        const key = layoutKeyOf(spread, columns);
        const changed = state.mode !== ppp || (state.layoutKey && key && key !== state.layoutKey);
        state.mode = ppp;
        const anchor = state.anchorId ? document.getElementById(state.anchorId) : null;
        if (changed && anchor && spread && spread.clientWidth > 0) {
            // +1: a card may start a pixel before its spread (see findAnchorId), and must still count as on it
            state.currentSpread = Math.max(0, Math.floor((anchor.offsetLeft + 1) / spread.clientWidth));
        }
        saveSpread();
    }
    renderCurrentSpread();
}

/** Called by book-zoom.js after it changes how big the pages are shown: stay on the same content. */
export function reflowBookView() {
    syncModeAfterResize();
}

// One pending re-layout at a time: a window drag fires dozens of resize events, and each used to queue its own
// pass (measure, re-anchor, re-render). Now the last event wins, 150ms after things settle.
let resyncTimer = null;
function scheduleResync() {
    clearTimeout(resyncTimer);
    resyncTimer = setTimeout(syncModeAfterResize, 150);
}

// Auto-recalculate the sliding distance if user resizes the window
window.addEventListener('resize', scheduleResync);

// A paper-size or font-scale change resizes/rescales the page just like a
// window resize would (see header.js's notifyLayoutChanged()), but doesn't
// fire a native 'resize' event on its own — listen for the explicit signal
// too so pagination (spread width, total page count) doesn't go stale.
window.addEventListener('pooja:layout-changed', scheduleResync);

// Registered once, at module scope — NOT inside initBookView. That function
// can run more than once in a session (e.g. re-rendering on every view-toggle
// click, so read-state stays in sync between views — see app.js), and a
// listener registered inside it would stack a new one on every call instead
// of replacing the last, causing a single arrow-key press to advance
// multiple spreads at once. state.containerId is set by the most recent
// initBookView call; checked dynamically here rather than captured in a
// closure at registration time, for the same reason.
document.addEventListener('keydown', e => {
    const c = document.getElementById(state.containerId || 'book-container');
    if (!c || !c.classList.contains('active')) return;
    // Arrow keys belong to whatever is being typed in (the search bar, the page box, the assistant and
    // study panels' answer boxes: moving the caret must not turn the page), to a control that already
    // handled the key (the panel's resize handle), and to the browser when a modifier is held (Alt+Left = Back).
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isModalOpen()) return;     // a dialog is open (the "?" list, share, video): PgUp/PgDn scroll it and the page behind stays put
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') goToPrevSpread();
    if (e.key === 'ArrowRight' || e.key === 'PageDown') goToNextSpread();
    if (e.key === 'Home') { e.preventDefault(); goToFirstSpread(); }
    if (e.key === 'End') { e.preventDefault(); goToLastSpread(); }
});

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, {
        initBookView, renderCurrentSpread,
        goToPrevSpread, goToNextSpread, goToFirstSpread, goToLastSpread, jumpToPage,
        onBookLangChange, renderPrintBook, attachSwipe, fitTextInserts,
        jumpToBookReference, goBackInBook,
    });
}
// app.js — Entry point. Composes all modules.
// Loaded via <script type="module" src="app.js"> in index.html.
// Both views share the same header; settings apply to whichever view is active.

import { renderScrollView, goBackToMessage, jumpToReference } from './views/scroll/scroll-view.js';
import { initBookView, onBookLangChange, jumpToBlock } from './views/book/book-view.js';
import { initHeaderControls, applySettings, updateMediaVisibility, getActiveLangs, applyPaperSize, peekHeader } from './header/header.js';
import { initHomeControls, refreshHomeView } from './home/home.js';
import { initOffline } from './core/offline.js';
import { getViewMode, rememberViewMode, getLastScreen, rememberLastScreen, getScrollPosition, rememberScrollPosition } from './core/nav-state.js';
import { installVideoModal, openVideoModal } from './core/video-modal.js';
import { initAi, askWith, collapseToPill, revealTargetWhenSettled, openDrawer } from './ai/ai-panel.js';
import { createIndex, loadSynonyms } from './ai/retrieval.js';
import { hydrateIcons } from './core/icons.js';
import { initSkipLink } from './header/skip-link.js';
import { initOmnibox } from './header/omnibox.js';
import { initProgressButton } from './header/progress-button.js';
import { initStudy, openStudy, closeStudy, refreshStudyLog } from './study/study-panel.js';
import { initShortcuts } from './core/shortcuts-ui.js';
import { initSync } from './sync/index.js';
import { loadStudyConfig } from './study/study-config.js';
import { buildBlockIndex } from './core/blocks.js';
import { getBookTitle, joinTitle, bookHeaderTitle } from './core/book-title.js';
import { parseShareHash, resolveShared } from './core/share.js';
import { setShareData } from './core/share-ui.js';
import { getReadBlocks, saveReadBlocks, pruneUnknownReadIds, countTrackableBlocks, updateProgressDisplay } from './core/read-tracking.js';

let data;
const scrollContainer = () => document.getElementById('scroll-container');

// ── Home (landing page) ──────────────────────────────────────────────────
// Home is not a third value of viewMode — book/scroll stay the only
// two states that get remembered, and print/title logic only ever sees
// those. Home is just an extra layer shown on top: visible at boot and
// whenever the header's icon is clicked, hidden the moment either real
// view is opened.
//
// currentScreen tracks what's on screen *right now*, in memory — used to
// scope the scroll listener below so Home/book scrolling never overwrites
// scroll view's saved scroll position (see that listener's comment).
let currentScreen = null;

// Every place that changes which of the three areas (home/book/scroll)
// is visible goes through this one function, so there is exactly one
// source of truth for "what's on screen right now" — no separate
// show/hide pair that can fall out of sync with each other.
function setActiveScreen(screen) {
    currentScreen = screen;

    const home = document.getElementById('home-view');
    const book = document.getElementById('book-container');
    const cont = document.getElementById('scroll-container');
    if (home) home.style.display = screen === 'home' ? 'block' : 'none';
    if (book) book.style.display = screen === 'book' ? 'flex' : 'none';
    if (cont) cont.style.display = screen === 'scroll' ? 'flex' : 'none';
    if (screen === 'home') refreshHomeView();
    // Only the screen that is showing is the page's one main landmark (a hidden screen must not count as a second one).
    [[home, 'home'], [book, 'book'], [cont, 'scroll']].forEach(([node, name]) => {
        if (!node) return;
        if (name === screen) node.setAttribute('role', 'main'); else node.removeAttribute('role');
    });

    // Selected-state for the nav row: the Home icon and the Book/Scroll
    // toggle buttons are mutually exclusive, so this is the one place that
    // decides which (if any) looks selected — same reasoning as the rest
    // of this function: one source of truth instead of each caller having
    // to remember to update it themselves.
    const homeBtn = document.getElementById('home-btn');
    homeBtn?.classList.toggle('active', screen === 'home');
    if (screen === 'home') homeBtn?.setAttribute('aria-current', 'page'); else homeBtn?.removeAttribute('aria-current');
    document.querySelectorAll('.view-toggle-btn').forEach(btn => {
        const on = btn.dataset.view === screen;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));   // the state, for screen readers (the colour alone says nothing to them)
    });

    // What to restore on the *next* reload is "whatever screen is showing
    // right now" — including Home — which is NOT the same thing as
    // `viewMode` below (that only ever holds book/scroll, for
    // print/title formatting, and deliberately never changes just because
    // Home was opened). Conflating the two was the bug: clicking the Home
    // icon left `viewMode` pointing at whichever real view was open
    // before, so a reload from Home jumped straight back into that view
    // instead of staying on Home.
    rememberLastScreen(screen);
}
function showHome() { setActiveScreen('home'); }

// ── View mode ─────────────────────────────────────────────────────────────
function setViewMode(mode) {
    const book       = document.getElementById('book-container');
    const backBtn    = document.getElementById('back-to-message');

    const isBook = mode === 'book';

    // Visibility of home/book/scroll all goes through setActiveScreen —
    // this just adds the view-specific bits (the .active class some CSS
    // hooks off, title/stylesheet swaps, remembering the choice).
    setActiveScreen(mode);

    if (book)       book.classList.toggle('active', isBook);
    if (backBtn && isBook) backBtn.style.display = 'none';

    // Swap view-specific stylesheets
    const cssScroll = document.getElementById('css-scroll');
    const cssBook       = document.getElementById('css-book');
    if (cssScroll) cssScroll.disabled = isBook;
    if (cssBook)       cssBook.disabled       = !isBook;

    // Dynamically swap the <title> for perfect printing! (Chrome prints it as the page header.)
    // The title comes from data.json (core/book-title.js), never hard-coded here.
    const bookTitle = getBookTitle(data);
    // Book View (Landscape): Kannada at the left, English pushed to the right with Unicode Em Spaces.
    // Scroll View (Portrait): a clean pipe separator for narrower paper.
    document.title = isBook ? bookHeaderTitle(bookTitle) : joinTitle(bookTitle);

    // The .active class on the toggle buttons/Home icon is already handled
    // by setActiveScreen() above — nothing more to do here.
    rememberViewMode(mode);

    // The printed page's orientation follows whichever view is active (book
    // = landscape spread, scroll = portrait column); re-derive the
    // dynamic @page rule now that viewMode has just changed.
    applyPaperSize();
}

// Renders whichever view is being switched TO, using current data/settings,
// then makes it visible. Used both for the initial view on boot and for
// every subsequent toggle click — there's exactly one render path, not a
// separate "eager render both at boot" step plus a second "re-render on
// switch" step. Rendering the OTHER view eagerly at boot used to be needed
// because nothing else kept a not-yet-opened view in sync; now that
// switching always re-renders fresh, that eager work was just being
// thrown away and rebuilt the moment (if ever) the user opened it.
// A saved scroll position is applied after the browser has laid the new view out (two animation frames), not after a
// guessed delay, and only if nothing has taken over the scroll since: the reader has not scrolled, and no search or
// citation jump has started. `scrollIntent` is bumped by whatever takes over, which cancels a pending restore.
let scrollIntent = 0;
const afterLayout = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
function restoreScrollPosition() {
    const intent = ++scrollIntent;
    afterLayout(() => {
        if (intent !== scrollIntent || currentScreen !== 'scroll' || window.scrollY > 0) return;
        const saved = getScrollPosition();
        if (saved) window.scrollTo(0, saved);
    });
}

function activateView(mode) {
    const activeLangs = getActiveLangs();
    if (mode === 'book') {
        initBookView(data, activeLangs);
    } else {
        renderScrollView(data, scrollContainer(), activeLangs);
        updateMediaVisibility();

        // Scroll view's position is restored every time it becomes the active screen (not just on a reload),
        // once the freshly rendered view has had its layout pass.
        restoreScrollPosition();
    }
    setViewMode(mode);
}

// ── Page a share link opens ───────────────────────────────────────────────
// Shows only the shared item(s)/block(s) — a shared answer with its question as
// a muted excerpt above it — and nothing that leads elsewhere: no header, no
// Home, no book view. Deliberately touches none of the visitor's saved state
// (lastScreen, viewMode, scroll position, read ticks).
function renderSharedView(ids) {
    document.body.classList.add('shared-view');
    const cssBook = document.getElementById('css-book');
    if (cssBook) cssBook.disabled = true;
    const bar = document.getElementById('shared-bar');
    if (bar) { bar.textContent = joinTitle(getBookTitle(data)); bar.hidden = false; }

    const container = scrollContainer();
    container.style.display = 'flex';
    const { items } = resolveShared(data, ids);
    if (items.length === 0) {
        const p = document.createElement('p');
        p.className = 'shared-empty';
        p.textContent = 'This link doesn\u2019t match anything. It may have been moved or removed.';
        container.replaceChildren(p);
        return;
    }
    const activeLangs = getActiveLangs();
    renderScrollView(items, container, activeLangs, { indexData: data });
    updateMediaVisibility();
}

// Opening or editing a share link while the page is already open must switch
// modes, which is simplest and safest as a reload.
window.addEventListener('hashchange', () => {
    if (document.body.classList.contains('shared-view') || parseShareHash(location.hash)) {
        location.reload();
    }
});

// ── Tidy stored read ticks ───────────────────────────────────────────────
// Progress is the number of ticks stored, so a tick whose block no longer
// exists (deleted content, or an id from before ids became permanent) would
// inflate it. Dropped once per load; costs nothing when there is nothing stale.
function pruneStaleReadTicks() {
    const { blockById } = buildBlockIndex(data);
    const { readSet, changed } = pruneUnknownReadIds(getReadBlocks(), blockById);
    if (changed) saveReadBlocks(readSet);
}

// ── Boot ──────────────────────────────────────────────────────────────────
async function init() {
    // Fill in the line icons the markup asks for (<span data-icon="…">) before anything is shown or measured.
    hydrateIcons();

    // Restore saved settings (langs/videos/QR/read-tracking all live under one key)
    applySettings();

    // The study companion's per-book names (assets/study-config.json). Starts now, never fails, awaited where it is used.
    const studyConfig = loadStudyConfig();
    // Optional synonym groups for search and Ask AI (assets/search-synonyms.json). Starts now, never fails.
    const searchSynonyms = loadSynonyms();

    try {
        data = await fetch('assets/data.json').then(r => r.json());
    } catch (err) {
        console.error('Error loading data:', err);
        return;
    }

    // A click on any video thumbnail plays it in a dialog (also on a shared page); modified clicks still open YouTube.
    installVideoModal();

    const sharedIds = parseShareHash(location.hash);
    if (sharedIds) {
        renderSharedView(sharedIds);
        return;
    }
    setShareData(data);

    pruneStaleReadTicks();

    // ── Header controls — shared by both views ────────────────────────────
    initHeaderControls(
        // Lang change: update both views. Only the currently-visible one
        // needs re-rendering now (not-yet-opened views pick up the new
        // lang the same way they pick up everything else — the first time
        // they're activated).
        (newActiveLangs) => {
            const mode = getViewMode();
            if (mode === 'book') {
                onBookLangChange(newActiveLangs);
            } else {
                renderScrollView(data, scrollContainer(), newActiveLangs);
                updateMediaVisibility();
            }
        },
        // Read-tracking toggle — no re-render needed (CSS class handles visibility)
        () => {},
    );

    // ── Home surface — the landing page, not a third view state ────────────
    initHomeControls(data);
    initProgressButton();
    // The header's progress ring and count are otherwise only filled in when a view draws its ticks, so on Home
    // (before any view is opened) they would show 0 even when sections were read on an earlier visit.
    updateProgressDisplay(getReadBlocks(), countTrackableBlocks(data));

    // ── AI assistant (opt-in; see ai/). A citation chip opens the cited block in
    // the view the reader is already using (Book or Scroll). From Home it
    // opens the last view they had open.
    // Opens a cited block in the view the reader already uses (shared by the assistant and the study companion).
    const openCitedBlock = (blockId) => {
        const mode = getViewMode();
        activateView(mode);
        scrollIntent++;   // this jump, not the saved position, decides where the page ends up
        // Turn to the block once the view has been laid out.
        afterLayout(() => {
            if (mode === 'scroll') jumpToReference(blockId); else jumpToBlock(blockId);
            // The drawer steps aside (to a "Back to answer" button) if it would cover the passage.
            if (window.innerWidth < 700) collapseToPill();
            else revealTargetWhenSettled(blockId);
        });
    };
    // ── The header's one box for search and Ask AI. A topic in its list opens like a cited passage; the
    // "Ask AI" row hands the typed text to the assistant's panel.
    initSkipLink();
    const omnibox = initOmnibox({
        data,
        getLangs: getActiveLangs,
        onPick: openCitedBlock,
        onAsk: (question) => { closeStudy(); askWith(question); },
    });
    // Built lazily on first use and shared by Ask AI and Study so data.json is indexed at most once.
    const synonyms = await searchSynonyms;
    let sharedIndex = null;
    const getIndex = () => (sharedIndex ||= createIndex(data, { synonyms }));

    initAi({
        data,
        getIndex,
        // The assistant's "Watch" buttons: play a linked video at the moment the answer is about.
        onWatch: ({ videoId, start, label }) => openVideoModal({ videoId, start, label }),
        onCite: openCitedBlock,
        // The header chip asks whatever is typed in the search box (then the box is tidied away).
        getDraft: omnibox.draft,
        clearDraft: omnibox.close,
    });

    // ── Study companion (opt-in; see study/): questions after a section is marked read.
    initStudy({ data, config: await studyConfig, getIndex, onCite: (blockId) => { closeStudy(); openCitedBlock(blockId); } });

    // Keyboard shortcuts (docs/SHORTCUTS.md): after the panels exist, because the keys open them. Esc is handled by
    // the layers in core/esc-layers.js, which every part registers itself with.
    initShortcuts({ openAsk: () => openDrawer(), openStudy, closeStudy, peekHeader });

    // ── Optional Google sign-in + saved history (see sync/ and docs/SYNC.md). Does nothing unless
    // assets/sync-config.json has a client ID, and never stops the book from working if it fails.
    initSync({
        data,
        onApplied: changed => {
            if (changed.study || changed.answers) refreshStudyLog();
            if (currentScreen === 'home') refreshHomeView();
        },
    }).catch(err => console.warn('Sync unavailable:', err));

    document.getElementById('home-btn')?.addEventListener('click', showHome);
    // "Continue reading": the view the reader had open last (each view remembers its own place).
    document.getElementById('home-continue')?.addEventListener('click', () =>
        activateView(getViewMode()));
    document.getElementById('home-open-book')?.addEventListener('click', () => activateView('book'));
    document.getElementById('home-open-scroll')?.addEventListener('click', () => activateView('scroll'));

    // ── View toggle ───────────────────────────────────────────────────────
    document.querySelectorAll('.view-toggle-btn').forEach(btn =>
        btn.addEventListener('click', () => activateView(btn.dataset.view))
    );

    // ── Back button (scroll view) ─────────────────────────────────────
    const backBtn = document.getElementById('back-to-message');
    if (backBtn) backBtn.onclick = goBackToMessage;

    // ── Activate the initial screen ──────────────────────────────────────
    // (Scroll view's scroll-position restore now lives inside
    // activateView() itself, so it runs here too whenever `lastScreen` is
    // 'scroll' — no separate boot-only restore needed.)
    // Restore whatever screen — including Home — was showing before the
    // reload, via `lastScreen` (set by every setActiveScreen() call, so it
    // always reflects reality, Home included). This is deliberately NOT
    // `viewMode`: that only ever holds book/scroll and is never
    // touched by visiting Home, so using it here was the earlier bug —
    // refreshing while on Home jumped straight into whichever real view
    // had been open before, because `viewMode` still pointed at it.
    const lastScreen = getLastScreen();
    if (lastScreen === 'book' || lastScreen === 'scroll') {
        activateView(lastScreen);
    } else {
        showHome();
    }
}

// Only save scroll position while scroll view is actually the active
// screen. This listener is global (scroll view's own content isn't
// its own scroll container, the window is), so without this guard, simply
// visiting Home — whose content is short, so the window sits near scrollY
// 0 — fired this same listener and overwrote scroll view's saved
// position with 0, even though scroll view itself was never touched.
// That silently destroyed the position the moment you opened Home, well
// before any reload; the reload just revealed the damage already done.
// Writing to storage is synchronous, so it is done at most once per frame rather than on every scroll event.
let scrollSaveQueued = false;
window.addEventListener('scroll', () => {
    if (currentScreen !== 'scroll' || scrollSaveQueued) return;
    scrollSaveQueued = true;
    requestAnimationFrame(() => {
        scrollSaveQueued = false;
        if (currentScreen === 'scroll') rememberScrollPosition(window.scrollY);
    });
}, { passive: true });

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Offline use: registers sw.js and keeps the status line on Home up to date.
// Independent of init() on purpose — if data.json can't be loaded right now,
// the saved copy is exactly what should be set up or repaired.
initOffline();

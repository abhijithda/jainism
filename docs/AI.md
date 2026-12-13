# Jaina Pooja FAQ — Current State & Requirements

This document captures the current design decisions in this codebase, and
the requirements for what's still planned but not yet built — intended for
committing alongside the code so future contributors (human or AI) understand
the intent behind each choice, and don't have to guess what's implemented
versus aspirational.

Everything under **"Current State"** exists and is tested today. Everything
under **"Future / Planned"** does not exist yet — it's design intent only,
not a description of present behaviour.

---

## Directory Structure

```
jainism/
├── index.html                  ← the page
├── sw.js                       ← service worker; must sit next to index.html to control the whole site
├── assets/                     ← what the site loads at run time
│   ├── data.json, schema.json
│   ├── transcripts/              ← <videoId>.json per linked video + index.json (see "Video navigator")
│   └── images/
├── src/                        ← the app: plain ES modules, served as-is (no build step)
│   ├── app.js                    ← entry point; composes everything below
│   ├── core/                     ← shared by every view
│   │   ├── blocks.js                 (ID formatting, reference resolution, block indexing)
│   │   ├── langs.js                  (KNOWN_LANGS — supported languages)
│   │   ├── fold.js                   (search folding: ṇ/ḷ dots and doubled vowels; findFolded)
│   │   ├── title-text.js             (the text of a title-style insert page, shared by both views)
│   │   ├── media.js / media.css      (video/QR utilities + styles)
│   │   ├── video-modal.js / .css     (the player dialog; thumbnails open it)
│   │   ├── video-time.js             (start times in links, m:ss, the embed/watch addresses)
│   │   ├── read-tracking.js / .css   (read/unread state, incl. isBlockTrackable)
│   │   ├── card-types.css            (card/block colour coding)
│   │   ├── settings.js               (the one unified `settings` object — schema/validation)
│   │   ├── layout-signal.js          (`pooja:layout-changed` event — see Paper Size & Font Scaling)
│   │   ├── paper-size.js / (css lives per-view, see below)  (Dynamic/A4/A3 setting)
│   │   └── font-scale.js / font-scale.css                   (font-size multiplier setting)
│   ├── header/
│   │   └── header.js / header.css / header.test.js  ← header UI only (settings dropdown,
│   │       lang picker, toggle wiring); the settings it toggles live in core/, see below
│   ├── home/                     ← the landing page
│   ├── views/
│   │   ├── scroll/
│   │   │   └── scroll-view.js / .css / .test.js
│   │   └── book/
│   │       └── book-view.js / .css / .test.js
│   └── ai/                       ← the assistant: retrieval, RAG, prompt, engines, panel, video-nav
├── proxy/                      ← Cloudflare Worker for the Cloud engine (deployed separately)
├── scripts/                    ← render-prints.js, impose-booklet.js, new-id.js, fetch-transcripts.js
├── test/
│   ├── unit/                     (data vs schema, og-image, service-worker crawl, app boot)
│   ├── data.json                 (small fixture the e2e tests serve)
│   └── e2e/                    ← Playwright, mirrors views/ (see below)
│       ├── book/                     (book-view.test.js, book-view-print.test.js,
│       │                              book-view-screenshots.test.js + -snapshots/,
│       │                              book-print-regressions.test.js)
│       ├── scroll/                (scroll-view-print.test.js,
│       │                              scroll-view-screenshots.test.js + -snapshots/,
│       │                              language-filter.test.js, media-visibility.test.js,
│       │                              read-tracking.test.js, reply-excerpt.test.js,
│       │                              site-preview.spec.js)
│       └── core/                     (paper-size-font-scale.test.js, zen-mode.test.js —
│                                      header-level features exercised across both views)
├── docs/                       ← AI.md (this file), PRINTING.md, REQUIREMENTS.md
├── notes/                      ← older notes and song texts (source material)
├── .github/workflows/
├── LICENSE, README.md
└── babel.config.js, playwright.config.js, package.json
```

Code lives in `src/`, the data and pictures it loads in `assets/`. `src/` here
only means "the app's own code": there is still **no build step** — it is raw ES
modules served as-is via `<script type="module">`, and `sw.js` stays beside
`index.html` because a service worker can only control the folder it is in.
(An earlier version of this file argued against a `src/` folder because the name
can suggest a bundler; the README and this page both say there is none, and
separating code from data and docs gives readers an obvious place to start.)
Inside `src/` the grouping is by feature (`src/core/`, `src/header/`, `src/views/<name>/`)
rather than by file type, which mirrors how the code is actually reasoned about:
a shared layer, plus one folder per view.

**Deleting or adding a view should cost exactly one folder, not a hunt
through mixed-concern files.** This is true on both sides now:
- *Source*: `book-view.js` and `scroll-view.js` never import from each
  other — only `app.js` (the composition root) imports from both (see
  **Module boundaries** below for the history of this). Removing
  `src/views/book/` entirely means deleting that folder plus book-related
  lines in `app.js` and `index.html` (one file each, not a search across
  the codebase) — nothing under `src/core/` or `src/header/` references book view
  by name.
- *Tests*: `test/e2e/` mirrors `src/views/` for exactly this reason —
  `test/e2e/book/` holds every book-view-specific Playwright test,
  `test/e2e/scroll/` every scroll-view-specific one. Deleting
  `src/views/book/` means deleting `test/e2e/book/` too, full stop — no
  book-view assertions live outside that folder. `test/e2e/core/` is the
  deliberate exception: paper size, font scale, and zen mode are
  header-level settings whose effect spans both views by design, so their
  tests legitimately need to exercise both in one file rather than being
  split in a way that would just duplicate setup — same reasoning as
  `src/core/` existing alongside `src/views/` on the source side. Playwright's
  default `testMatch` already recursively discovers tests in subfolders,
  so this reorganization needed no `playwright.config.js` changes.

  **Getting this categorization right took a second pass.**
  `read-tracking.test.js` and `language-filter.test.js` initially landed
  in `scroll/` because that's the only view their test bodies happened
  to exercise at the time — the wrong test for the job. Most of what they
  actually verify (localStorage persistence of read state, the Settings
  visibility toggle, the base print CSS rule, the language-picker's
  trigger/search/"at least one active"/persistence/click-outside behavior)
  is the shared `header.js`/`src/core/read-tracking.js` mechanism itself, not
  scroll-view rendering — it's the exact same DOM and code regardless
  of which view happens to be showing, with scroll view used only as
  the simplest vehicle to reach it. Deleting `scroll/` would have
  silently deleted that coverage, with nothing under `book/` filling the
  gap (book view's own tests only ever checked its own rendering
  reaction, never the shared mechanism underneath). Split: the
  mechanism/settings tests moved to `test/e2e/core/read-tracking.test.js`
  and `test/e2e/core/language-filter.test.js`; each `scroll/` file
  kept only the tests that actually exercise scroll-specific
  rendering (progress-counter updates, sibling-block independence, column
  removal on a language change, scroll's own print rendering).
  `media-visibility.test.js` was checked against the same question and
  found to genuinely belong in `scroll/` — its tests exercise
  `.image-card`, a class that exists only in `scroll-view.js`; book
  view's media-visibility has its own separate tests in `book/`.
  The test: would this test still make sense, unchanged, if the *other*
  view didn't exist? If yes, it's testing something shared and belongs in
  `src/core/`; if the assertions are about that view's own specific markup or
  behavior, it belongs with that view.

`src/header/` is kept deliberately thin — it's specifically the header **UI**
(the settings dropdown, the lang picker, wiring the toggle controls), not a
place for cross-cutting logic to accumulate just because its control lives
in the header. A setting whose *effect* is used/rendered across views
belongs in `src/core/` even though `header.js` wires its control — same
precedent as `read-tracking.js` (its checkbox lives in `header.js`, but the
actual read/unread logic and `updateProgressDisplay()` live in `src/core/`).
Paper size and font scale followed an earlier, wrong instinct of nesting
them under `src/header/` since that's where their controls are — moved to
`src/core/` once that mismatch was noticed, matching `read-tracking.js`'s
precedent instead.

Every module resolves its own imports with relative paths (`../../core/x.js`
etc.) — there's no bundler to abstract that away, so adding a new file or
moving one means updating every path that touches it by hand. Verified by a
static check (every `import`/`require`/`<link>`/`<script src>` path resolves
to a real file) as part of building this structure.

---

## File Structure & Responsibility

| File | Responsibility | Status |
|---|---|---|
| `app.js` | Entry point; composes modules; owns `setViewMode()` | ✅ Current |
| `src/header/header.js` | Settings dropdown, lang picker, media/read-tracking toggle wiring | ✅ Current |
| `src/views/scroll/scroll-view.js` | Scroll view rendering (verbatim from original `script.js`) | ✅ Current |
| `src/views/book/book-view.js` | Book spread view: pagination (CSS columns), card creation, navigation | ✅ Current |
| `src/core/blocks.js` | Pure data-model helpers shared by both views: `formatIdForDisplay`, `buildBlockIndex`, `resolveReference`, the content helpers (`hasLangText`, `langsWithText`, `hasAnyText`, `imageUrl`) and `classifyInsert()` | ✅ Current |
| `src/core/fold.js` | Search folding, applied to what the reader typed and to the text: lower-case, drop the dots/marks of Latin letters (`ṇ`→`n`, `ḷ`→`l`), write a doubled vowel as one (`aa`→`a`, `ee`/`ii`→`i`, `oo`/`uu`→`u`). Kannada is untouched. `findFolded(text, foldedQuery)` maps a hit back to the original characters (folding shortens text), which `core/search.js` needs for its excerpt. Used by `core/search.js` and both views' search | ✅ Current |
| `src/core/title-text.js` | `titleTextGroups` and `buildTitleTextWrap`: the text of a title-style insert page — dash, lines per language, a short dash **between** languages (only on a page without a picture), dash. Both views use it; it sets `.many-lines` (3+ lines) for the font step-down in `book-view.css` | ✅ Current |
| `src/core/langs.js` | `KNOWN_LANGS` / `LANG_CODES` — single source of truth for supported languages; `activeLangCodes()` turns scroll view's `'kn'\|'en'\|'all'` into a list | ✅ Current |
| `src/core/media.js` | Video/QR utilities (`createVideoCard` — THE video markup both views use — `extractYouTubeId`, `escapeHtml`, `linkify`, etc.) and the global photo-size hook (`--ar`/`--nw`) | ✅ Current |
| `src/core/video-modal.js` / `.css` | The player dialog: `openVideoModal({videoId, start, label})`; `installVideoModal()` makes a plain click on any video thumbnail open it (modified clicks still open YouTube) | ✅ Current |
| `src/core/video-time.js` | Pure helpers: `parseStartSeconds` (a link's `?t=`), `parseClock` (`12:34`, `1m30s`), `formatTime`, `buildEmbedUrl` / `buildWatchUrl` (null for anything that isn't a video id) | ✅ Current |
| `src/ai/video-nav.js` | The video navigator: `collectVideos`, `loadTranscripts`, `createVideoIndex`, `findMoments` — which video, and which second, a question is about | ✅ Current |
| `scripts/fetch-transcripts.js` | Builds `assets/transcripts/` from YouTube captions (yt-dlp) or Whisper output; `--check`, `--reindex`, `--import-whisper` | ✅ Current |
| `src/core/read-tracking.js` | Read/unread state functions, incl. `isBlockTrackable` and `countTrackableBlocks` — shared by both views | ✅ Current |
| `src/core/read-tick.js` | `buildReadTick()` — the "mark as read" button, built once for both views (`onToggle` hook for view-specific repaint) | ✅ Current |
| `src/study/` | Study companion (opt-in): `study-questions.js` builds questions from tags/text, `study-log.js` remembers answers, `study-ai.js` optional AI questions/feedback, `study-panel.js` the UI. Listens for the `pooja:block-read` event that `read-tick.js` fires. See [STUDY.md](STUDY.md) | ✅ Current |
| `src/core/print-vars.css` | Print spacing both views' print blocks read (`--print-orphans`, `--print-ref-gap`, `--print-block-gap`, …) | ✅ Current |
| `src/core/settings.js` | The one unified `settings` object — schema, defaults, validation (`loadSettings`/`saveSettings`) for every persisted preference | ✅ Current |
| `src/core/layout-signal.js` | `notifyLayoutChanged()` — tells book view to re-measure pagination when a layout-affecting setting changes outside a window resize | ✅ Current |
| `src/core/paper-size.js` | Paper size (Dynamic/A4/A3): applies `body[data-paper-size]` + the printed `@page` rule, wires the Settings `<select>` | ✅ Current |
| `src/core/font-scale.js` | Font-size scaling multiplier: applies `--font-scale`, wires the increase/decrease control | ✅ Current |
| `src/core/card-types.css` | Card type colours — single source of truth for both views | ✅ Current |
| `src/core/font-scale.css` | `:root { --font-scale: 1 }` — single source of truth read by both screen and `@media print` rules in both views | ✅ Current |
| `src/header/header.css` | App header, search bar, settings dropdown, view toggle, lang picker, paper-size/font-scale control chrome | ✅ Current |
| `src/views/scroll/scroll-view.css` | Card layout, block rows, excerpts — scoped to `#scroll-container`; also the paper-size width cap and font-scale sizing for this view's content | ✅ Current |
| `src/views/book/book-view.css` | Book spread layout, pages, cards, nav, print reflow — scoped to `#book-container`; also the paper-size physical width and font-scale sizing for this view's content | ✅ Current |
| `src/core/media.css` | Video/QR/image styles — scoped to `#scroll-container` (scroll view only; book view has its own media styles inline in `book-view.css`) | ✅ Current |
| `src/core/read-tracking.css` | Read tick and progress counter styles | ✅ Current |

### Module boundaries (why things live where they do)
- `blocks.js` and `langs.js` were extracted specifically so `book-view.js`
  wouldn't have to import from `scroll-view.js`/`header.js` directly, or
  duplicate its own copies. Before this, `book-view.js` defined its own
  `KNOWN_LANGS` (which `header.js` then imported *from* `book-view.js` — an
  inverted dependency) and imported `formatIdForDisplay`/`resolveReference`
  straight out of `scroll-view.js`. Both fixed as part of the book-view
  merge: `book-view.js` now imports from `src/core/` like everything else, and
  no longer defines or re-exports `KNOWN_LANGS` at all (it never actually
  used the constant internally — `activeLangs` always arrives as a
  parameter — it was only there to be the thing `header.js` pulled from).
- `read-tracking.js`'s `isBlockTrackable(block)` is the single place that
  decides whether a block gets a read-tick at all — both views call this
  rather than each re-deriving the rule (see **Read Tracking** below).
- `card-types.css` needs **no container-id scoping** (e.g.
  `#scroll-container .card.X`) — scroll view's `.card`/`.block-row`
  and book view's `.book-card` are already distinct class names, so there's
  nothing to collide. An earlier draft of this file did add that scoping;
  removed as unnecessary complexity once actually checked against the real
  class names in use.
- `settings.js` / `paper-size.js` / `font-scale.js` / `layout-signal.js`
  live in `src/core/`, not `src/header/` — see the note under **Directory
  Structure** above. `header.js` imports and re-exports all of them so
  `app.js` still has one import path (`./header/header.js`) for everything
  header-related; it doesn't need to know these live in `src/core/` internally.
- `paper-size.js`/`font-scale.js` each import `loadSettings`/`saveSettings`
  from `settings.js` rather than reading `localStorage` directly — same
  "one unified object" rule as everything else (see **Settings
  Persistence**). `settings.js` itself has no dependency on either of
  them — it owns the schema; they own how their one field is applied.

---

## Views

### Scroll View — ✅ Current
- Verbatim rendering logic from the original `script.js`, refactored into ES
  modules with no behaviour change.
- Two-column layout: Kannada (left) | English (right) per block row, or a
  single column when only one language is active.
- Media (video thumbnail + QR) in a `col-media` column to the right.
- Excerpt strip (`.reply-excerpt`) shows referenced blocks above a card when
  `item.references` points at earlier content.
- Search bar filters (hides non-matching) `.card` elements.

### Book View — ✅ Current
- Two-page spread rendered via **native CSS multi-column layout**
  (`column-count`/`column-width` on `#book-columns`), not a JS-driven
  measure-and-bin-pack algorithm — see **Pagination** below for why this
  matters relative to earlier design intent.
- Running head (title) at top of each page; footer with page numbers at the
  bottom.
- Cards: white background, left border accent only (`card-types.css`),
  print-friendly.
- Navigation: Prev/Next buttons, jump-to-page input (Acrobat-style — jumping
  to an even page number lands on the spread starting one page earlier), and
  `←`/`→`/`PageUp`/`PageDown` keyboard navigation.
- A standalone image item (`item.type === 'images'`) renders as a single
  centered page — never enters the regular card-creation path at all.
- `setViewMode()` in `app.js` toggles both `#scroll-container`/
  `#book-container` visibility and disables the inactive view's own
  `<link id="css-scroll">`/`<link id="css-book">` stylesheet, so only the
  active view's CSS is parsed at a time. `card-types.css` is loaded
  unconditionally (both views need it, always).
- Views are activated lazily, not both rendered eagerly at boot: `app.js`'s
  `activateView(mode)` is the single render path, called once for the
  initial view on boot and again on every toggle click — a view not yet
  opened simply hasn't rendered anything yet, and gets built fresh (with
  current data/settings) the first time it's switched to. This replaced an
  earlier design that rendered both views unconditionally at boot — once
  every toggle click re-renders fresh anyway (see the read-tracking
  cross-view-sync fix below), eagerly building the inactive view at boot
  was wasted work that got thrown away the moment (if ever) it was opened.
- Default view on first load is **book** — `app.js` falls back to
  `localStorage.getItem('viewMode') || 'book'`, and the static HTML
  (`#book-container` starts with `class="active"`, `#scroll-container`
  starts `display:none`, the Book toggle button starts `active`) matches
  that default too, so there's no flash of scroll view before JS runs.

---

## "insert" Item Type — ✅ Current
- One item type covers the front cover, section dividers, plain standalone
  photos, and pure blank pages — there is no separate `cover`/`images`/
  `spacer` type any more. Every other item type still unconditionally
  requires `blocks`, but `insert` is the one exception: `blocks` is
  entirely optional for it (`schema.json`'s `if`/`then` on
  `type === "insert"`), so the minimal blank page is just
  `{ "id": "blank_000", "type": "insert" }` — no empty block required to
  satisfy the schema. (An earlier version of this schema made `blocks`
  unconditionally required for every type, including `insert`, specifically
  to avoid `if`/`then` branching — but that made the single most common
  `insert` use case, a bare blank page, need an empty block just to
  validate. All the rendering code already handled a missing `item.blocks`
  safely by this point, so the conditional-requirement branching came back
  for this one case.) When a block *is* present, its `images`/`content`
  fields (same shape as a plain `images`-type block always had) decide what
  it looks like:
  - `block.content` present -> big, centered, dash-ruled title-style text
    (what the cover/dividers looked like before this merge)
  - only `block.images[0].caption` present (no `content`) -> small per-image
    caption text (what a plain standalone photo item looked like before
    the merge — **a standalone photo is just an `insert` with a caption
    instead of a title**)
  - neither -> a blank page/card, no visible content at all
  This went through several names before landing here — `cover`, then a
  `spacer` type with its own item-level `image`/`content` fields, then
  `images` + a `style: "title"` flag — before finally merging the plain
  `images` item type into `insert` entirely, once it was clear a photo
  entry is conceptually "just another kind of insert." `images` still
  exists as a **block** type (`block.type: "images"`); only the item-level
  type went away.
- `hideId: true` — meant for the front cover specifically, not dividers or
  photos in general. It suppresses exactly two things, **identically in
  both views**: the DOM id (so `jumpToReference()` can never land on it)
  and the visible id badge (`.block-id` in scroll view, `.book-bid` in
  book view). **It does not hide the item's content** — the image and text
  still render completely normally either way. An insert *without*
  `hideId` is fully referenceable: its DOM id is the **block's** id, not
  the item's, matching how every other block anchors itself (this was also
  a bug fix — an earlier version anchored the card to the item id, so
  nothing could actually jump to an insert even when it should have been
  able to), and it gets the same visible id badge a normal block row does,
  so a reader can actually see and cite it. Book view's parity here is
  itself a fix: an earlier version had a leftover CSS rule
  (`.standalone-image .book-bid { display: none !important; }`) from the
  old plain-`images` type, unconditionally hiding the badge for every
  insert regardless of `hideId` — meaning scroll view showed ids for
  ordinary photos/dividers but book view never did for any insert at all.
  That rule is gone; book view now renders the same `.book-bid` badge
  `createBookCard` always has, governed by `hideId` exactly like
  scroll view's badge is.
- **The id badge is always left-aligned, in both views, regardless of
  which card style it's sitting inside.** `.standalone-image`/
  `.title-style-page` (book view) and `.card.title-style` (scroll
  view) all use a centered flex column for everything else they
  contain — image, caption, title text — and without an explicit
  `align-self: flex-start` override on `.book-bid`/`.block-id`
  specifically, the badge inherited that centering too, which looked
  inconsistent next to every normal Q&A card's left-aligned numbering.
  Both views' CSS now carries that override.
- **Scroll view shows exactly the same content as book view — nothing
  is ever skipped or omitted.** But only the two cases with no equivalent
  in the normal per-block row actually get special rendering there:
  - `block.content` present -> the big centered title-style card.
  - neither image nor content -> an empty card, class `.insert-blank`,
    forced onto its own printed page (see below) — the "blank page" idea,
    same as book view's.
  A **plain standalone photo** (image + per-image caption, no
  `block.content`) is deliberately **not** special-cased in scroll
  view — it falls through to the exact same per-block row rendering every
  other block gets: left-aligned `.block-id` column, `.image-card` at its
  original size, same as before "insert" existed. An earlier version of
  this merge routed every insert — photos included — through the big
  centered treatment, which shrank the image and replaced the left-aligned
  id column with a centered one; that was a real regression, not an
  intentional restyle, and is why this distinction exists at all. Only the
  title-style and blank cases ever touch the "insert never gets skipped"
  rule in the first place — an earlier version of *that* feature also
  skipped blank inserts entirely, which was also wrong (fixed alongside
  this one).
  - Blank inserts specifically get a print-only forced page: scroll
    view has **no other per-item page-break mechanism at all** (unlike book
    view's deliberate `break-after: column` on every page) — print there is
    just natural document flow, breaking wherever content runs out. Without
    `break-before: page`/`break-after: page` on `.insert-blank` (see
    **Print** below), a blank insert would print as an invisible sliver
    squeezed between whatever's above and below it, not an actual blank
    sheet.
- **Title-style images are sized by the same rules as every other photo,
  in both views — and the book-view cap reserves room for the text.**
  - Scroll view renders a title-style insert's image inside the exact
    same `.block-row.media-only > .col-media.has-images > .image-card > img`
    markup a normal photo block gets, so `src/core/media.css` sizes it
    (screen, mobile, print). An earlier version gave `.title-style-image`
    its own `max-height: 70vh` rule, so the same photo visibly shrank the
    moment it gained a title. The `.title-style-image` class remains only as
    a hook; it deliberately carries no size rules in
    `scroll-view.css`.
  - Book view guarantees the image and title share one page **by
    construction, not by estimate.** On screen, `.title-style-page` is
    exactly one page column tall (`calc(100cqh - 70px)`: the spread is a
    size container with a fixed aspect ratio, and `.book-columns` has
    35px + 35px of vertical padding) and centers image + title as one
    group. The image wrap is `flex: 0 1 auto; min-height: 0` — it does
    **not** grow, it only *shrinks* (the image's `max-height: 100%`
    resolves against the shrunken wrap) when image + title would exceed
    the column — and `.title-style-text-wrap` is `flex-shrink: 0`, so the
    text is never squeezed. At any screen size or font scale the title
    stays with its image, with no stretched gap. Three earlier versions
    got this wrong: a flat `75cqh` cap and a `calc(100cqh - ... - 150px *
    var(--font-scale))` cap were height *estimates* that could be wrong at
    some size (the English line spilled onto the facing page), and a
    `flex: 1 1 0` fill *grew* the image wrap to the leftover height, which
    left a tall empty band above and below any image that doesn't fill it
    (a landscape cover looked like a small image floating between big
    gaps). Print is unchanged (fixed paper size, mm-based caps). A
    text-only title page (front matter such as the Namokara list, a section
    divider) has no image to shrink, so it is fitted by measuring instead:
    `fitTextInserts()` in `book-view.js` rebuilds each one after layout
    (and again when the page size, text size or languages change) —
    **if both languages don't fit together, each gets its own page** (the
    first keeps `book-<item id>`, the next is `book-<item id>-<lang>`); if
    one language alone is still too tall, its text is shrunk with
    `--ts-scale` (down to `MIN_TEXT_SCALE`, 0.6) rather than cut off. It
    never runs on the cover (an image plus text) and never before layout
    (a hidden book has no size). Print ignores the shrink (`--ts-scale: 1`
    in the print block). A text-only page also gets a short dash between
    its languages; the dash above and below is the page's frame and is
    always drawn. Only if the text block alone is taller than a page at the
    smallest scale (tiny viewport + large font scale) can it still
    overflow — nothing can keep that on one page. e2e tests check the
    bounds at four viewport sizes and the text-only pages
    (`book-view-insert-fit.test.js`).
- **Multi-language captions/titles are always one line per language, never
  joined onto a single line with "/".** This applies everywhere a caption
  or title can show more than one language at once — the per-image caption
  in scroll view's normal `.image-card` (an earlier version joined
  `kn`/`en` with " / " when the active language was "all" — fixed), book
  view's standalone-image caption, and both views' title-style text.
- Excluded from the read-progress denominator entirely, in all three
  places that compute it (`book-view.js`, `scroll-view.js`,
  `src/home/home.js`) — by item type, unconditionally, even though an insert's
  block may carry real title text that would otherwise look "trackable" by
  the generic per-block rule (`isBlockTrackable` only looks at
  text/video presence, not item type). In practice this changes nothing
  for what used to be plain `images` items either: their caption text
  lives in `block.images[].caption`, never `block.content`, so
  `isBlockTrackable` was already always `false` for them regardless of
  item type.
- **This only ever applies inside the `insert` branch.** A `question`/
  `answer` item with real `block.content` is completely unaffected by any
  of the title-style/caption-style logic above — that logic only exists
  inside `if (item.type === 'insert')`, so ordinary Q&A content keeps
  rendering exactly as it always has, through `createBookCard`/the normal
  per-block loop, regardless of what an insert elsewhere in the same
  `data.json` looks like.
- **Book view**: a single `.book-card` (class `title-style-page` or
  `standalone-image`, matching the two looks above) appended to
  `#book-columns`, forced onto its own column via the same
  `break-after: column` trick every standalone page uses (see
  **Pagination**/**Print** below) — no new print mechanism needed there,
  it rides the existing column-reflow print path for free.
- **Page numbering treats the front cover like a real book's title page**:
  no running head/footer on that spread (`.book-spread.cover-spread` hides
  both), and every subsequent spread's page numbers are shifted back by
  one spread (`state.hasCoverPage`, checked once in `initBookView` as
  `data[0]?.type === 'insert'`) so the first real content page still reads
  "1", not "3". `renderCurrentSpread`, `jumpToPage`, and the jump-input's
  blank-input default all apply the same `spreadOffset`.
- **Getting back to the unnumbered cover**: the Prev button already reaches
  it naturally (disabled only at spread 0 itself, so it's enabled on page
  1 and steps back one spread to the cover); typing `0` into the
  jump-to-page box also jumps straight there (`jumpToPage` special-cases
  `pageNumber <= 0` when `state.hasCoverPage`), since the cover has no page
  number of its own to type.
- **Motivating use case for a blank/divider insert**: without one, real
  content immediately fills the cover spread's facing (right) page — which,
  being part of the unnumbered cover spread, never gets a page number shown
  even though it has real content. Inserting a blank/divider right after
  the cover fills that facing page instead, so the first real content
  always lands on a fresh, numbered spread.
- Real printed page numbers (a `@page`/`counter(page)` footer, independent
  of the on-screen spread math) are a separate, not-yet-built follow-up —
  see **Known Gaps** below. Nothing about the cover blocks that; book-view
  print currently shows no page numbers at all, for any page (see **Print**
  below for why), so there's no existing numbering to conflict with.

---


## Home Surface — ✅ Current
- A full-page landing page (`#home-view`, `src/home/home.js`, `src/home/home.css`),
  not a modal and not a third value of `viewMode` — `localStorage`'s
  `viewMode` only ever holds `book`/`scroll`, same as before.
  Visibility of `#home-view`/`#book-container`/`#scroll-container` is
  centralized in one function, `app.js`'s `setActiveScreen(screen)` — every
  other function (`showHome()`, `setViewMode()`) calls through it rather
  than toggling `style.display` itself, so the three can't end up
  simultaneously visible from two code paths disagreeing (an earlier
  version had a separate `hideHome()` called from `activateView()`, which
  duplicated what `setViewMode()` also did and was the source of a bug
  where Home stayed visible above the opened view). Shown by default only
  on a genuine first visit — `init()` checks `localStorage.getItem('lastScreen')`
  and calls `showHome()` when nothing is stored, or when it's `'home'`;
  otherwise it calls `activateView()` with that remembered screen, which
  restores book view's current page (`initBookView` already reads
  `bookSpread` from `localStorage` on its own) or scroll view's scroll
  position. `lastScreen` is set inside `setActiveScreen()` itself — every
  visible-screen change writes it, Home included — and is deliberately a
  **different key from `viewMode`**: `viewMode` only ever holds
  `book`/`scroll` and exists purely for print/title formatting, so it
  is never touched by opening Home. An earlier version used `viewMode` for
  this boot decision instead of a dedicated key, which seemed equivalent
  but wasn't: opening Home left `viewMode` still pointing at whichever real
  view had been open before, so a reload *from Home* jumped straight back
  into that view rather than staying on Home. (A version before *that* one
  called `showHome()` unconditionally on every load regardless of history,
  which was the more obviously-wrong bug — no view was even rendered until
  a button was clicked, so there was nothing for either view's position
  restore to act on.)
  - The global `window.addEventListener('scroll', ...)` that saves
    scroll view's position has its own matching guard: it only writes
    `scrollPosition` while `currentScreen === 'scroll'` (an in-memory
    variable `setActiveScreen()` also sets). Without it, simply *opening*
    Home — whose content is short, so the window sits near `scrollY` 0 —
    fired the same global listener and silently overwrote scroll
    view's saved position with 0, well before any reload; the reload only
    ever revealed damage that had already happened the moment Home was
    opened.
  - *Saving* the position correctly was only half the fix — *restoring*
    it has to happen every time scroll view becomes the active screen,
    not just once at boot. `activateView()`'s `scroll` branch now does
    the `scrollTo` restore itself (short `setTimeout`, same reasoning as
    before: the container needs a moment to lay out before `scrollTo` has
    a real scrollable height to target), rather than that restore living
    only in `init()`'s one-time startup code. An earlier version had it
    only in `init()`, which meant a straight page *reload* while on
    scroll view worked (that path goes through `init()`), but
    navigating away to Home or book view and back *mid-session* did not —
    the position was saved correctly the whole time, just never
    re-applied on the way back in. Book view never had this problem
    because its own position restore (`bookSpread` in `localStorage`)
    already lived inside `initBookView()` itself, which runs fresh on
    every activation regardless of path — scroll view's restore now
    follows the same pattern.
  - The 🏠 icon (`#home-btn`), left of the Book/Scroll toggle
    in the header, is still always available to go back to Home
    deliberately — clicking it, either of Home's own two option buttons, or
    the header's Book/Scroll toggle buttons all call
    `activateView()`/`showHome()`, which switch the active screen as part
    of `setViewMode()`/`setActiveScreen()`.
- Layout mirrors a scroll-view cover card, not a small icon-sized
  preview: full-width image (`object-fit: contain`, not `cover` — the whole
  image is visible, nothing cropped off the top or bottom to fill a fixed
  box), then the title below it with the same "rule line, title, rule line"
  styling as the book/scroll title pages, sourced from `data[0]` when
  it's an `insert`-type item (`home.js`'s `coverItem`, read from
  `data[0].blocks[0].images[0]`/`.content`, not a search across the whole
  array — see the **"insert" Item Type** section above) and filtered by
  the active-language list — nothing here is specific to any one book's
  data.
- Below the cover: an overall read-progress summary
  (`computeProgress`/`getReadBlocks` from `src/core/read-tracking.js`, same
  total-block-count formula as both views), then two side-by-side option
  cards explaining Book vs. Scroll in plain language (page-by-page vs.
  one long scroll) with a button into each, then settings.
- **Settings are editable from Home, not just previewed — deliberately not
  a second copy of the settings state.** Every Home control (language
  checkboxes, video/QR/read-tracking toggles, paper size, font scale) is
  wired to *proxy* its change onto the corresponding real header control:
  set the header element's `value`/`checked`, then dispatch a genuine
  `change` event on it (`proxyToHeader()` in `home.js`), or for font scale,
  just `.click()` the header's own +/- buttons. This means every existing
  save/apply listener already wired in `header.js` — including the lang
  picker's "at least one language must stay active" enforcement — runs
  exactly once, in the one place it already lives; Home never calls
  `saveSettings()` directly. After proxying, Home re-reads that same
  settings/DOM state to redraw itself, so it can't drift out of sync with
  whatever the header enforced. The header dropdown remains the literal
  source of truth; Home is a second, larger-font, always-expanded surface
  onto the same switches (the whole point of putting settings on this page
  rather than behind a link) — not an independent one.
- Home's fields are refreshed (`refreshHomeView()`) on boot and every time
  Home becomes visible again via the header icon — not live-synced against
  the header while both happen to be on screen, since Home fully replaces
  the header's view area while shown rather than floating over it.
- Tags are deliberately left off Home's summary (would spoil browsing by
  tag as a discovery mechanism) — everything else considered for the
  surface (progress, settings, the view explainer) made the cut.

---

## Language Picker — ✅ Current

- Searchable, collapsible multi-select in Settings — same UI, same markup,
  used by both views (book view has no lang picker of its own).
- Collapsed by default, showing a summary (e.g. "Kannada, English"); clicking
  the trigger opens a panel with a search box and checkbox list.
- Defined in `src/header/header.js`; languages sourced from `KNOWN_LANGS` in
  `src/core/langs.js`.
- At least one language must remain selected — unchecking the last active
  language reverts instead of leaving zero active.
- A selection made while the list is search-filtered is preserved once the
  search is cleared.
- Selection persisted as part of the unified `settings` object (see below).
- Adding a new language: append to `KNOWN_LANGS` in `src/core/langs.js` and add
  translation data to `data.json` blocks. No other code changes needed —
  both views read `activeLangs` generically.

---

## Settings Persistence — ✅ Current

All settings — languages, videos, QR codes, read-tracking, paper size, font
scale — live under one `localStorage` key (`settings`), as a single object,
schema owned by `src/core/settings.js`:

```json
{
  "langs": ["kn", "en"], "videos": true, "qrs": false, "readTracking": false,
  "paperSize": "dynamic", "fontScale": 1
}
```

- `loadSettings()` reads it, filling in defaults for anything missing/invalid.
- `saveSettings(partial)` merges whatever's passed in with what's already
  saved and writes the result back — any single control persists its own
  change (`saveSettings({ qrs: true })`) without needing to know about, or
  risk clobbering, the others.
- `getActiveLangs()`/`saveActiveLangs()` and `applySettings()` (both in
  `src/header/header.js`) are thin wrappers over this for callers that only
  care about one slice; `src/core/paper-size.js` and `src/core/font-scale.js` are
  the equivalent wrappers for their own field.
- Book view doesn't read `settings` directly — `app.js` calls
  `getActiveLangs()` fresh each time a view is activated (boot or toggle
  click) and passes the result into `initBookView`/`renderScrollView`,
  and both views' media toggles wire through the same `toggle-videos`/
  `toggle-qrs` checkboxes. `header.js`'s `updateMediaVisibility()` is the
  only code that reacts to them: it sets `body.show-videos`/`show-qrs` and
  `src/core/media.css` does the rest, for both views (book view used to carry its
  own per-element toggle function; it is gone).

No backward-compat migration was built for an even older two-key design
(`displaySettings` + `activeLangs`) that predates the unified `settings`
key — accepted as fine for a single-user project, nothing to preserve.

---

## Paper Size & Font Scaling — ✅ Current

Two related Settings-dropdown controls, both persisted in the one unified
`settings` object above (`paperSize`, `fontScale`) — see `src/core/paper-size.js`
and `src/core/font-scale.js`.

**Paper size** (`Dynamic` / `A4` / `A3`), applied via `body[data-paper-size]`:
- *Scroll view*: a live width cap previewing print width only — cosmetic,
  **not** real pagination (no page numbers/breaks appear on screen either way).
- *Book view*: **real** physical pagination — the wider container genuinely
  changes how much content fits per spread (via the `cqi`/`cqh`-based
  `clamp()` sizing in `book-view.css`), so the total page count changes too.
- `Dynamic` (the default) is fully responsive on screen in both views,
  identical to the pre-paper-size behaviour, but **always prints as A4** —
  same as choosing `A4` explicitly. Only `A3` changes the printed sheet. A
  printer can't be handed "whatever fits your screen" as a paper size.
- A4/A3 use a genuine fixed `width` (not `max-width`) on the relevant
  container — **not** `max-width` + `width:100%`. A `max-width` lets the box
  shrink to fit whatever the viewport happens to be, and browser zoom
  changes the effective CSS-pixel viewport — with `max-width`, this made the
  page content silently reflow on zoom, and made A4 vs A3 indistinguishable
  once both exceeded the viewport anyway (both collapse to "100% of
  viewport"). A fixed physical width removes both problems: it never
  shrinks, scrolling horizontally instead, like a real print preview does.
- Since `@page` can't be scoped to a body attribute/class in plain CSS, the
  effective print size is written as text into the `#print-page-size
  <style>` element in `index.html` by `applyPaperSize()` — `A3` only for the
  `a3` choice, `A4` otherwise, re-applied on every view toggle (`app.js`'s
  `setViewMode()`). **Scroll**: the paper size is the printed page
  (portrait, 15mm margins). **Book**: the paper size is the *sheet you print
  on and fold*, and a book page is half a sheet — A4 sheet → **A5** portrait
  pages, A3 sheet → **A4** portrait pages — with one book page per printed
  page, mirrored binding margins (`@page :left` / `:right`, inner margin
  wider than outer) and real page numbers. `buildPageCss()` generates the
  size/margin rules as plain `@page` blocks only; the page numbers are static
  CSS in `book-view.css`: a **named page** (`@page book` with a bottom-centre
  `counter(page)` margin box, `@page book:first` hiding it on the title page)
  applied via `#book-container { page: book }` in `@media print`, so
  Scroll prints don't get them. They are deliberately not in the
  generated text: jsdom's CSS parser rejects nested margin-box at-rules and
  logged "Could not parse CSS stylesheet" on every `applyPaperSize()` call in
  the unit tests. Why single pages: CSS cannot do arithmetic across `@page` margin
  boxes (`counter-increment` doesn't accumulate), so with two book pages per
  landscape sheet only *sheet* numbers were possible, and the PDF didn't fold
  into a book. The usable page height stays 180mm (A5) / 267mm (A4) so the
  mm-based photo caps in `book-view.css` are unchanged. `scripts/impose-
  booklet.js` rearranges the pages onto sheets in booklet order — see
  `PRINTING.md`.

**Shared code between the two views.** Anything both views need lives in
`src/core/`; a view file should only contain what is genuinely about *that view's*
layout.
- **Insert classification** — `classifyInsert(item, activeLangs)` returns
  `{ block, image, hasContent, kind: 'title'|'photo'|'blank', showId }`. Book
  view maps title → title-style page, photo/blank → standalone page;
  scroll view renders title/blank as a title-style card and lets a plain
  photo fall through to a normal row. Add a new insert flavour *here*.
- **Content helpers** — `hasLangText`, `langsWithText`, `hasAnyText`,
  `imageUrl`, `activeLangCodes`. Don't write `block.content?.kn?.some(l =>
  l.trim() !== '')` in a view; both views iterate `langsWithText(block, langs)`
  (so a new language in `KNOWN_LANGS` needs no view change besides a `.col-xx`
  style). `imageUrl` accepts absolute URLs everywhere (scroll inline
  images previously ignored them).
- **Read tick** — `buildReadTick(block, { isRead, totalBlockCount, onToggle })`.
  Scroll passes an `onToggle` that also marks the row read.
- **Video card** — one markup, `.media-wrap > .video-card + .qr-code`, from
  `createVideoCard()`; QR source is 200px (printed up to 80px). **The play
  badge is one rule**, `.video-card a::after` in `src/core/media.css`, sized by
  `--play-size` / `--play-inset` / `--play-font` (book view sets them on
  `.book-card`; defaults are scroll view's). To hide or restyle the badge
  everywhere, that is the only place. Each view only *lays out* the shared
  elements (`.book-card .media-wrap` … in `book-view.css`); anything
  scroll-only on the shared classes is scoped under `.col-media`.
- **Print spacing** — `src/core/print-vars.css`. Only values that already matched
  in both views were centralised (orphans/widows, the gap under a Ref strip,
  the gap between blocks); per-view numbers (photo caps, card padding) stay
  with their view.
- **e2e** — the Videos/QR state tests (on screen and print) and the paper-size
  print screenshots are defined once in `test/e2e/media-states.js` and called
  from each view's spec inside its own `describe`, so titles and snapshot
  files are unchanged. View-specific facts live in its `VIEWS` table (how to
  open the view, read-tick selector, the few documented exceptions). Playwright
  lists these tests under `media-states.js`, but snapshots still resolve next to
  the calling spec.

**Print photo sizing** (both views) — one rule: *as wide as the column/page
allows, never stretched, never taller than a page, never enlarged past what
the photo's pixels support*:
- `src/core/media.js` listens once (capture-phase `load` on `document`) and
  publishes every `<img>`'s natural size as `--ar` (width/height) and `--nw`
  (pixel width). CSS can't read an image's natural size, and photos are
  created in many places (some via `innerHTML`), so one global hook beats
  patching each creation site.
- Book: inline photos use `width: min(100%, var(--img-cap) * var(--ar))`
  (so the 0.5px frame hugs the picture — no letterbox bands) and every
  `.book-image` has `max-width: min(100%, --nw × 96/--min-dpi)`. Print sets
  `--min-dpi: 150`, `--img-cap` 145mm (A4 sheet) / 215mm (A3 sheet).
- Scroll (print, standalone photos): same formula using `100cqw` (the
  `.col-media` is a size container). **Scroll prints scaled**: it lays out
  at 210mm / 297mm and Chrome shrinks it to the 180mm / 267mm printable
  width (scale 0.857 / 0.899), so its `--min-dpi` and `--img-cap` are written
  in layout units (real value ÷ scale). Book has no such shrink.
- `--img-cap` leaves room for ~7 lines of captions beside the photo; longer
  captions can make a card taller than its page.
- Verify with `pdfimages -list <pdf>`: x ppi must equal y ppi (aspect kept)
  and small photos must not print below ~150 ppi-worth of enlargement.

**Font scaling**, applied via the `--font-scale` CSS custom property:
- A **multiplier**, not an absolute override (e.g. 110% means "1.1× each
  element's own base size", not "set every element to some fixed size") —
  so it composes correctly with paper-size width capping: bigger text within
  a fixed physical width naturally reflows to more lines/pages.
- Default value lives once in `src/core/font-scale.css`'s `:root` rule;
  `applyFontScale()` overrides it with an inline style on `<html>`. Both
  screen and `@media print` rules in `scroll-view.css`/`book-view.css`
  read this **same** property (every content font-size there is
  `calc(Npx * var(--font-scale))`, including inside `clamp()`), so print
  can never silently drift out of sync with what's shown on screen.
- Shared identically across both views — one control, not per-view.
- Deliberately **not** applied to header/nav chrome (menu, buttons, book
  nav controls) — only to actual pooja content.

**Re-layout signal**: book view's pagination (spread width, current
translateX, total page count) is normally only re-measured on the browser's
native `resize` event. A paper-size or font-scale change resizes/rescales
the page just like a resize would, but doesn't fire one on its own — both
`applyPaperSize()` and `applyFontScale()` call `src/core/layout-signal.js`'s
`notifyLayoutChanged()`, which dispatches a `pooja:layout-changed` event
that `book-view.js` listens for alongside `resize`, so pagination doesn't go
stale after either setting changes.

**Why `.book-spread` needed `container-type: size`, not `inline-size`**: the
standalone/inline image height caps in `book-view.css` use `cqh`
(container-query height), which needs *block-axis* containment to resolve.
The container previously only had `container-type: inline-size` (enough for
the `cqi`-based font `clamp()`s, which only need the inline axis), so `cqh`
was silently invalid — most visibly as leftover blank space under a tall
standalone image once A3's different proportions made the mismatch obvious.
`.book-spread` already gets a definite, content-independent height from its
`aspect-ratio`, so switching to full `container-type: size` was safe.

**Why `.book-shell` centers with `margin: 0 auto`, not the parent's
`align-items: center`**: once A4/A3 makes `.book-shell` wider than the
viewport, `#book-container` needs to scroll it horizontally. Centering an
overflowing item via the parent's box-alignment (`align-items`/
`justify-content: center`) has a well-known cross-browser quirk: only the
*end*-side overflow becomes reachable by scrolling — the *start* side is
clipped and unreachable no matter how far you scroll, because the browser's
scrollable-overflow calculation for centered flex/grid items only accounts
for the end direction. `margin: auto` centering on the child itself doesn't
have this bug (this is the standard, documented workaround). Scroll
view was never affected — `#scroll-container` was already centered with
`margin: 40px auto`, not flex `align-items`.

---

## Full screen / Zen Mode — ✅ Current

A header icon button (`#zen-mode-btn`, the full-screen arrows icon) that hides the entire
`.app-header` (search, view toggle, settings) via a `body.zen-mode` class,
and best-effort requests real browser Fullscreen so the browser's own
chrome (tabs, address bar) gets out of the way too. Works identically from
both views.

- **Not persisted** — unlike every other setting in this doc, this is a
  transient reading mode for the current visit, not saved to the unified
  `settings` object. `requestFullscreen()` requires a fresh user gesture on
  every page load regardless, so there'd be nothing meaningful to restore.
- Fullscreen is genuinely best-effort: the request can be denied or
  unsupported (embedded in an iframe, no user gesture, browser policy) —
  wrapped in try/catch, and the header still hides either way, so the core
  distraction-free effect never depends on Fullscreen actually succeeding.
- Since the header (containing the enter button) is hidden while active, a
  small floating `#zen-exit-btn` (fixed top-right) is the way back — shown
  only while `body.zen-mode` is set.
- A second floating control, `#zen-peek-btn` (a small centered tab), toggles
  `body.zen-header-visible` to show/hide the header **without** leaving zen
  mode or dropping Fullscreen — added because the exit button alone was
  all-or-nothing, too heavy just to glance at Settings. `#zen-exit-btn` is
  hidden while peeked open (it would otherwise overlap the revealed
  header's own controls); `Escape` still works regardless.
- Three ways to fully exit, all kept in sync: the exit button; `Escape`
  (handled explicitly, for when Fullscreen was never actually entered — the
  browser only auto-exits *real* fullscreen on Escape on its own); and
  exiting real Fullscreen some other way (F11, browser UI) — a
  `fullscreenchange` listener removes `body.zen-mode` (and any peeked-open
  header state with it) too, so the header can't end up permanently hidden
  with no visible way back in.
- `body.zen-mode #book-container { min-height: 100vh; }` reclaims the 60px
  the header would otherwise have occupied, rather than leaving a dead gap
  at the top — scroll view has no equivalent header-height assumption
  to correct.

---

## Read Tracking — ✅ Current

- `isBlockTrackable(block)` in `src/core/read-tracking.js` is the single rule
  for whether a block can be marked read at all, used identically by both
  views:
  - Has text in either language → trackable.
  - Has no text but has a video → **still trackable** (a video can run long;
    marking it "watched" is meaningful even with no accompanying text).
  - Has neither text nor video (e.g. an inline image-only block) → **not
    trackable** — no read-tick is rendered, and it's excluded from the
    denominator of the `✓ N/total read` progress counter.
- Book view previously rendered a tick on every block unconditionally
  (including inline image-only blocks) — this was a real inconsistency with
  scroll view's rule, fixed as part of this merge by having
  `createBookCard` check `isBlockTrackable(block)` before rendering a tick,
  and `initBookView`'s `totalBlockCount` filtering the same way.
- A standalone image *item* (`item.type === 'images'`) never had a tick
  either way — it never goes through `createBookCard` at all, so this was
  already correct before the fix above.
- `computeProgress(readSet, totalBlockCount)` computes the counter.
- Read state persists in `localStorage` under `readBlocks`, shared between
  both views (marking something read in book view shows as read in
  scroll view and vice versa — same key, same block IDs).

---

## Card Type Colours (`src/core/card-types.css`) — ✅ Current

| Type | Scroll border/bg | Book border/bg |
|---|---|---|
| `question` (item) | `#d32f2f` / `#ffebee` | `#c0392b` |
| `answer` (item) | `#4caf50` / `#f1f8e9` | `#27ae60` |
| `images` (item) | `#607d8b` / `#fafafa` | `#607d8b` |
| `note` (block) | `#b38f4f` / `#fdfaf2` | `#b38f4f` / `#fdfaf2` |
| `mantra` (block) | `rgb(255,0,0)` / `rgb(249,126,3)` | `rgb(255,0,0)` / `rgb(249,126,3)` — kept identical to scroll, unlike the rest of this table |
| `shloka` (block) | `#fbc02d` / `#fff9c4` | `#d4a017` / `#fffde7` |

Book view intentionally uses lighter tints and thinner borders (3px vs.
4-5px) than scroll view — print-friendly, minimal ink, per the original
book-view design intent (mantra is the deliberate exception noted above).
No container-id scoping needed (see **Module boundaries** above).

**Item type vs. block type — two different colour roles, not one.**
`question`/`answer`/`images` only ever apply to an *item* (a Q&A pair or an
images group); `note`/`mantra`/`shloka` only ever apply to a *block*
nested inside one. Scroll view keeps these as two genuinely separate
DOM elements — the outer `.card.X` (item) and, nested inside it, the
`.block-row.X` (block) — so both colours are simply, independently visible:
the item's border at the true left edge, the block's own border a little
further in, wherever that block happens to sit.

Book view flattens both into a **single** element's className:
`book-card ${item.type}${block.type !== item.type ? ' ' + block.type : ''}`
— e.g. a mantra block inside an answer item becomes one `<div class="book-card answer mantra">`.
Two colour rules on one element can't both set `border-left-color` — only
the one later in the stylesheet would win, silently dropping the other
(this is what had drifted: an answer+mantra card only ever showed mantra's
colour, never answer's, and an answer+images card similarly lost answer's
green to `.book-card.images`'s own colour). Fixed without touching the
merged-classes structure in `book-view.js`:
- The three **item**-type rules keep `border-left-color` (the true border,
  at the left edge) — `.images` is additionally guarded with
  `:not(.question):not(.answer)`, since scroll view has no
  `.block-row.images` equivalent (an images block nested in a
  question/answer gets no extra colour of its own there either — book view
  now matches, rather than letting `.book-card.images` win the cascade
  over the real item colour whenever "images" happens to also be the block
  type).
- The three **block**-type rules (`note`/`mantra`/`shloka`) use
  `box-shadow: inset 5px 0 0 0 <colour>` instead of `border-left-color` — a
  second, adjacent colour strip just inside the real border, the standard
  CSS trick for a second "border" without a second element. Since it's a
  different property than `border-left-color`, it can never compete with
  the item's own border colour — both are visible side by side, same as
  scroll view's two real nested elements, rather than one flatly
  overwriting the other.

---

## Pagination (Book View) — ✅ Current, simpler than originally designed

The actual implementation uses **native CSS multi-column layout**
(`column-count`/`column-width` on `#book-columns`, sliding via
`transform: translateX()` per spread) — the browser handles reflow
automatically. This is **not** the two-pass real-height-measurement +
binary-search card-splitting algorithm described in earlier design notes
(see **Future / Planned** below) — that was never built. The simpler CSS
approach works correctly for navigation/pagination purposes, but:
- There is no card-splitting — a block taller than one page is not split at
  a line boundary; CSS columns handle overflow by pushing the whole block to
  the next column/page instead.
- There is no per-block height measurement or bin-packing; the browser's own
  column layout decides where breaks fall.
- Standalone image items (`item.type === 'images'`) still get a guaranteed
  dedicated page — that part of the original design *is* implemented, via
  `.standalone-image` styling in `book-view.css`, independent of the
  column-layout mechanism.

---

## Print (Book View) — ✅ Current, but different mechanism than documented

`@media print` in `book-view.css` hides `.app-header`, `#scroll-container`,
`#back-to-message`, and `.book-nav`, then forces `.book-columns` to
**keep** `column-count: 2` (not reflow to a single column — the two
print-facing columns are the same "left page / right page" structure as a
screen spread, just no longer JS-paginated) while removing the JS sliding
(`transform: none`) and letting height flow freely (`height: auto`) across
as many physical sheets as the content needs — this alone makes the
*entire* book print as one flowing document, not just the currently-visible
spread.

This is **not** the `#book-print-container`/`renderPrintBook()` pre-render
pipeline described in earlier design notes. That pipeline was never built —
`renderPrintBook()` is (and remains) an empty stub, and no
`#book-print-container` element exists in `index.html`. It isn't needed:
the CSS-reflow approach above already satisfies the actual requirement
("print the entire book, not just the current page") on its own.

**Screen spread count and print sheet count are not expected to match,
and there's no fixed ratio between them (not 1:1, not 2:1).** Screen
pagination and print pagination are two genuinely independent layout
engines with different dimensions feeding them, not the same measurement
reused twice:
- Screen (`Dynamic`/`A4`) sizes `.book-shell` to simulate an *open book* —
  two A4 portrait pages side by side (~420mm) — with a fixed
  `aspect-ratio` governing its height. Print instead renders on the
  *actual* physical sheet (`@page { size: A4 landscape }`, ~297×210mm
  minus margins), auto-height, no aspect-ratio constraint.
- Screen's column gap (56px, `#book-columns`'s base rule) and print's
  (`25mm` ≈ 94.5px, print-only) differ.
- Font sizing is shared (`--font-scale`, applied identically per **Paper
  Size & Font Scaling** above), but it interacts with the two different
  widths above differently, and screen's `cqi`/`cqh`-driven sizing is
  disabled entirely for print (`container-type: normal`).

Given all of that, there was never an engineered guarantee that, say,
halving the screen spread count would predict the print sheet count — they
can reasonably diverge, and by how much isn't something resolvable from
source alone; it depends on real browser font-metrics at print time, which
this sandbox has no way to render and measure directly. The one thing that
*is* guaranteed, and is the actual requirement per REQUIREMENTS.md: the
entire book prints, completely, regardless of how many sheets it takes.

**Four real bugs found and fixed so far, all from screen-focused CSS
leaking into print without a strong-enough print-side override:**
- `#book-container { overflow-x: auto; }` (added for the on-screen A4/A3
  horizontal-scroll fix — see **Paper Size & Font Scaling** above) clips a
  *printed* page to whatever was scrolled into view on screen — browsers
  don't "unroll" a scrollable region onto extra pages, they just clip to
  it. Fixed with `#book-container { overflow: visible !important; }` inside
  `@media print`.
- Moving mantra/note/shloka's colour from `border-left-color` to
  `box-shadow` (see **Card Type Colours** above — needed so it doesn't
  compete with the item type's own border colour) put that colour under
  "background graphics" for print purposes, same category as
  `background-color`, which several browsers suppress by default unless
  the print dialog's "Background graphics" option is explicitly checked.
  Fixed with a blanket `* { print-color-adjust: exact !important; }` inside
  `@media print`, so both the pre-existing tinted backgrounds and the newer
  box-shadow strips print consistently regardless of that browser setting
  — `border-left-color`-based borders (the item-type colour) were never
  affected by this, since borders aren't "background".
- **An active A3/A4 screen setting was leaking its physical width into
  print.** `body[data-paper-size="a4"] .book-shell { width: 420mm; }` (and
  the `a3` equivalent) lives outside any `@media` query — deliberately, so
  it also establishes the default before print's own rules are evaluated —
  but that also means it matches during print, and its selector has higher
  specificity than the print block's own `.book-shell { width: 100% }`
  reset. Neither had `!important`, so specificity decided it regardless of
  which one was inside `@media print` — the screen-preview's physical width
  silently won, shrinking everything on the actual printed page to fit a
  size meant for on-screen preview, not the paper. Fixed by adding
  `!important` to the print block's reset, so it always wins regardless of
  what paper size was selected on screen.
- **A standalone image was capped to the same flat height as a small
  inline image, losing its "fill most of the page" sizing entirely** —
  and the first fix for this overshot in the other direction, losing the
  caption instead. Print's `.book-image { max-height: 140mm !important; }`
  — a bare selector, meant as a safe fallback for small inline images —
  has `!important`, which beats the standalone-specific
  `.book-columns .standalone-image .book-image { max-height: 75cqh; }`
  (no `!important`) regardless of the latter's higher specificity:
  `!important` always wins over non-`!important`, no matter how specific
  the losing selector is. (That screen-only `75cqh` value is moot in print
  anyway, since `cqh` needs containment print disables — see the note on
  `container-type` above.) The first fix gave standalone images their own
  `!important`, more-specific override at `220mm` — which is *larger than
  A4 landscape's actual usable height* (210mm − 2×15mm margin = 180mm). A
  `break-inside: avoid` card taller than a full physical page can't
  actually be kept unbroken (there's no page left to avoid breaking onto),
  and what browsers do with that impossible request is silently clip
  whatever comes after the point where the page ends — the caption, being
  last in the card, disappeared specifically in print despite rendering
  fine on screen. Recalibrated to `150mm` for the image / `170mm` for the
  card (comfortably under A4's real 180mm once the caption and card
  padding are added), with a `body[data-paper-size="a3"]` override raising
  both to `230mm`/`250mm` for A3 landscape's genuinely larger usable height
  (297mm − 30mm = 267mm) — the same paper-size-aware pattern already used
  for width elsewhere in this file.

---

## Testing — ✅ Current

- **Unit** (Jest + jsdom, via `babel.config.js` for ES module syntax):
  `test/unit/data.test.js`, `src/core/blocks.test.js`, `src/core/media.test.js`,
  `src/core/read-tracking.test.js`, `src/core/settings.test.js`,
  `src/core/paper-size.test.js`, `src/core/font-scale.test.js`, `src/header/header.test.js`,
  `src/views/scroll/scroll-view.test.js`, `src/views/book/book-view.test.js`.
- **E2E** (Playwright, `test/e2e/` — mirrors `src/views/`, see **Directory
  Structure** above for why):
  - `test/e2e/book/`: `book-view.test.js`, `book-view-print.test.js`
    (Video/QR/read-tracking "state" tests each pair a precise assertion
    with a full-page screenshot — see its own header comment for why both;
    also includes Dynamic/A4/A3 print screenshots), `book-view-screenshots.test.js`
    (+ `-snapshots/`), `book-print-regressions.test.js`.
  - `test/e2e/scroll/`: `scroll-view-print.test.js` (same
    assertion+screenshot pairing as book's equivalent, plus Dynamic/A4/A3
    print screenshots), `scroll-view-screenshots.test.js`
    (+ `-snapshots/`), `language-filter.test.js`, `media-visibility.test.js`,
    `read-tracking.test.js`, `reply-excerpt.test.js`, `site-preview.spec.js`.
  - `test/e2e/core/`: `paper-size-font-scale.test.js`, `zen-mode.test.js`,
    `read-tracking.test.js`, `language-filter.test.js` — see the note below
    on the last two; they were originally miscategorized into `scroll/`.
  - `test/e2e/test-utils.js`: shared helpers, not a test file itself
    (doesn't match `*.test.js`/`*.spec.js`, so Playwright doesn't try to
    run it) — currently just `hasClass()`, see the gotcha below.

**Gotcha: `toHaveClass(/foo/)` is a substring match against the entire
class attribute, not a token match.** This silently breaks for any element
whose own *base* class name contains the token you're checking as a
substring — `.read-tick` is exactly that case: its unmarked base class is
literally `read-tick`, which already contains `read` with no modifier
class present at all. `expect(tick).not.toHaveClass(/read/)` therefore
fails even when correctly unread (this shipped and failed in CI — see the
"clicking the tick again" test), and — easy to miss, since it doesn't fail
loudly — the positive form `toHaveClass(/read/)` was vacuously true
regardless of whether the tick had ever actually been marked read,
silently checking nothing. Fixed everywhere this pattern touched
`.read-tick` specifically, using `test-utils.js`'s `hasClass()` (exact
`classList.contains()` check) instead. Assertions against the *block*/card
element's own class (not the tick) are unaffected — none of the type names
(`answer`, `mantra`, `note`, etc.) contain `read` as a substring, so the
regex form is safe there. Applies to any future class check too: if the
element's own base class could contain the substring being matched,
`toHaveClass(/regex/)` isn't safe — use `hasClass()`.
- `playwright.config.js` explicitly sets `reporter: [['html', {open:'never'}], ['list']]`
  — without this, no reporter writes an HTML report at all (Playwright's
  built-in default doesn't). `testDir`/`testMatch` needed no changes for the
  `book`/`scroll`/`core` split — Playwright recursively discovers
  `*.test.js`/`*.spec.js` under `testDir` by default.
- Screenshot baselines are Linux-only (`*-linux.png`), generated via a
  dedicated `update-snapshots.yml` GitHub Actions workflow rather than
  locally, so they're consistent regardless of contributor OS. The
  paper-size print screenshots specifically exist because a real bug (an
  active A3/A4 screen setting leaking its width into print — see **Print
  (Book View)** below) shipped undetected precisely because nothing ever
  visually compared print output with a non-default paper size selected;
  every other check only covered the numbers in isolation.
- **Moving/renaming a file that has snapshot baselines needs a dedicated,
  no-other-changes commit/PR first** — a plain `git mv` of the old
  `*-snapshots/*.png` files to their new path, same filenames, committed
  on its own. Content and filename both staying identical is what lets
  GitHub recognize it as a rename rather than a delete+add, so the PR shows
  zero diff noise. Only *after* that lands should the actual behavior
  change (what the screenshot now looks like) go in as its own commit —
  that one will show a real, reviewable image diff, because the path was
  already stable going in. Bundling the move and the behavior change into
  one commit loses the diff entirely: GitHub has nothing to compare the new
  content against, since as far as it's concerned the old path just
  disappeared and an unrelated new one appeared.

---

## Known Gaps / Accepted Behaviour

- **Pagination and print both work via simpler mechanisms than originally
  designed** (native CSS columns; CSS reflow rather than a pre-render
  pipeline) — see the two sections above. Functionally sufficient for the
  current requirements; not what earlier design notes described.
- **No migration path** for settings saved under the old
  `displaySettings`/`activeLangs` keys — accepted as fine for a single-user
  project.
- Caption/user-authored text inserted via `innerHTML` in a few places is not
  HTML-escaped — low real risk since `data.json` is author-controlled
  content, not user input.
- Search in book view (`searchBookView`) jumps to the first spread
  containing a text match by scanning rendered `.book-card` elements'
  `offsetLeft` — works, but has no highlighting of the matched text itself
  (unlike scroll view's filter, which the user visually confirms by
  what's left on screen).
- **No real printed page numbers.** `.book-static-foot`'s on-screen numbers
  are JS-computed from spread index and explicitly hidden in print
  (`display: none !important` — see **Print** above); print itself has no
  page-numbering mechanism at all today, cover or no cover. A future
  `@page`/`counter(page)` footer would be independent of the on-screen
  spread math and would need its own "skip/restart at the title page" rule
  regardless of the cover feature.

---

## Future / Planned (not built)

### Book View Pagination (original design, superseded above)
Two-pass real-height algorithm — measure every card in an off-screen probe
at true column width, then bin-pack onto pages using real pixel heights;
card splitting at line boundaries via binary search for any block taller
than one page. Superseded by the simpler CSS-column approach that's actually
shipped — revisit only if a real case shows up where CSS columns' overflow
behaviour (pushing a whole tall block to the next page rather than
splitting it) is genuinely a problem in practice.

### Print (original design, superseded above)
A hidden `#book-print-container` pre-rendering every spread with explicit
page breaks, QR codes enlarged to 80px, greyscale video thumbnails. Superseded
by the CSS-reflow approach that's actually shipped, which already satisfies
the core requirement without needing a separate render pass.

---

## Ids and numbering (Current State)

- Every item and block has a **permanent, opaque id** (6 characters, e.g. `bkr39k`). It only identifies; it is
  never renamed, so links to a block keep working when content is reordered. **Adding content:** write the new
  item/block without an `id` (or copy one and delete its `id` line), then run `node scripts/new-id.js --fill`; it
  gives every id-less item and block a fresh id and changes nothing else. (`node scripts/new-id.js 5` just prints
  ids.) `data.test.js` fails with the fix spelled out if an id is missing, malformed or duplicated, if a `num` is
  missing, or if a reference points at nothing.
- The numbers readers see (`A-3.1`) come from `num`. A question has its own `num`; an **answer that references a
  question has no `num` and takes the question's**, so Q and A always share a number. An answer with no question
  to follow (e.g. one that replies to blocks of other answers) keeps its own `num`. Blocks have `num` too (the .1).
  The label letter comes from the block/item type (S shloka, N note, I images, M mantra; otherwise Q / A).
- Reordering = move the objects in `data.json` and edit the questions' `num` (and any standalone answers').
- Read ticks are stored by block id. On load, ticks whose block no longer exists are dropped
  (`pruneUnknownReadIds`), otherwise they would inflate the progress count.

---

## Share links (Current State)

- Link = page address + `#/s/<id>[,<id>…]` (hash routing: the site is static, no server to route paths). An **item id**
  shows the whole card; a **block id** shows just that block. Ids only — never numbers — so reordering never breaks links.
- `src/core/share.js` (pure: parse/build links, what a link resolves to), `src/core/share-ui.js` (the share icon and the sheet:
  bottom sheet on phones, popover beside the icon on wide screens; Copy link, native "Share…" where the browser has it),
  `src/core/share.css`. Icons: every block in both views, plus one per card in scroll view. Hidden in print.
- The page a link opens (`renderSharedView` in `app.js`) is the scroll renderer fed only the shared items, with
  `opts.indexData` = full data so labels (A-3.2) and the question excerpt above a shared answer still resolve. It has a
  plain-text title bar and **no header, Home, book view or links** — and it never touches the visitor's saved
  `lastScreen` / `viewMode` / scroll / read ticks. Editing the hash while open reloads the page into the right mode.
- Not a secret: `data.json` is still public and anyone can open the site's root address. This only controls what a
  shared link shows.
- Not built yet: per-block link previews for WhatsApp etc. (those apps ignore everything after `#`; needs a generated
  static page per block).

---

## AI assistant ("Ask AI") — ✅ Phase 1 current

Opt-in (**Settings → AI assistant: Off | Cloud | Local**, with a Configure button for Cloud and Local, setting `aiEngine`
in `src/core/settings.js`, default `off`). An **Ask AI** chip inside the header search box appears only when
the chosen engine is usable; it opens the side panel (hidden in print). The panel
behaves exactly like the Study panel, because both use `src/core/panel-layout.js`: on a window at least 1000px wide the page
makes room for it and the header keeps its full width; on a narrower window or a phone it is an overlay.

```
ai/
├── config.js          deploy-time values: CLOUD_ENDPOINT, WebLLM URL, LOCAL_TIERS (model per size)
├── retrieval.js       in-browser BM25 + tag boost over data.json, spelling-folded Latin terms (no build step)
├── prompt.js          system rules, message building, [A-3.1] citation parsing
├── rag.js             single-shot RAG: retrieve -> one engine call
├── ai-panel.js / .css Settings picker, Ask button, drawer, citation chips (page layout: core/panel-layout.js / .css)
├── engines/           cloud.js (via proxy), custom.js (reader's own service + key), local.js (WebLLM/WebGPU), index.js
├── ai-config.js       the Configure dialog (on-device size; own service and key)
└── proxy/             worker.js (+ test), wrangler.toml, README.md — the Cloud proxy (deployed separately, not part of the site)
```

- **Retrieval is the swappable seam.** Everything else only calls
  `createIndex / search / getContext`; a semantic retriever can replace
  `retrieval.js` if the eval harness (phase 2) shows lexical search falls short.
  Kannada-script words are indexed as character trigrams (agglutinative
  suffixes); there is no Kannada-script <-> transliterated-Latin mapping yet.
- **Grounding (enforced in code, `rag.js`, not just in the prompt):**
  - Nothing relevant found = "not covered", with no model call.
  - An answer that cites no real passage is **never shown**; the reader gets the closest passages, word for word.
  - The on-device model only writes a two-sentence pointer; the passages are shown verbatim under it ("From the book").
    The hosted model's answer shows just the passages it cited, collapsed.
  - Raw model text is not displayed while it is being written, because it hasn't been checked yet.
  - A follow-up that matches nothing alone ("really?") is searched together with the previous question.
  - Limit: a citation proves the model *pointed at* a passage, not that it described it correctly
    (an on-device model once reversed a passage's meaning). The verbatim passages beside the answer are the safeguard. Citations the
  model invents are never linked. Model output is rendered with
  `textContent`, never `innerHTML`.
- **Privacy:** Cloud sends the question + retrieved passages to your proxy;
  the API key lives only in the proxy. Local sends nothing.
- **Cloud has two sources (setting `aiCloudSource`, chosen in Cloud's Configure…):** `site` (the default: this site's own
  free assistant, the proxy below) or `own` (the reader's own AI service, engine `custom` in `engines/custom.js`). With `own`
  the reader picks a format in **Configure…** and gives their own key; the browser calls that service directly, so none of it touches the site's proxy, limits or budget.
  Two formats: `anthropic` (fixed to Anthropic's address, sent with Anthropic's browser opt-in header) and `openai` (the
  chat-completions format OpenAI and many other services and local servers such as Ollama share, at a base URL the reader
  gives; falls back to `max_completion_tokens` when a service demands it). Rules enforced in code and tests: the address must
  be https (plain http only for localhost, so a key is never sent in the clear to anyone else); a stored address is ignored for
  `anthropic` so that key can only go to Anthropic; the key is **not** in the settings object (`saveSettings` strips anything
  but provider/address/model) but in its own storage, **this tab only by default**, kept on the device only if the reader ticks
  "Remember"; "Forget my key" clears both; the dialog never shows the saved key back; errors name the host and never contain the
  key (an echoed key is scrubbed from the service's message). The own-service engine is treated as a full-size hosted model by `rag.js`
  (same passages budget and answer style as Cloud, with the same grounding checks and verbatim passages). It needs the service
  to allow requests from a web page (CORS); if it doesn't, the reader is told that. Picking Cloud while it is set to the reader's own service and not yet set up opens
  Configure at once.
- **Local sizes:** setting `aiLocalModel` = `small` (Qwen2.5 1.5B, about 1 GB) / `medium` (3B, about 2 GB) / `large` (7B,
  about 5 GB), defined in `config.js` `LOCAL_TIERS` with each size's f32 compatibility build. All six model ids were checked
  against WebLLM 0.2.79's own list; re-check when WEBLLM_URL's version changes. Only one on-device model is held in graphics
  memory: choosing another size frees the old one. **Not yet tuned:** medium and large still use the small model's rules in
  `rag.js` (two-sentence pointer, 4 passages); loosen them only after judging real answers from the bigger models.
  Arbitrary model ids from WebLLM's full list are not offered (a conscious choice: each id needs checking).
- **Cloud proxy (`proxy/`, deploy steps in `proxy/README.md`):** `worker.js` + `wrangler.toml`, deployed by the
  manual *Deploy AI proxy* workflow (the site itself is still served straight from the repo). **Free by default:**
  backend `workers-ai` (Cloudflare Workers AI through the `AI` binding, model Gemma 4 26B A4B, thinking turned off
  because it can use up the answer budget). Needs no API key and no card; the free plan gives 10,000 neurons a day and
  Cloudflare itself refuses requests beyond it (no overage billing on Workers Free). `BACKEND = "anthropic"` (paid, needs the
  ANTHROPIC_API_KEY secret set in the Cloudflare dashboard, never GitHub) remains available.
  Layers, cheapest first: origin allow-list and size/shape checks; Cloudflare rate-limit bindings (per IP and
  site-wide, per minute — approximate by design); an exact daily budget in a Durable Object (`Budget`: questions/day,
  questions per IP/day, input and output tokens/day from the model's reported usage — estimated if it reports none — UTC
  reset, IPs stored only as short hashes), with defaults sized so a worst-case day stays under the free allowance; and the
  provider's own cap. The Worker **fails closed**: a missing binding, limiter or counter refuses the question rather than
  skipping the cap. Refusals carry `{ error: <code> }` (`rate`, `busy`, `ip-daily`, `budget`, `unavailable`) and
  `engines/cloud.js` maps each to a plain message. **An empty model answer is not an error:** the Worker logs why
  (`empty answer ...`, never the question) and returns empty text, and `rag.js` treats it like any uncited answer (shows
  the matching passages). Covered by `proxy/worker.test.js`. **Not verified against the real service:** the Workers AI
  call itself (its binding needs a live Cloudflare login even for local runs, so only a fake binding built from Cloudflare's
  documented response shape is tested) and Gemma 4's answer quality on Kannada: judge from real questions.
- **Configure shows only the chosen engine's settings:** Cloud opens the choice between this site's assistant and the reader's
  own service (the service form appears only when "my own service" is picked); Local opens just the on-device sizes. Saving
  one never touches the other's saved values or the key; choosing "this site's assistant" keeps a previously saved own service
  and key for later. Off has nothing to configure. The dropdown has just three choices (Off / Cloud / Local) on both the
  Settings menu and Home. No provider is labelled free or paid in the dialog (a reader knows which key they paste). There is no
  migration of old saved values: the site isn't shared yet; add one (an older `aiEngine: 'custom'` meant "Cloud, own service")
  before it is.
- **An unusable engine is never called:** `ask()` checks `engine.available()` first and shows the reason (e.g. "Cloud AI isn't
  set up for this site yet.") instead of calling it. `cloud.js` also refuses an empty address (an empty address would post to
  the page itself and get HTML back, which showed up as "Unexpected token '<' ... is not valid JSON") and turns any unreadable
  reply into a plain message. `config.js` now carries the deployed Worker's address, so a fresh copy of the project doesn't switch
  Cloud off.
- **Surviving a reload:** browsers discard idle background tabs and reload them on return, which used to wipe the panel.
  `ai-panel.js` now keeps the panel's open/closed state, the conversation (answers, citations, passages cut to what is
  shown) and the follow-up memory in **sessionStorage** (`aiPanelSession`): it survives a reload or a discarded tab, is
  confined to that tab, and is gone when the tab closes (nothing is kept on the device afterwards; never localStorage). Last 24
  entries only. Restored text is drawn as text, never markup; damaged saved data is ignored. It is read at the very start of
  `initAi`, before anything can overwrite it, and the panel stays closed if the assistant is off or unusable.
- **Local engine failures while answering** (`engines/local.js`): a lost graphics device (the browser/OS reset the GPU, which
  can happen while a tab sits idle) or running out of graphics memory used to leave the model object broken until a page
  reload. They now drop the model (so the next question reloads it from the on-device cache, no new download), and give their
  own plain message (code `LOCAL_GPU_LOST`). **No "Try compatibility mode" button for these**: that button is for shader-compile
  failures only, and the f32 build needs *more* memory, so it would make an out-of-memory failure worse.
- **Cloud unreachable:** a blocked (CORS), offline or wrong-address request is reported by browsers only as "Failed to fetch".
  `engines/cloud.js` shows "Couldn't reach the cloud assistant" and logs a console hint for the owner. The Worker only answers
  origins listed in `ALLOWED_ORIGINS` (`wrangler.toml`): the live site plus `http://127.0.0.1:3000` and `http://localhost:3000`
  for local testing. A page on any other address or port is blocked by the browser; add it there and redeploy.
- **Panel with AI off:** the panel can still be open when the assistant is switched off; a question then shows the
  reader's words and a one-line explanation, never silence.
- **Local failures:** WebGPU shader-compile errors ("Invalid ShaderModule…") happen on
  some browser/GPU/driver combinations. The engine checks for a real GPU adapter, retries
  once after clearing WebLLM's cached wasm, then shows a plain message with a
  "Try compatibility mode" button (f32 build of the model, larger download).
  Once compatibility mode has worked it is remembered (localStorage key `aiLocalCompat`,
  expires after 30 days, tied to the model id) so reloads skip the failing build.
- **Drawer behaviour:**
  - Only one of the Ask AI and Study panels is open at a time (opening one closes the other). Closing with the close button or Esc from inside the panel puts focus back on the Ask AI button.
  - Resize by dragging its left edge (arrow keys too; double-click or Home resets), or the ⤢ button for a wide reading size. Width is saved in Settings (`aiPanelWidth`).
  - A citation chip opens the passage in the view the reader is already using (Book turns to the right spread; Scroll scrolls to it). If the drawer would sit on top of that passage it steps aside to a "Back to answer" button instead of vanishing; one tap restores the same conversation.
  - "Show N more matching passages" lists further matches (up to 12) for broad one-word queries.
  - "really?" and other follow-ups with no searchable words: searched together with the previous question; the on-device model isn't asked again (it would only repeat itself), the hosted model is.
- **Done, partly:** the conversation now survives a reload (sessionStorage, this tab only, last 24 entries; see "Surviving a
  reload"). **Still to do:** a "clear conversation" button.
- **Built, not yet verified on his machine: Local with a model already on the computer** (`engines/local-server.js`). In
  Local's Configure, "A model already on this computer" uses a local model server (Ollama, LM Studio, llama.cpp) through the
  chat-completions format; nothing is downloaded by the page and clearing browser data doesn't remove the model. Settings:
  `aiLocalSource` (`browser` default | `server`) and `aiLocalServer` `{ baseUrl, model }` (default `http://localhost:11434/v1`),
  separate from the Cloud own-service settings. The engine reports id `local`, so the privacy note and `rag.js`'s small-model
  budget treat it as on-device. Only loopback addresses are accepted (checked in the dialog and again in the engine); no key.
  The note says "only to the model server at <host>, on this computer", not "nothing leaves", because a server can itself
  forward to an online model (e.g. Ollama's cloud models). "Check connection" asks `/models` and fills the Model box's choices.
  Requests carry `targetAddressSpace: 'loopback'`, which is what lets recent Chrome/Edge show their local-network permission
  prompt. **Verify on his machine:** (1) Ollama's `OLLAMA_ORIGINS` including the site's address (and LM Studio's CORS switch);
  (2) what the reader sees if the browser's permission prompt is dismissed or denied (the error message names both causes, but
  it is one network error to a page, so this can't be told apart in code); (3) Safari/Firefox behaviour toward `http://localhost`
  from an https page is unchecked.
- **Built, not yet verified with a real model: save the downloaded model to a folder, load it back** (`engines/model-files.js`,
  buttons in Local's Configure under "In this browser"). WebLLM 0.2.79 keeps a model in the Cache API: `webllm/config`
  (mlc-chat-config.json), `webllm/model` (ndarray-cache.json, params shards, tokenizer files), `webllm/wasm` (the record's
  `model_lib`), each keyed by file address. Save copies every cached file of every offered model that is *completely* cached
  into plain files plus `pooja-model-manifest.json` (written last, so an interrupted save is refused, not half-loaded); Load
  checks everything first (manifest, each address belongs to an offered model, files present, sizes match the manifest and
  ndarray-cache.json) and only then puts the files back under the same addresses, so WebLLM finds a full cache and downloads
  nothing. Save needs `showDirectoryPicker` (Chrome/Edge on a computer); Load also works through a folder `<input>`. Weight
  contents can't be verified, only sizes. It depends on WebLLM's internal cache layout, so re-check it with any WebLLM upgrade
  (the manifest records the version; a mismatch is a warning and anything missing is downloaded). Tested with fakes
  (`engines/model-files.test.js`) and the real Cache API plus a real folder handle (`test/e2e/core/model-files.test.js`, using a
  small stand-in model); the real multi-GB model and the real folder picker were not exercised. **Verify on his machine:** save
  after a real download, clear site data, load, confirm Local starts with no network traffic.
- **Built, not yet verified in a real browser: persistent storage, a download folder, and download-into-a-folder-first** (`engines/model-folder-memory.js`,
  `downloadModelToFolder` in `engines/model-files.js`, hooks in `engines/local.js`, the offers in `ai-panel.js`, the folder row in Configure). (1) When Local's
  first use starts (the click that sends a question, never page load) the engine calls `navigator.storage.persist()` without waiting for the answer; it only
  stops automatic eviction, not the reader clearing site data. (2) Everything works on the **selected size only**: Save copies just that size from the
  browser's cache, Load restores just that size (a folder without it says so), and the manifest keeps other sizes already listed. (3) **Configure, \"On-device
  model\":** each size shows tags (In browser / Not in browser / Not downloaded, and In folder once the folder is readable). The browser tag is found by
  looking in the cache for the model id's usual address (`MODEL_HOST`), without loading WebLLM, so it is best effort and cosmetic. Folder row: Choose folder
  (picker with write access, remembered at once), Change, Forget, and Check folder when the browser hasn't allowed reading it yet. Buttons depend on the
  selected size: Load X now (in folder, not in browser), Download X into folder (in neither), Save X to folder (only in browser); Save uses the remembered
  folder when write access is granted. \"Load from a folder\" is only a fallback link for browsers without a folder picker (Firefox, Safari): it loads the selected size through a file input, and those browsers show no download folder row. In Chrome and Edge, Change\u2026 plus Load now covers loading from any folder. (4) Just before Local would download (model not
  completely cached) the panel loads the selected size from the remembered folder (no question if the browser still allows reading, one click otherwise);
  if the folder has no copy, or none is chosen, it downloads into the chosen folder (no question if write access is still granted, otherwise one click) or
  offers \"Choose a folder / Browser only\" (Chrome/Edge on a computer only). `downloadModelToFolder` streams one model (config, file list, weights,
  tokenizer files, compiled code) to disk, keeps weight files already there at the right size (a resumed download), checks sizes, writes the manifest last;
  then `loadModelsFromFolder` puts it in the cache. Tokenizer files and compiled code are best effort (WebLLM fetches a missing one itself); the tokenizer list
  comes from `tokenizer_files` in mlc-chat-config.json, assumed, not yet checked against the real file. The Configure download button fetches the normal
  (f16) build; if the device needs the compatibility build, Local's first start offers that one. It costs disk space twice (folder + browser) and a second
  pass of copying. Declining, cancelling or any failure leaves the normal browser download to go ahead; Stop stops. Unit tests with fakes
  (`model-files.test.js`, `model-folder-memory.test.js`, `ai-panel-folder.test.js`, `ai-config.test.js`); real IndexedDB check in
  `test/e2e/core/model-folder-memory.test.js` (not run yet); the \"Choose a local model\" dialog has layout checks and screenshot baselines in
  `test/e2e/core/model-dialog.test.js` (baselines not generated yet: run `npm run test:update-snapshots` or the Update Playwright Snapshots workflow once, and review the images). **Verify on his machine:** choose a folder, download a size into it, clear site data, reopen
  Configure (tags, Load now), change the size; the permission prompt after a browser restart; the folder holds the tokenizer files and Local starts with
  no further downloads.
- **TODO (decide later):** keep or remove the optional Anthropic backend in the proxy (`BACKEND = "anthropic"`, off by default;
  the free Workers AI backend is the default). He tests with his own Anthropic key meanwhile.
- **Done (after the tags review, 2026-11-16):** the tag boost already existed (a tag hit counts as 3 body hits) and works with the
  new spaced tags ("shasana" or "devata" alone hits the tag). Latin terms (tags, text and queries alike) are now folded to a
  rough sound-key by `foldLatin` (aa/ee/oo, w/v, sh/s, aspirate h, doubled letters, final "a"), so "Poojyapaada" finds what
  "Pujyapada" finds and "shreepala", "argya", "nischaya", "mudhata" no longer return nothing. Tagged blocks without text
  (photos) are indexed as `textless` chunks so a tag can find them; `search(..., {textOnly: true})`, `getContext` and
  `moreMatches` leave them out (nothing to read), and the eval searches text-only. Eval is unchanged (recall@1/3/5 65/81/89%, MRR 0.75).
- **TODO:** related-question chips built from shared tags (no model needed); they can use the textless photo chunks.
- **Tried and rejected (measured with the eval):** boosting question blocks over answer blocks made recall worse
  (recall@5 86% -> 81% at 1.15x, 70% at 3x), so retrieval weights are unchanged.
- **Known gaps:** Cloud (either source) is non-streaming; Local needs WebGPU and a pinned WebLLM
  version/model id that must be re-verified before deploy.
- **Retrieval eval (`src/ai/eval/`, run `npx jest ai/eval --verbose`):** 41 draft questions (English, Kannada, Kannada in
  English letters, one-word queries, and some the book doesn't cover). Gold answers are permanent block ids, so
  renumbering doesn't break them (the test flags stale labels). Baseline when drafted: recall@5 86%
  (en 83%, kn 100% on 8 questions, translit 83% on 6), recall@1 68%. `floors.json` makes a regression fail the build;
  raise the floors when retrieval improves. **The questions and gold labels are my draft: please review them,
  especially the Kannada and transliterated wording.** Measures search only, not answer quality or model cost.
- **Planned (measured, not assumed):** eval harness, optional agent step

## Video navigator ("Watch") — ✅ built; transcripts fetched, Gemini translations in progress (done in sessions; `node scripts/translate-transcripts.js --check` shows how far)

The book cites YouTube videos as evidence. Under an answer, **Watch** buttons now open the
video in a player on the page, at the moment the answer is about. Clicking any video thumbnail
also plays it in that player instead of a new tab (Ctrl/Cmd/Shift-click and middle-click still
open YouTube). The player always carries an "Open on YouTube" link: some videos forbid
embedding, and offline there is no player.

**It is not an agent loop, on purpose.** Nothing here calls a model. The idea that came with this
feature (an agent that queries transcripts and tells the frontend where to seek) is a retrieval
problem, and a deterministic search does it with no extra cost, no latency and no new way to be
wrong: the seconds come from the author's marks or the transcript, never from a model. An agent
step (phase 3 below) can call `findMoments` as a tool later, if the eval says it helps.

Three kinds of evidence, best first (`src/ai/video-nav.js`):

1. **Marks** — moments you note by hand in `data.json`:
   `"videos": [{ "url": "...", "youtubeId": "...", "marks": [{ "t": "12:34", "label": "Veeranatha shloka" }] }]`.
   `t` is seconds or a clock time (`754`, `"12:34"`, `"1:02:03"`). Most reliable; needs no transcript. Validated by the schema.
2. **Transcript windows** — `assets/transcripts/<videoId>.json`, searched in ~30 s windows that share one
   cue with the next. Same tokenizer and BM25 as the passage search (`retrieval.js`), so Kannada trigrams and
   transliteration folding work here too (Devanagari is indexed as trigrams as well, for the Hindi transcripts).
   The result starts 2 s early so the first word isn't cut off.
   A file holds a **main track** (the language that is spoken; most of the book's videos are Hindi) and optional
   **translated tracks** (`alt`: machine translations into Kannada and English, made with Gemini by
   `scripts/translate-transcripts.js`, see below; YouTube's own translations are supported too but are poor and often refused).
   Every track is searched by its own words and times, so a Kannada or English question can find a second in a
   Hindi-spoken video. A hit from a translated track is labelled "Machine-translated ... check by listening": by
   "Gemini from this video's transcript" when the track has `via: "gemini"`, otherwise "from YouTube's captions".
   YouTube's auto-captions also mark non-speech in square brackets (`[संगीत]`, `[Music]`, `[Applause]`). These are removed
   when a transcript is read (short bracketed bits only; a cue that was only a tag disappears), so a tag is never searched
   or shown in a snippet. This is done in `src/ai/video-nav.js`, so it applies to the transcripts already saved.
3. **The passage's own video** — a video attached to a block the answer shows is always offered, from its start
   (or the `?t=` already in its link), even if no word of the question matched inside it.

Ranking: a video attached to a passage the answer shows is boosted (x1.5); a result below 30% of the best is
dropped (a common word in a long line is not the right video); one result per video; at most three.

**Grounding rules kept:**
- Videos are offered only next to an answer from the book (a question the book doesn't cover offers none).
- The words that matched are shown under the button, in quotes, with where they came from ("From YouTube's
  captions, which can be wrong"); the author's marks need no such note. Text only, never markup.
- If building the video index fails for any reason the answer is shown without Watch rows; it is never held back.

**Transcripts** are made offline and committed (a static site can't read YouTube captions from the browser):

```
node scripts/fetch-transcripts.js            # spoken-language captions (+ Kannada/English translations) via yt-dlp, only what is missing
node scripts/fetch-transcripts.js --check    # no network: which videos have none; exit 1 if any
node scripts/fetch-transcripts.js --import-whisper <videoId> out.json --lang kn   # Whisper output (free, local)
node scripts/fetch-transcripts.js --reindex  # rebuild assets/transcripts/index.json from the files there
node scripts/translate-transcripts.js --dry-run   # Kannada/English for ONE video, printed next to the Hindi, nothing written
node scripts/translate-transcripts.js        # the Gemini translations (below); npm run transcripts:translate
```

The run goes in two phases (main tracks of every video first, then the translated extras) and saves after every
video, so Ctrl-C is safe. YouTube refuses subtitle requests that come too fast (HTTP 429), and yt-dlp reports that
only as a *warning* with a clean exit and no file: an earlier version hid warnings and read that as "no captions".
Now warnings are read, a refusal stops the run at the first one (rerun later; it asks only for what is missing), and
neither a refusal nor an unexplained failure is ever recorded as "no captions". `--verbose` shows what yt-dlp says;
`--cookies-from-browser edge` can help when YouTube keeps refusing. (yt-dlp also nags about a missing JavaScript
runtime; if downloads keep failing, `winget install DenoLand.Deno` is what it recommends. Unverified here.)

### Translating the transcripts with Gemini (`scripts/translate-transcripts.js`)

Most videos are spoken in Hindi; the questions and the book are Kannada / English. A Kannada question cannot match
Devanagari words, so each transcript also gets a Kannada and an English track, translated cue by cue with Gemini
(`scripts/lib/gemini.js`, free AI Studio key in `GEMINI_API_KEY`; `GEMINI_MODEL` or `--model` to change the model).
It is a one-time job (about 120 requests for the 38 transcripts of November 2026) and is meant to be run by hand, not in CI.

```
node scripts/translate-transcripts.js --dry-run                  # first 30 cues of bgldj0TMZB4: Hindi, Kannada, English; writes nothing
node scripts/translate-transcripts.js --dry-run --ids <videoId> --cues 60
node scripts/translate-transcripts.js --check                    # no network: per video, how many cues are translated; exit 1 if any are not
node scripts/translate-transcripts.js                            # everything that is missing; saves after every batch
node scripts/translate-transcripts.js --max-requests 40          # spread the work over days if the daily quota is small
```
Other options: `--ids`, `--langs kn` (Kannada only), `--batch 50`, `--pause 7000` (ms between requests), `--cooldown 65000`
(wait after an HTTP 429), `--max-429 3`, `--timeout 90000` (give up on one request after this many ms), `--retry-wait 30000`
(wait after a timeout or a 5xx), `--max-transient 4`, `--force`, `--glossary <file>`. On Windows, a console often cannot draw Kannada:
use Windows Terminal, or write the dry run to a UTF-8 file (`... --dry-run | Out-File -Encoding utf8 dry.txt`).

**What it writes.** In each `assets/transcripts/<videoId>.json`, for every target language that is not the spoken one, an
`alt` entry `{ "lang": "kn", "source": "translated", "via": "gemini", "model": "...", "segments": [[start, text], ...] }`.
The main track is never touched. Each alt cue has exactly the start second of one main cue (a data test checks this), so a
Kannada hit opens the video at the same second as the Hindi it came from. A Gemini track replaces YouTube's translation of
the same language; other tracks stay. A video spoken in Kannada gets only English.

**One request = a batch of cues, both languages.** Cues go out as `{i, t}` with the three cues before the batch as
context; the answer must contain every `i` exactly once, a non-empty text for each language, nothing unknown, the right
script (Kannada letters for `kn`, Latin for `en`) and a plausible length. Anything else throws away the *whole* answer,
and what happens next depends on what was wrong:
- **One named cue is unusable** (not in the language, empty, absurd length): that cue is taken out and asked alone, and the
  cues before and after it are asked as two batches (3 requests instead of a halving chain). A cue that is wrong again alone,
  twice, is **kept unchanged** in the alt track, which is what the prompt asks for with a garbled shloka anyway (the log says
  "kept unchanged"). Three such cues in a row with no good batch between stop the run ("the model is not working"), so a
  broken model cannot turn a whole video into copies of the Hindi.
- **The answer is broken as a whole** (bad JSON, unknown or repeated ids, cues missing): the batch is asked again in two
  halves, down to a single cue; a cue that still fails is **left out** (a gap, never a shifted timestamp) and a rerun tries
  just that one. After such a failure the next batches are half as big (down to 8, or to `--batch` if smaller), and after
  three good ones they grow back, because long answers break more often.
Alignment is checked; **meaning is not**.

**Faithful, not corrected: what really happens.** The prompt says to translate what the captions say (mistakes included)
and to give back unchanged any cue that is not intelligible speech, such as a Sanskrit/Prakrit shloka the recogniser
garbled. Seen in the first real run (gemini-3.6-flash): garbled shloka cues do come back unchanged, but the model also
**quietly repairs recognition slips it can recognise** ("भक्तावर" -> Bhaktamara, "अष्ट पाउड" -> Ashtapahuda, "सहयोग केवली" ->
Sayoga Kevali); the owner checked these and they were right, so this is accepted. Slips it cannot recognise are translated
literally and come out as nonsense ("विक्री जीव" -> "sold beings"): the Hindi captions are the weakest link, not Gemini. About
0.5 % of cues keep a few Devanagari words inside the translation (a leftover `[संगीत]` tag, a garbled fragment). Any
of this is the model's judgement, which is why the page labels these lines and why a **mark** written by hand remains
the reliable way to point at a shloka.

**Glossary (`scripts/glossary.json`).** Entries `{ hi: [spellings the captions may use], kn, en }`; only the entries whose
Hindi occurs in a batch are sent with it (for a video spoken in Kannada, those whose Kannada spelling occurs, so its English follows the glossary too), so the Kannada spellings follow the book (86 terms: 68 seed terms plus 18 added after the first real run, e.g. प्रशस्त -> ಪ್ರಶಸ್ತ because Gemini had written ಪ್ರಶಸ್ತಿ, "award"; `inBook` counts how often
the Kannada spelling occurs in `data.json`; `check: true` marks the 18 that are suggestions the book does not contain yet).
An entry may also carry `knAlso`: other Kannada spellings of the same term (written as two words, or with samyak instead of samyag, which the book mixes), used only to find the term in a video spoken in Kannada; what a translation writes is always the entry's `kn`. Searching does not depend on the spelling: a Kannada question finds the right cue whether the transcript says `ಸಮ್ಯಗ್ದೃಷ್ಟಿ`, `ಸಮ್ಯಗ್ ದೃಷ್ಟಿ` or `ಸಮ್ಯಕ್ ದೃಷ್ಟಿ` (tested on the real search code). An entry may carry `not`: Hindi words that begin like one of its spellings but mean something else (`धर्मेंद्र` is not `धर्म`, `आगमन` "arrival" is not `आगम`, `इंद्रिय` "sense" is not `इंद्र`), so they do not pull the entry's line into the prompt; the six in the file were found by listing the words that begin like a glossary spelling in the real transcripts. Edit it freely, then rerun with `--force` for a video to redo it. Not wired to `notes-to-blocks.js` (it could be).

**Free tier, stated plainly.** The script makes about one request every 7 s, waits `--cooldown` after a 429 and stops
after 3 in a row, saving everything done. Google no longer publishes one fixed free-tier table and the numbers differ per
project (AI Studio's rate-limit view shows yours), so *how many days the run takes is not known here*. Daily quotas reset at
midnight Pacific time. Three kinds of failure are told apart, because each needs a different reaction:
- **429** (quota): wait `--cooldown`, ask the same batch again, stop after `--max-429` in a row.
- **Timeout, network error or 5xx such as 503 "overloaded"** (Google's side, nothing to do with the answer): wait
  `--retry-wait`, ask the *same* batch again, stop after `--max-transient` in a row with "Gemini kept timing out…". These are
  never split: splitting a batch cannot fix a server that is not answering, and only burns requests. (A first version split
  them; a real dry run showed 10 requests wasted on timeouts and 503s that ended in 429s.)
- **A wrong answer** (missing cue, bad script ...): split in half as described above; eight in a row stop the run.

Errors that asking again cannot fix (bad key, retired model: HTTP 4xx other than 429) stop the run at once. The client is
made with `retries: 0`, so this script is the only retry layer and every counted request is one real call to Google; `--timeout`
defaults to 90 s (the shared client's own default is 240 s, which makes one hung request take four minutes).

**Together with the shared client (`scripts/lib/gemini.js`).** After a busy server (429, 5xx, timeout) the client marks itself
`unavailable` and then refuses every later call (that is its way of not wasting requests during an outage). So when a call
fails with `unavailable`, this script waits (`--cooldown` for a 429, `--retry-wait` otherwise), calls the client's `reset()`
(which lifts only that flag: the model that answered last, the models to skip and the token totals are kept) and asks the same
batch again; the stop rules (`--max-429`, `--max-transient`) still apply, so an outage costs at most that many real requests.
Without `reset()` the script falls back to a fresh client from a factory, and without either it stops at once. (Without all
this, the first busy moment would have ended the whole run.) The client's token totals are printed at the end of a run.
`GEMINI_MODELS` (comma-separated, in order of preference) lets the client move to the next model on a 429 or a busy server;
each model has its own free-tier quota, so a second model is a second quota for this job. The track records every model that
helped make it, for example `"model": "gemini-3.6-flash, gemini-3.8-flash"`. A busy model is not asked again for every call:
later calls start with the model that answered last, and the preferred one is tried again after a pause. The same quota is shared with the other
pipelines that use the same key, so run them at other times. When an answer is not valid JSON the client attaches the whole
answer as `error.raw` and the log line shows the text around the place where it broke.

**Thinking tokens.** Gemini 3 models think before they answer, and those tokens count against the quota and the time even
though translation needs no reasoning. Seen: `gemini-4-hydrogen` at `GEMINI_THINKING_LEVEL=low` spent about 4,200 thinking
tokens on top of 3,000 output tokens per 50-cue request and took 26 to 29 s, while `gemini-3.6-flash` with no thinking took
about 10 s. For this job set `GEMINI_THINKING_LEVEL=minimal`. Some models have no such level (`gemini-3.8-flash` answered
"Thinking level MINIMAL is not supported"); the client then uses `low` for that model, still far below the model's own
default, and only gives up the setting altogether if `low` is refused too. The usage line of every call shows the thinking
tokens, so the effect of the setting can be read from the log.

**Doing it in several sessions (the normal case on a free key).** The run is built to be repeated:
1. `node scripts/translate-transcripts.js --max-requests 60` (stops by itself when Google refuses; see above).
2. `node scripts/translate-transcripts.js --check` shows `done`/`todo` per video and how many cues are translated.
3. `npx jest test/unit/transcripts.test.js` checks that every translated cue sits on a cue of the spoken track.
4. Commit `assets/transcripts`. Partly translated videos are fine to publish: a track may have fewer cues than the main
   one (a Kannada question then finds hits only in the translated part; Hindi questions still find everything), and the
   next run asks only for the missing cues, even in a video that was stopped halfway.
Observed so far (gemini-3.6-flash): the first session translated 445 cues in 28 requests, stopped by 429s well before
`--max-requests`. A later session of 60 requests translated 463 cues of the long shloka-heavy video (7.7 cues per request) and
the next one 690 cues across eight videos (11.5 per request), against the 50 planned. About 40 % of the requests were answers
that failed the checks. In the 60-request session with the best data, 22 of them did: 11 malformed JSON (`Expected ',' or '}'`,
`Expected ':'`), 6 "not in Kannada" (3 different cues), 4 "has no en/kn" and 1 absurd length. The JSON failures also hit
small batches (one at 12 cues, broken at character 670), so length is not the whole story; the likely cause is a straight
double quote inside a translation, which is why the prompt now forbids those (**unverified**; the log line of a JSON failure
now shows the text around the place where it broke, `near: "…"`, which will show the real cause). Isolating the bad cue,
keeping it unchanged and the adaptive batch size were added after these logs, to waste fewer requests; their effect on real
requests is not measured yet. Expect roughly 150 to 300 more requests for the rest of the job.

**The file layout.** Every transcript file has one cue per line (`[seconds, "text"]`), not the whole file on a single line, so
git and the Pull Request page show exactly the cues that a session added instead of one 300 KB changed line. The files get
about 6 % bigger raw and about 1 % bigger gzipped (what GitHub Pages sends); they parse exactly as before. The scripts write
this layout themselves; `node scripts/fetch-transcripts.js --format` rewrites the files that are still on one line (once, in a
commit of its own, and again at any time: a file already in the layout is left alone).

**Automatic: `.github/workflows/transcripts.yml`.** It runs every day a little after the free Gemini quota resets, when
`assets/data.json` changes on the default branch, and by hand (Actions -> Transcripts). It continues on the branch
`bot/transcripts`, translates what is missing (`--max-requests 60`, stopping cleanly when the quota is used up), runs the data
test and the video-search tests, and puts the result in ONE rolling Pull Request that it updates on every run (CI is started by
hand, because a commit made with the built-in token starts nothing). It never merges. A video added to `data.json` is found by
the next run: if it has a transcript it is translated; if not, the run summary lists it. **Fetching** the transcript from
YouTube is off unless you tick the box (or set the variable `TRANSCRIPTS_FETCH` to `true`), because YouTube often refuses yt-dlp
from GitHub's servers; if that happens you get a warning and fetch on your own computer instead (`node scripts/fetch-transcripts.js`,
commit), and the workflow translates the rest. Not tested in real Actions yet: run it once by hand with "report only" ticked,
then once normally. Do not translate the same videos on your own computer while its Pull Request is open (both write the same
files), and note that it shares the free quota of the other Gemini pipelines (`TRANSLATE_GEMINI_MODELS` gives it its own models).
The Pull Request holds only generated files (`assets/transcripts`), never code or workflow changes, which belong in Pull Requests
of their own; the file layout above keeps its diff to the added cue lines. To keep it reviewable the workflow pauses (and says so in
the run summary) once the open Pull Request has added `TRANSCRIPTS_PR_MAX_LINES` lines (repository variable, a whole number, default 8000, about a
week of daily runs, 0 = no limit; anything else falls back to 8000 with a warning in the run). The limit is soft: it is checked when a run starts, so the
Pull Request can end up to one run's additions above it (1 to 2.5 thousand lines in practice, 6 thousand at the very most): merge it and the next run starts a new one. Runs never overlap (a concurrency group queues them),
it never runs for Pull Requests or forks (so the Gemini secret is never given to code from a fork), its permissions are only
contents, pull-requests and actions (the last one only to start CI), and the token is passed only to the two steps that use `gh`.
The cron time (09:20 UTC) is 1 h 20 min after the quota reset in winter and 2 h 20 min in summer, never before it.

**Limits and to be verified by hand.**
- **What is verified and what is not.** The script's logic is tested with a fake client (no network). On the real
  output of the first sessions (gemini-3.6-flash) we checked: that every translated cue sits on a cue of the spoken
  track (the data test), that Kannada, English and Hindi questions find the right video, that the glossary is followed,
  that garbled shloka cues come back unchanged, and a sample of Kannada and English read by the owner ("some accurate,
  some not": see above). **Not verified:** the Kannada quality beyond those samples; how the videos not yet translated
  behave (the long, shloka-heavy ones failed the checks most often); and how many requests and days the whole job
  needs on a free key.
- Transcript files grow. Measured on the first real output: about 240 bytes per translated cue (Kannada + English), so
  the full job takes the folder from 0.74 MB to roughly 1.9 MB raw (about 0.5 MB gzipped, which is what GitHub Pages sends).
  They are loaded on the first question only and are not in the offline copy. Building the search index over all 38
  transcripts took about 0.1 s in a test.
- Cue-by-cue translation leaves seams: because each cue is translated by itself, neighbouring cues sometimes repeat a trailing
  verb or begin mid-phrase (e.g. one cue ends "ಆಗುತ್ತಿತ್ತು", the next starts "ಇತ್ತು. ಹಾಗಾಗಿ…"). Harmless for search and for the
  snippet shown next to a Watch button; an expected artifact, not an error.
- On Windows, an older version of the script could end with `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING) ... win\async.c`
  after finishing (a Node/libuv problem when a process exits while fetch connections are closing). The output and the saved files
  were complete; the script now sets `process.exitCode` instead of calling `process.exit()`. It could not be reproduced
  on Linux, but it did not appear again in the later runs on Windows.
- `node scripts/fetch-transcripts.js --force` fetches the spoken track again and drops that video's translated tracks (their cues
  would no longer line up). Whisper's `--import-whisper` keeps them, which is only right if the cue starts did not change:
  rerun the translation if in doubt (stale cues are ignored, and retranslated).

`index.json` lists what exists so the page never asks for videos that have none; videos without captions go in
`unavailable.json` so they aren't retried every run. Files are compact (`[seconds, "text"]` per cue) and are loaded
the first time a question is asked, not at page load, and are **not** part of the offline copy (the player needs the
network anyway; offline, the passage's own video is still named).

**Limits, stated plainly:**
- YouTube recognises Hindi (`hi-orig`) reasonably well but, as far as seen, not Kannada: the few Kannada-spoken videos
  may be mis-labelled Hindi or have no captions. The Kannada/English tracks are machine translations of the Hindi
  captions: rough, but only there to give questions in those languages something to match (better ones come from Gemini,
  see above). YouTube sometimes refuses translated tracks (HTTP 429): the script says so, keeps what it got, and a rerun fetches only what is missing. Whisper handles Kannada reasonably but not perfectly, and no automatic system
  gets Sanskrit/Prakrit shlokas right. Spot-check timestamps by listening before trusting a transcript; for the
  shlokas that matter most, write a **mark** by hand.
- Some linked videos no longer exist (see the TODO notes in the data). They simply have no transcript; their
  passage still shows the "Video with A-x.y" row, which will then fail to play: the "Open on YouTube" link is the
  only recourse.
- The query is matched word for word. A question in English about a video spoken in Kannada matches through the
  passage's Latin tags and text, not through the transcript; Whisper can translate to English (`--task translate`)
  if a second, English transcript is wanted (not built).
- Verified: the search, the player, the script (with a stand-in for yt-dlp) and the whole path in real Chromium with
  YouTube blocked. **Not verified here:** real yt-dlp against YouTube, real captions, and the real embedded player
  playing at the right second (no network access to YouTube from where this was built).
- **Idea, not built:** a mark editor, i.e. "open the player, press a key to copy the current time" for writing marks.
  (follow-up/search tools for Cloud), embeddings only if the eval shows a gap.

## Updating the on-device model

The models Local offers, and the WebLLM version that runs them, are data in `src/ai/local-models.js` (the steps are at the top of that file). Nothing updates by itself, on purpose: a model is a 1–5 GB download, a new WebLLM can change GPU behaviour, and a different model can answer differently from the one the prompts in `rag.js` were tuned on.

**What readers see.** When a size's model id changes, a reader who already downloaded the old build (listed under `previous`) is asked before anything downloads:

- in the chat, on their next question with Local: **Update model** or **Skip this version**;
- in the model dialog (Choose model…): an "Update available" tag on that size, with **Update now** and **Skip this version**.

*Skip this version* keeps the older build running and is remembered for that model id only, on that device (`aiLocalSkip` in localStorage, not in the settings that sync). The next new model is offered again. *Update* downloads the current model, and only after it has loaded is the older build removed from the browser's cache. A failed update loses nothing. A copy saved in a download folder is never touched. A reader with nothing downloaded just gets the current model; a reader using a model server is never asked.

**What you do.**
- Swap a model: edit `local-models.js` (move the current ids to `previous`, put the new ids in, update `size` and `gpu`), run `npm run webllm:check`, and try real questions on a GPU first. List an old build under `previous` only while it still exists in the pinned WebLLM's list.
- New WebLLM versions: the weekly workflow (`.github/workflows/webllm-check.yml`, also runnable by hand) opens a Pull Request that changes only the `WEBLLM_VERSION` line when every model id still exists in the newer release (releases younger than 14 days are ignored). The description lists the newer models in that release for you to try. If an id has disappeared the run fails and says which.

Tests: `engines/model-update.test.js`, `ai-panel-update.test.js`, `ai-config-update.test.js`, `local-models.test.js`, `scripts/check-webllm.test.js`.


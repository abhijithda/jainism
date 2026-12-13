# Study companion

Turn it on in **Settings → Study questions** (under Read tracking) (also on Home). It is off by default.
Turning it on also turns on **Read tracking** and locks that switch (greyed out, in the menu and on Home) while Study is on, because the questions follow the ✓ ticks. Turning Study off unlocks it; it stays on. Tapping the locked switch does nothing except highlight a note
that says why (a locked switch is used instead of a disabled one, which would ignore the tap silently).

> Not to be confused with the **Full screen** button in the header: that one is zen mode
> (hides the header). The study companion is called *Study* everywhere to keep the two apart.

## What the reader sees

1. They mark a section as read (the ✓ at its corner).
2. A small green chip (with the school icon) appears bottom-left: "Test yourself: Deva Moodhata vs Loka Moodhata".
   It only offers. It never opens the panel by itself, so reading (and book pagination) is not
   interrupted. It disappears after 15 seconds or when dismissed. In the book view it stands just above the
   Prev / Next bar (its position is measured: the bar is pinned to the bottom in A4 / A3 and sits under the page in Dynamic). On a phone it drops from under the header instead (a white card with an **Open** button),
   so it never covers the Prev button or the tick just tapped.
3. The **Study** button (header; on a phone it is the "Study questions" row in the progress card) opens a slide-over panel with the questions, e.g.
   *"You just read about Deva Moodhata. Can you explain how it differs from Loka Moodhata?"*
4. The reader types an answer (optional), taps **Show what the FAQs say** and sees the
   FAQs' own passages, word for word, each with a chip that opens it in the FAQs. (Until then a
   line under the answer box says to compare with the FAQs to finish.)
5. **I got it** (the one green button now, once the passages are open **or** "Check my answer" has given its comment,
   which already compared the answer with them; a check that failed does not offer it) removes the question and it is not asked again. **Review later**
   keeps it in a "To review" list at the bottom of the panel, to **Practise again**. **Hide what the FAQs say**
   is a quiet link under the buttons.

Nothing is marked, scored or sent anywhere by the reader's own answer: it is for them to compare
with the passages. (With AI on, see below.)

## The book's own settings: `assets/study-config.json`

Everything the study companion knows about *this book* (as opposed to how to ask questions) is in one JSON file
next to `data.json`, so another book uses the same code with its own file:

```json
{
  "topicNames": { "Kali Devi": { "kn": "ಕಾಳಿ ದೇವಿ" } },
  "aliases":    { "Govadana Yaksha": "Gomukha Yaksha" },
  "titleWords": ["queen", "rani", "shri"]
}
```

* `topicNames`: the name of a topic (a tag, or a name the text uses) in each language, spelled as the book spells it.
* `aliases`: a second name the book uses for one topic, pointing at the main name. No chains.
* `titleWords`: words that start a person's name, so "Queen X" and "Rani X" are not offered as two things to compare.

Every part is optional: with no file (or a broken one) the study companion still works, showing topics as their tags.
A malformed entry is ignored and listed by the tests and by `npm run study:report`. The file is fetched with the
page (`loadStudyConfig`, `src/study/study-config.js`) and saved with the offline copy (`sw.js`), but a missing file
never stops the offline copy installing. What stays in code, on purpose: the wording of the questions and the
panel's labels (language-level, shared by any book), and the heuristics about the data's shape.

## Adding content: what you have to do

Almost nothing. The questions are worked out when the page loads, from `data.json` as it is: new blocks, tags and
answers produce new questions with no code change. Two things are worth a look after adding content:

1. Run **`npm run study:report`** (no AI, no network). It lists every comparison the study companion can ask, so
   a new tag that makes a strange pair is seen before readers see it, and it lists the topics that have no Kannada
   name yet, each with the book's own Kannada line to copy the spelling from.
2. Add any missing Kannada names to **`assets/study-config.json`** (one line each; the report prints a snippet to
   paste). Until you do, the question shows the English tag, which works but looks odd in a Kannada sentence.

Two ways the book can name one thing, and what to do:

* **One topic, two names** (Gomukha Yaksha / Govadana Yaksha, the first Tirthankara's yaksha): add the second name
  to `aliases` in `assets/study-config.json` (`"Govadana Yaksha": "Gomukha Yaksha"`). Questions and passages then
  treat them as one topic.
* **A topic that includes others** ("Shasanaadi Devata" = Shasana Devata and the other devatas): not an alias; tag
  those blocks "Shasana Devata". As a safety net, a name only the text uses that is a tag plus more letters in the
  first word (Shasana + aadi) is treated as that tag, so it never shows up as a second topic or a duplicate card.

A pair like "Gomukha Chakreshwari Yaksha Yakshi" (tag "Yaksha Yakshi") is handled on purpose: the pair itself is
compared with nothing, and its two members ("Gomukha Yaksha", "Chakreshwari Yakshi") are compared with each
other when a passage names them together.

If a comparison is wrong, fix it on the content side by tagging: a topic is only compared with the other topics
that share its last word ("... Naya", "... Devata"), so changing a tag changes the pairs. Heuristics already keep out
spelling variants, shortened names ("Vamsha Purana"), names that start with a title ("Queen/Rani ..."), and paired
terms ("Yaksha Yakshi", the pair named together). A new kind of false pair is a small rule in
`comparisonsFor` (`study-questions.js`).

Why not AI? The step that needs judgment (a Kannada name, a doubtful pair) happens once, when content is added, so
it can be reviewed by a person; at run time AI would cost money on every reader's device, need a connection, and
could misspell or mis-pair religious terms. The content agent (`docs/CONTENT-AGENT.md`) is deterministic with no
key by design; this report is the same kind of step, and could be added to its PR description later.

## Panel behaviour

* **Two questions at a time.** More wait behind "N more waiting \u2014 show" (up to 6 queued); answering one
  brings the next up.
* **Push or overlay (shared with the Ask AI panel).** This layout lives in `src/core/panel-layout.js` / `.css` and is the
  same for both panels: Ask AI pushes the page, starts under the header, and falls back to an overlay exactly as described
  here. Opening one panel closes the other. On a window at least 1000px wide, the open panel pushes the page left by its own width
  (`body.panel-push`, a right margin), so the ticks, share icons and video thumbnails stay in view. The header keeps
  the full window width and the panel starts under it, so Study, Settings and Full screen stay usable. In the **scroll
  view** the card at the top of the screen is kept where it was. In the **book view** the pages are re-measured for the
  room that is left (the panel sends the same `pooja:layout-changed` signal a paper-size change does, and the book
  keeps the reader on the same content): **Dynamic** shows **two pages** while at least 900px is left beside the panel
  and **one page** below that (`body.panel-single`: `pagesPerSpread()` in `book-view.js` returns 1, and the phone
  layout at the end of `book-view.css` is repeated there under `body.panel-single`; `node scripts/sync-panel-single-css.js`
  regenerates the copy and `book-view-study-css.test.js` fails if the two drift apart). **A4 / A3** keep their real-size two-page spread and simply scroll sideways in
  the room that is left; their pinned Prev / Next bar is re-centred in it. Closing the panel gives the pages back.
  It stays an **overlay** on narrower windows and phones, and when the panel is dragged so wide that less than 560px
  would be left for the page. It follows the panel's width, the window size, the view, the paper size and full screen (the header is hidden there, so the
  panel starts at the top, and the Exit full screen button moves to the left of the panel) while open.
* **Width like the Ask panel:** drag the panel's left edge (arrow keys too, double-click or Home resets) or use
  the width button (wider / narrower, hidden on phones). The width is the same saved setting as the Ask panel's.
* **Touch:** on phones and touch screens the buttons, the close button and the chip's dismiss button are at least 44px tall.
* **Esc does one thing per press**, the innermost first, so it never also leaves full screen or closes a menu. With
  focus in the panel: an open "Delete?" question is cancelled; else the answer box is left (the typed text stays and
  focus stays in the panel); else the panel closes. With focus on the page: the page's own Esc comes first (a menu
  closes, full screen is left) and the panel closes only when that press did nothing else (the next press closes it).
  The panel's Esc handler replaces itself if `initStudy` runs again, so listeners never stack.
* **Focus:** closing the panel puts focus back on the Study button (on a phone, the progress ring, where Study lives).
  Opening the Ask panel closes Study without taking focus.
* **Language:** the wording of each question follows the languages selected in Settings (`WORDING` in
  `study-questions.js`, Kannada and English). Kannada only gives a Kannada question; both give one whole sentence
  per language, in the selected order (never a Kannada quote inside an English sentence). Topic names are shown
  in Kannada from `topicNames` in `assets/study-config.json` (the book's own spelling; a test checks every word against the
  book's Kannada text). A topic with no entry there is shown as its Latin-script tag, so add new tags to that
  file to get a Kannada name. The panel's buttons stay English like the rest of the app.
* **What is kept:** the pending questions, the open panel and any typed (unfinished) answers survive a reload in
  `sessionStorage` (this tab only; AI-written questions are not kept). "I got it" / "Review later" are kept on
  this device (`localStorage`, `studyLog`; this is what sync carries). When a question is finished, the try (date,
  what was typed, and how it went) is also added to History, below.
* **History tab.** The panel has two tabs, **Questions** and **History**. History lists every question the reader
  finished, newest first, each with its status (Got it / Review), date and number of tries. Opening one shows each
  try, newest first, with the typed answer. **Try again** starts a new try and keeps the old ones (nothing has to be
  deleted to retake a question). **Delete answers** (with a confirmation) removes the typed text of one question;
  **Delete all answers** does it for every question; the tries and their status stay. A checkbox, **Keep my typed
  answers on this device** (on by default), turns saving the text off; the status is still recorded. **Show only
  \u201CReview\u201D** filters the list. Questions finished before this existed show with their status and no tries.
  Typed answers live in `localStorage` `studyAnswers` (at most 10 tries per question, 300 questions, 5000 characters per
  answer, which the answer box also stops at, and 1,000,000 characters in all: the oldest questions go first). **They are synced** with the Got it / Review
  status when the reader is signed in (the `answers` part of the Drive file, see `docs/SYNC.md`): every try from every
  device is kept (a try is told by its time), so a phone and a laptop add to one History, and **Delete answers** travels
  as a time (`cleared`) that removes older typed text on every device, but not an answer typed after it. The "Keep my
  typed answers" checkbox is the synced setting `studyKeepAnswers` (default on), so the choice follows the reader. A reset of the statuses is not offered, because
  sync cannot carry a deletion of those (the other device would send them back).
* **Which reading counts:** a question is *triggered* by ticking a block now, but it may draw on anything marked
  read on this device, from earlier sessions too (read ticks live in `localStorage`; with Google sign-in they follow the
  reader to other devices, see `docs/SYNC.md`).

## Where questions come from (no AI needed)

`src/study/study-questions.js`, using only `data.json`:

| Kind | When | Built from |
| --- | --- | --- |
| **Compare** | A block with a multi-word tag is marked read | Siblings of the tag: other tags ending in the same word (Nishchaya Naya / Vyavahara Naya), plus phrases of the same shape that the English text names without tagging them, **only if some block names them together with the topic** (the Moodhata note lists Deva, Loka and Guru together, so Loka Moodhata qualifies; a stray capitalised word does not). Spelling variants (Samyag / Samyak) are ignored. |
| **Recall** | Every readable block of an *answer* is marked read | The question the answer replies to (`references`), then the answer's own blocks |

Rules:

* A question is only offered if the book has passages for **both** sides (every word of the topic must
  appear in the passage). It never asks what the book doesn't cover.
* **Only what you have read.** Every passage a question shows (and every passage the AI sees) is a block you
  have marked as read. If the other side of a comparison is in a part you have not read yet, the question is
  held back and appears when you read that part. A topic counts for a block if it is a tag *or* the block's
  English text names it (the book mentions "Mithya Drishti" in a passage that is not tagged with it).
* Titles are not topics: "Queen Vishalakshi" and "Rani Vishalakshi" are one person, so no comparison is made
  (see `TITLE_WORDS`). Spelling variants (Samyag / Samyak) and shortened names (Harivamsha / Vamsha) are
  not offered as two things to compare either.

Adding content: nothing to do. Tag new blocks consistently (e.g. "Loka Moodhata" as a tag would make it a
tag sibling) and the questions follow. Multi-word tags that end in a shared word are what create comparisons.

## Optional AI (Settings → AI assistant: Cloud)

Only when a **hosted** engine is usable (this site's Cloud assistant or the reader's own service):

* **Another question from the AI** (sparkles icon): writes one question from the passage just read and its related
  passages. Shown only if its model answer cites a real passage.
* **Check my answer** (sparkles icon; it is AI): short feedback on the reader's answer. Shown only if it cites a real passage;
  otherwise the passages are shown instead.

Language: **Check my answer** replies in the language you answered in; a new question is in English whenever
English is among your selected languages (otherwise your first language). The book's own passages are always
shown in your selected languages.

Each **Another question from the AI** uses a different part of what you have read (the section you marked most recently
first, then the rest in book order), remembers the questions it has already asked and tells the AI not to
repeat them, and does not add a question that is the same (or nearly) as an earlier one: it tries up to
three times, then says so.

Both are **on request**, never automatic, so a busy reader cannot use up the Cloud assistant's daily budget.
The on-device (Local) models are **not** used for these: the assistant's docs record small models
reversing a passage's meaning, and a wrong "you got it right" is worse than no feedback.
What is sent: the reader's answer (for a check) and the passages. The buttons' tooltips say so.

## Files

| File | Role |
| --- | --- |
| `src/study/study-questions.js` | Pure: topic model, comparisons, question building |
| `src/study/study-answers.js` | The reader's typed answers and tries for History (localStorage `studyAnswers`; synced, with the merge of two devices' tries) |
| `src/study/study-log.js` | What the reader answered (localStorage `studyLog`: ids and "got"/"again" only, no book text) |
| `src/study/study-ai.js` | Prompts and validation for the optional AI parts |
| `src/study/study-config.js` | Reads and checks the book's settings; `loadStudyConfig()` |
| `assets/study-config.json` | The book's topic names, aliases and title words (edit this, not code) |
| `src/study/study-panel.js` / `.css` | Button, nudge, panel, push layout, setting; reuses the assistant drawer's look |
| `src/core/icons.js` | The SVG icons the panel uses (school, sparkles, check, refresh, eye, eye-off, x, arrows-diagonal) |
| `src/core/read-tick.js` | Fires `pooja:block-read` (`{blockId, read}`) on every tick click |
| `src/core/settings.js` | `studyCompanion` (boolean, default false) and `studyKeepAnswers` (boolean, default true; synced) |

Panel state (open, pending questions) survives a reload in `sessionStorage` (this tab only).
The panel is an overlay (a push in the scroll view on wide windows, see above) and is never printed.

## Tests

* Unit: `src/study/*.test.js`, `src/core/read-tick.test.js` (event)
* screenshots: `test/e2e/core/study-companion-screenshots.test.js` compares a picture of each state (nudge, panel,
  push layout, passages, History, delete, book view with two pages, one page and A4, at 1600, 1400, 1280 and 360px wide;
  named by view and width, e.g. `study-scroll-1600-2-panel-pushes-page`) with committed
  Linux baselines in `study-companion-screenshots.test.js-snapshots/`, like the book and scroll view screenshots (the
  clock is fixed so History's dates do not change them). Both Study e2e files run on their own fixtures, not the real book and not `test/data.json`: `test/study-data.json` (22 items
  copied from the real book, carrying the Deva Moodhata / Loka Moodhata comparison, without images or videos) and
  `test/study-config.json` (a static copy of the names). Editing the real `data.json` or `study-config.json` does not
  move the baselines, and the Study items are kept out of `test/data.json` because the book and scroll view screenshots
  are full-page: more items there would make each of those pictures longer. **The baselines are not generated yet:** run the Update
  Playwright Snapshots workflow (or `npm run test:update-snapshots`) once, and review the images.
* e2e: `test/e2e/core/study-companion.test.js` (both views, reload, phone width, push layout, print)

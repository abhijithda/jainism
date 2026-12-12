// study/study-panel.js — The study companion's UI: a header "Study" button, a small
// nudge after the reader marks a block as read, and a slide-over panel of questions.
//
// It reacts to the `pooja:block-read` event that the read tick (core/read-tick.js)
// fires; it never watches scrolling, so nothing appears until the reader says "I read this".
// The nudge only offers; it never opens the panel by itself, so reading is not interrupted.
// On a wide window the open panel pushes the page left instead of covering it (the header keeps the full width and the
// panel starts under it), so the ticks, share and video thumbnails stay visible. In the book view the pages are
// re-measured for the narrower room (book-view.js listens for the layout signal): A4 / A3 keep their real size and
// scroll sideways, Dynamic drops to one page when under TWO_PAGES_MIN is left. On narrow windows it overlays.
// Everything from the book or a model goes on the page as text nodes, never innerHTML.

import { loadSettings, saveSettings } from '../core/settings.js';
import { icon } from '../core/icons.js';
import { notifyLayoutChanged } from '../core/layout-signal.js';
import { getReadBlocks } from '../core/read-tracking.js';
import { createIndex } from '../ai/retrieval.js';
import { getEngine } from '../ai/engines/index.js';
import { closeDrawer as closeAiDrawer, buildResizeHandle, setPanelWidth, currentPanelWidth, WIDE_PANEL } from '../ai/ai-panel.js';
import { AI_PANEL_WIDTH_DEFAULT } from '../core/settings.js';
import { buildStudyModel, buildSuggestion, suggestionsForRead, blockText } from './study-questions.js';
import { createStudyConfig } from './study-config.js';
import { loadStudyLog, saveStudyLog, recordResult, reviewList } from './study-log.js';
import { aiAvailable, generateQuestion, checkAnswer } from './study-ai.js';
import { loadAnswers, saveAnswers, recordTry, clearText, hasText, MAX_TEXT, ANSWERS_CHANGED_EVENT } from './study-answers.js';

export const READ_EVENT = 'pooja:block-read';
const SESSION_KEY = 'studySession';
const NUDGE_MS = 15000;
const MAX_PENDING = 6;      // waiting in the queue
const VISIBLE_CARDS = 2;    // shown at once: more than that is too much to take in
const PUSH_MIN_VIEWPORT = 1000;   // narrower windows keep the overlay: pushing would leave the page too little room
const PUSH_MIN_CONTENT = 560;     // ...and so does a panel dragged so wide that less than this would be left for the page
const TWO_PAGES_MIN = 900;        // Dynamic book view: with less room than this beside the panel, show one page, not two

const $ = id => document.getElementById(id);
const isShown = id => { const c = $(id); return !!c && getComputedStyle(c).display !== 'none'; };
const state = { data: null, config: null, onCite: null, model: null, pending: [], log: {}, lastBlockId: null, nudgeTimer: null, aiBusy: false, aiQuestions: [], aiAsked: [], aiFocusUsed: new Set(), sessionReads: [], showAll: false, tab: 'questions', answers: {}, histOpen: null, histConfirm: null, reviewOnly: false };

// ── Model, log and session ───────────────────────────────────────────────
function model() {
    if (!state.model) state.model = buildStudyModel(createIndex(state.data), state.config);
    return state.model;
}
const langs = () => loadSettings().langs;
const enabled = () => loadSettings().studyCompanion;

function saveSession() {
    try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({
            open: !!$('study-drawer') && !$('study-drawer').hidden,
            pending: state.pending.filter(e => e.sug.desc).map(e => ({ desc: e.sug.desc, blockId: e.blockId, text: e.text })),   // typed answers too (this tab only)
        }));
    } catch (_) { /* the panel just won't survive a reload */ }
}
function readSession() {
    try { const v = JSON.parse(sessionStorage.getItem(SESSION_KEY)); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
}

const makeEntry = (sug, blockId) => ({ sug, blockId, text: '', revealed: false, feedback: null, busy: false });

function addPending(sugs, blockId) {
    const fresh = sugs.filter(s => !state.pending.some(e => e.sug.id === s.id));
    state.pending = [...fresh.map(s => makeEntry(s, blockId)), ...state.pending].slice(0, MAX_PENDING);
    return fresh;
}

// ── Reacting to a tick ───────────────────────────────────────────────────
export function onBlockRead({ blockId, read }) {
    if (!enabled() || !read) return;
    state.lastBlockId = blockId;
    state.sessionReads = [...state.sessionReads.filter(id => id !== blockId), blockId];   // most recent last
    const sugs = suggestionsForRead(model(), blockId, { readSet: getReadBlocks(localStorage), done: state.log, langs: langs() });
    const fresh = addPending(sugs, blockId);
    updateBadge();
    saveSession();
    if (!fresh.length) return;
    if (drawerOpen()) render(); else showNudge(fresh[0]);
}

// ── Nudge ────────────────────────────────────────────────────────────────
function hideNudge() {
    clearTimeout(state.nudgeTimer);
    const n = $('study-nudge');
    if (n) n.hidden = true;
}
function showNudge(sug) {
    const n = $('study-nudge');
    if (!n) return;
    n.querySelector('.study-nudge-open').replaceChildren(icon(document, 'school'), el('span', 'study-nudge-text', `Test yourself: ${sug.title}`));
    // In the book view the chip stands just above the Prev / Next bar, wherever it is (pinned to the bottom in A4 / A3,
    // under the page in Dynamic).
    const inBook = isShown('book-container');
    const bar = inBook ? document.querySelector('.book-nav') : null;
    const barTop = bar ? bar.getBoundingClientRect().top : 0;
    n.classList.toggle('study-nudge--above-bar', inBook);
    if (bar && barTop > 0) n.style.setProperty('--study-nudge-bottom', `${Math.round(window.innerHeight - barTop + 12)}px`);
    else n.style.removeProperty('--study-nudge-bottom');
    n.hidden = false;
    clearTimeout(state.nudgeTimer);
    state.nudgeTimer = setTimeout(hideNudge, NUDGE_MS);
}

function updateBadge() {
    const b = $('study-badge');
    if (b) b.textContent = state.pending.length ? String(state.pending.length) : '';
}

// ── Drawer ───────────────────────────────────────────────────────────────
const drawerOpen = () => !!$('study-drawer') && !$('study-drawer').hidden;

export function openStudy() {
    const d = $('study-drawer');
    if (!d) return;
    closeAiDrawer();
    hideNudge();
    d.style.setProperty('--ai-width', `${loadSettings().aiPanelWidth}px`);   // the width shared with the Ask panel
    d.hidden = false;
    syncPush();
    render();
    d.querySelector('.ai-close')?.focus();
    saveSession();
}
/** Closes the panel. Focus goes back to the Study button (or, on a phone where it lives in the progress card, the ring), unless asked not to. */
export function closeStudy({ returnFocus = true } = {}) {
    const d = $('study-drawer');
    const wasOpen = !!d && !d.hidden;
    if (d) d.hidden = true;
    syncPush();
    saveSession();
    if (wasOpen && returnFocus) {
        const target = [$('study-btn'), $('progress-btn')].find(b => b && !b.hidden && getComputedStyle(b).display !== 'none');
        target?.focus();
    }
}

// ── Push or overlay ──────────────────────────────────────────────────────
/**
 * What the open panel does to the page: `push` (the page makes room for it) and, in the Dynamic book view when the
 * room left is too small for two pages, `single` (one page; body.study-single, see book-view.js).
 */
function layoutWanted() {
    const none = { push: false, single: false };
    if (!drawerOpen()) return none;
    const scroll = isShown('scroll-container');
    const book = isShown('book-container');
    if (!scroll && !book) return none;
    const room = window.innerWidth - currentPanelWidth();
    if (window.innerWidth < PUSH_MIN_VIEWPORT || room < PUSH_MIN_CONTENT) return none;
    const paper = document.body.dataset?.paperSize;
    const realPaper = paper === 'a4' || paper === 'a3';     // a real-size preview: never one page, it scrolls sideways
    return { push: true, single: book && !realPaper && room < TWO_PAGES_MIN };
}
/** The card at the top of the screen and where it is, so the page can be put back after it reflows. */
function readingAnchor() {
    const c = $('scroll-container');
    if (!c || typeof document.elementFromPoint !== 'function') return null;
    const r = c.getBoundingClientRect();
    const header = document.querySelector('.app-header');
    const y = (header ? header.getBoundingClientRect().bottom : 0) + 6;
    const card = document.elementFromPoint(Math.round(r.left + r.width / 2), y)?.closest?.('.card');
    return card ? { card, top: card.getBoundingClientRect().top } : null;
}
function restoreAnchor(a) {
    if (!a || !a.card.isConnected) return;
    const d = a.card.getBoundingClientRect().top - a.top;
    if (d) window.scrollBy(0, d);
}
/** How tall the sticky header is right now (0 when it is hidden, e.g. in full screen): the panel starts under it. */
function headerHeight() {
    const h = document.querySelector('.app-header');
    if (!h) return 0;
    const cs = getComputedStyle(h);
    return cs.display === 'none' || cs.position !== 'sticky' ? 0 : Math.max(0, Math.round(h.getBoundingClientRect().bottom));
}
/**
 * Sets (or clears) the page's right margin to the panel width (--study-push), where the panel starts (--study-top,
 * under the header, which keeps the full window width) and, for a Dynamic book with little room, body.study-single.
 * Safe to call any time: it only acts when something changed. The book view is told to re-measure its pages.
 */
function syncPush() {
    const body = document.body;
    const { push, single } = layoutWanted();
    const px = push ? `${currentPanelWidth()}px` : '';
    const top = push ? `${headerHeight()}px` : '';
    const open = drawerOpen();
    const panelW = open ? `${currentPanelWidth()}px` : '';
    if (push === body.classList.contains('study-push') && single === body.classList.contains('study-single') && open === body.classList.contains('study-open')
        && body.style.getPropertyValue('--study-push') === px && body.style.getPropertyValue('--study-top') === top
        && body.style.getPropertyValue('--study-panel-w') === panelW) return;
    const anchor = isShown('scroll-container') ? readingAnchor() : null;
    body.classList.toggle('study-push', push);
    body.classList.toggle('study-single', single);
    body.classList.toggle('study-open', open);          // push or overlay: the Exit full screen button stands clear of the panel
    [['--study-push', px], ['--study-top', top], ['--study-panel-w', panelW]].forEach(([k, v]) => (v ? body.style.setProperty(k, v) : body.style.removeProperty(k)));
    restoreAnchor(anchor);
    if (isShown('book-container')) notifyLayoutChanged();   // the book re-measures its pages for the room it now has
}

function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** A button with an SVG icon before its text (the same icon set as the header and the Ask panel). */
function iconButton(className, iconName, text) {
    const b = el('button', className);
    b.type = 'button';
    b.append(icon(document, iconName), document.createTextNode(text));
    return b;
}

function cite(label, blockId) {
    const chip = el('button', 'ai-cite', label);
    chip.type = 'button';
    chip.title = 'Open this passage';
    chip.addEventListener('click', () => state.onCite && state.onCite(blockId));
    return chip;
}

/** Text with [label] citations turned into chips (only labels that were really cited). */
function citedText(container, text, citations) {
    const byLabel = new Map(citations.map(c => [c.label, c.blockId]));
    text.split(/(\[[A-Za-z]-\d+\.\d+\])/).forEach(part => {
        const label = part.slice(1, -1);
        if (byLabel.has(label) && /^\[.+\]$/.test(part)) container.appendChild(cite(label, byLabel.get(label)));
        else if (part) container.appendChild(document.createTextNode(part));
    });
}

function passagesNode(passages) {
    const wrap = el('div', 'ai-sources');
    let topic;
    passages.forEach(p => {
        if (p.topic && p.topic !== topic) { topic = p.topic; wrap.appendChild(el('div', 'study-topic', `What the FAQs say about ${topic}`)); }
        const card = el('div', 'ai-passage');
        card.appendChild(cite(p.label, p.id));
        Object.values(p.text).forEach(t => card.appendChild(el('div', 'ai-passage-text', t.length > 500 ? `${t.slice(0, 500).trimEnd()}\u2026` : t)));
        wrap.appendChild(card);
    });
    return wrap;
}

/** Saves the answers and tells sync (which carries them to the reader's other devices, see sync/sync-merge.js). */
function persistAnswers() {
    saveAnswers(state.answers, localStorage);
    document.dispatchEvent(new CustomEvent(ANSWERS_CHANGED_EVENT));
}

/** One more try in History: when, what was typed (if the reader keeps answers) and how it went. */
function recordAttempt(entry, status) {
    const { sug } = entry;
    const meta = sug.desc ? { kind: sug.kind, title: sug.title || sug.prompt, desc: sug.desc } : { kind: 'ai', title: sug.prompt, focus: entry.blockId };
    const text = loadSettings().studyKeepAnswers ? entry.text.trim() : '';
    state.answers = recordTry(state.answers, sug.id, meta, { at: Date.now(), text, status });
    persistAnswers();
}

function finish(entry, status) {
    recordAttempt(entry, status);
    if (entry.sug.desc) {
        state.log = recordResult(state.log, entry.sug.id, entry.sug.desc, status);
        saveStudyLog(state.log, localStorage);
        // Lets sync hear about it without this file knowing it.
        document.dispatchEvent(new CustomEvent('pooja:study-logged', { detail: { id: entry.sug.id } }));
    }
    state.pending = state.pending.filter(e => e !== entry);
    state.aiQuestions = state.aiQuestions.filter(q => q !== entry);
    updateBadge();
    saveSession();
    render();
}

function cardNode(entry) {
    const { sug } = entry;
    const card = el('div', 'study-card');
    card.appendChild(el('div', 'study-kind', sug.kind === 'compare' ? 'Compare' : sug.kind === 'recall' ? 'Recall' : `Question from the AI${sug.focusLabel ? ` \u00B7 about ${sug.focusLabel}` : ''}`));
    const prompt = el('div', 'study-prompt');
    (sug.promptLines?.length ? sug.promptLines : [{ lang: '', text: sug.prompt }]).forEach(line => {
        const row = el('div', 'study-prompt-line', line.text);
        if (line.lang) row.lang = line.lang;
        prompt.appendChild(row);
    });
    card.appendChild(prompt);

    const box = el('textarea', 'study-answer');
    box.maxLength = MAX_TEXT;                      // what is kept per answer: typing stops there rather than being cut silently later
    box.rows = 3;
    box.placeholder = 'Your answer (optional) / ನಿಮ್ಮ ಉತ್ತರ';
    box.value = entry.text;
    box.addEventListener('input', () => { entry.text = box.value; saveSession(); if (check) check.disabled = entry.busy || !box.value.trim(); });
    card.appendChild(box);

    if (!entry.revealed && !entry.feedback) card.appendChild(el('div', 'study-hint', 'Then compare with what the FAQs say to finish.'));

    // One primary button at a time. Before the passages are open it is "Show"; once they are open, or once "Check my answer" has
    // given its comment (which already compared the answer with them), it is "I got it", and the reader can finish.
    const actions = el('div', 'study-actions');
    let check = null;
    const engine = getEngine(loadSettings().aiEngine);
    if (aiAvailable(engine)) {
        check = iconButton('', 'sparkles', entry.busy ? 'Checking\u2026' : 'Check my answer');
        check.disabled = entry.busy || !entry.text.trim();
        check.title = 'Sends your answer and these passages to the AI assistant you chose in Settings';
        check.addEventListener('click', () => runCheck(entry, engine));
    }
    const canFinish = entry.revealed || (!!entry.feedback && !entry.feedback.error);
    if (canFinish) {
        const got = iconButton('study-primary', 'check', 'I got it');
        got.addEventListener('click', () => finish(entry, 'got'));
        const again = iconButton('', 'refresh', 'Review later');
        again.addEventListener('click', () => finish(entry, 'again'));
        actions.append(got, again);
    }
    if (!entry.revealed) {
        const show = iconButton(canFinish ? '' : 'study-primary', 'eye', 'Show what the FAQs say');
        show.addEventListener('click', () => { entry.revealed = true; render(); });
        actions.appendChild(show);
    }
    if (check) actions.appendChild(check);
    card.appendChild(actions);
    if (entry.revealed) {
        const hide = iconButton('study-link', 'eye-off', 'Hide what the FAQs say');
        hide.addEventListener('click', () => { entry.revealed = false; render(); });
        card.appendChild(hide);
    }

    if (entry.feedback) {
        const fb = el('div', 'study-feedback');
        if (entry.feedback.error) { fb.classList.add('ai-msg--error'); fb.textContent = entry.feedback.error; }
        else citedText(fb, entry.feedback.text, entry.feedback.citations);
        card.appendChild(fb);
    }
    if (entry.revealed) {
        if (sug.modelAnswer) {
            const a = el('div', 'study-feedback');
            citedText(a, sug.modelAnswer.text, sug.modelAnswer.citations);
            card.appendChild(a);
        }
        card.appendChild(passagesNode(sug.passages));
    }
    return card;
}

async function runCheck(entry, engine) {
    entry.busy = true;
    entry.feedback = null;
    render();
    try {
        const r = await checkAnswer({ engine, question: entry.sug.prompt, learnerAnswer: entry.text.trim(), passages: entry.sug.passages.map(p => ({ ...p, label: p.label })), langs: langs() });
        entry.feedback = r || { error: 'The AI couldn\u2019t give feedback it could back up with the passages. Compare your answer with the passages below instead.' };
        if (!r) entry.revealed = true;
    } catch (err) {
        entry.feedback = { error: err?.message || 'Something went wrong.' };
    } finally {
        entry.busy = false;
        render();
    }
}

// ── "Another question from the AI": a different part of what was read each time ──
const normalise = q => String(q).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
/** The same question again, or nearly (most of the same words). */
function seenBefore(question) {
    const a = new Set(normalise(question));
    return state.aiAsked.some(prev => {
        const b = new Set(normalise(prev));
        const common = [...a].filter(w => b.has(w)).length;
        return common / Math.max(a.size, b.size, 1) >= 0.8;
    });
}

/** Blocks the reader has read that have text to ask about: most recently marked first, then book order. */
function focusCandidates() {
    if (!state.data) return [];
    const m = model();
    const read = getReadBlocks(localStorage);
    const ok = id => { const c = m.chunkById.get(id); return read.has(id) && c && !c.textless; };
    const recent = [...state.sessionReads].reverse().filter(ok);
    const rest = m.index.chunks.map(c => c.id).filter(id => ok(id) && !recent.includes(id));
    return [...recent, ...rest];
}

/** The passages for one question: the focus block, the rest of its item that is read, and (if it has one) its comparison. All read. */
function passagesAround(focusId) {
    const m = model();
    const read = getReadBlocks(localStorage);
    const chunk = m.chunkById.get(focusId);
    const sameItem = (m.blockItem.get(focusId)?.blocks || []).map(b => m.chunkById.get(b.id)).filter(c => c && !c.textless && read.has(c.id));
    const sug = suggestionsForRead(m, focusId, { readSet: read, langs: langs(), max: 1 });
    const passages = [];
    [chunk, ...sug.flatMap(x => x.passages), ...sameItem].forEach(p => {
        if (!p || !p.text || passages.some(q => q.id === p.id) || passages.length >= 5) return;
        passages.push({ id: p.id, label: p.label, text: p.text });
    });
    return passages;
}

const MAX_AI_TRIES = 3;

async function askAiForQuestion() {
    const engine = getEngine(loadSettings().aiEngine);
    if (!aiAvailable(engine) || state.aiBusy) return;
    const candidates = focusCandidates();
    if (!candidates.length) return;
    state.aiBusy = true;
    state.aiNote = '';
    render();
    try {
        for (let tries = 0; tries < MAX_AI_TRIES; tries++) {
            // Next part not used yet; when all have been used, start over.
            let focus = candidates.find(id => !state.aiFocusUsed.has(id));
            if (!focus) { state.aiFocusUsed = new Set(); focus = candidates[0]; }
            state.aiFocusUsed.add(focus);
            const passages = passagesAround(focus);
            if (!passages.length) continue;
            const q = await generateQuestion({ engine, passages, langs: langs(), avoid: state.aiAsked.slice(-10) });
            if (!q) { state.aiNote = 'The AI didn\u2019t produce a question it could back up with the passages. Try again.'; continue; }
            if (seenBefore(q.question)) { state.aiNote = 'The AI gave a question you have already had. Try again, or mark more sections as read.'; continue; }
            state.aiAsked.push(q.question);
            const label = model().chunkById.get(focus)?.label;
            const entry = makeEntry({ id: `ai:${Date.now()}`, kind: 'ai', prompt: q.question, passages, focusLabel: label, modelAnswer: { text: q.answer, citations: q.citations } }, focus);
            state.aiQuestions.push(entry);
            state.pending = [entry, ...state.pending].slice(0, MAX_PENDING);
            state.aiNote = '';
            break;
        }
    } catch (err) {
        state.aiNote = err?.message || 'Something went wrong.';
    } finally {
        state.aiBusy = false;
        updateBadge();
        render();
    }
}

// ── History: every question finished, with the reader's own answers ──────
const fmtDate = at => (at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'earlier');

/** Finished questions, newest first: those with saved tries, plus older ones that only have a status in the study log. */
function historyRows() {
    const rows = Object.entries(state.answers).map(([id, a]) => ({ id, title: a.title, tries: a.tries, status: a.tries.at(-1)?.status, at: a.tries.at(-1)?.at || 0 }));
    Object.entries(state.log).forEach(([id, v]) => {
        if (state.answers[id]) return;
        const sug = buildSuggestion(model(), v.desc, { langs: langs() });
        if (sug) rows.push({ id, title: sug.title || sug.prompt, tries: [], status: v.status, at: 0 });
    });
    return rows.sort((a, b) => b.at - a.at);
}

/** Starts another try of a finished question (the old tries stay in History). */
function retry(row) {
    const a = state.answers[row.id];
    let sug = null;
    if (a?.kind === 'ai') {
        const passages = passagesAround(a.focus);
        if (passages.length) sug = { id: row.id, kind: 'ai', prompt: a.title, passages, focusLabel: model().chunkById.get(a.focus)?.label, modelAnswer: null };
    } else {
        const desc = a?.desc || state.log[row.id]?.desc;
        sug = desc ? buildSuggestion(model(), desc, { langs: langs() }) : null;
    }
    if (!sug) return;
    if (!state.pending.some(e => e.sug.id === sug.id)) state.pending = [makeEntry(sug, a?.focus ?? null), ...state.pending].slice(0, MAX_PENDING);
    state.tab = 'questions';
    updateBadge();
    saveSession();
    render();
}

function chip(status) {
    return el('span', `study-chip study-chip--${status === 'got' ? 'got' : 'again'}`, status === 'got' ? 'Got it' : 'Review');
}

function confirmRow(message, onYes) {
    const box = el('div', 'study-confirm');
    box.appendChild(el('div', '', message));
    const actions = el('div', 'study-actions');
    const yes = el('button', 'study-danger', 'Delete');
    yes.type = 'button';
    yes.addEventListener('click', () => { state.histConfirm = null; onYes(); render(); });
    const no = el('button', '', 'Cancel');
    no.type = 'button';
    no.addEventListener('click', () => { state.histConfirm = null; render(); });
    actions.append(yes, no);
    box.appendChild(actions);
    return box;
}

function renderHistory(body, rows) {
    const top = el('div', 'study-hist-top');
    const keepLabel = el('label', 'study-check');
    const keep = el('input');
    keep.type = 'checkbox';
    keep.checked = loadSettings().studyKeepAnswers;
    keep.addEventListener('change', () => saveSettings({ studyKeepAnswers: keep.checked }));   // a synced setting: it follows the reader
    keepLabel.append(keep, document.createTextNode('Keep my typed answers on this device'));
    const onlyLabel = el('label', 'study-check');
    const only = el('input');
    only.type = 'checkbox';
    only.checked = state.reviewOnly;
    only.addEventListener('change', () => { state.reviewOnly = only.checked; render(); });
    onlyLabel.append(only, document.createTextNode('Show only \u201CReview\u201D'));
    top.append(keepLabel, onlyLabel);
    if (Object.values(state.answers).some(hasText)) {
        const all = iconButton('study-danger', 'trash', 'Delete all answers');
        all.addEventListener('click', () => { state.histConfirm = 'all'; render(); });
        top.appendChild(all);
    }
    body.appendChild(top);
    if (state.histConfirm === 'all') {
        body.appendChild(confirmRow('Delete every typed answer? Your tries stay in History with their date and Got it / Review status.', () => {
            const now = Date.now();
            Object.keys(state.answers).forEach(id => { state.answers = clearText(state.answers, id, now); });
            persistAnswers();
        }));
    }

    const shown = rows.filter(r => !state.reviewOnly || r.status === 'again');
    if (!shown.length) body.appendChild(el('p', 'study-empty', rows.length ? 'Nothing marked \u201CReview\u201D.' : 'Questions you finish are listed here with your answers.'));
    shown.forEach(r => {
        const open = state.histOpen === r.id;
        const card = el('div', 'study-card study-hrow');
        const head = el('button', 'study-hrow-head');
        head.type = 'button';
        head.setAttribute('aria-expanded', String(open));
        head.appendChild(el('span', 'study-hrow-title', r.title));
        const meta = el('span', 'study-hrow-meta');
        meta.append(chip(r.status), el('span', '', `${fmtDate(r.at)}${r.tries.length ? ` \u00B7 ${r.tries.length} ${r.tries.length === 1 ? 'try' : 'tries'}` : ''}`));
        head.appendChild(meta);
        head.addEventListener('click', () => { state.histOpen = open ? null : r.id; state.histConfirm = null; render(); });
        card.appendChild(head);
        if (open) {
            if (!r.tries.length) card.appendChild(el('div', 'study-muted', 'Finished before answers were kept.'));
            [...r.tries].reverse().forEach(t => {
                const row = el('div', 'study-try');
                const when = el('div', 'study-try-when');
                when.append(el('span', '', fmtDate(t.at)), chip(t.status));
                row.appendChild(when);
                row.appendChild(el('div', t.text ? 'study-try-text' : 'study-muted', t.text || 'No answer typed.'));
                card.appendChild(row);
            });
            const actions = el('div', 'study-actions');
            const again = iconButton('study-primary', 'refresh', 'Try again');
            again.addEventListener('click', () => retry(r));
            actions.appendChild(again);
            if (hasText(state.answers[r.id])) {
                const del = iconButton('study-danger', 'trash', 'Delete answers');
                del.addEventListener('click', () => { state.histConfirm = r.id; render(); });
                actions.appendChild(del);
            }
            card.appendChild(actions);
            if (state.histConfirm === r.id) {
                card.appendChild(confirmRow('Delete your typed answers for this question? The tries and their Got it / Review status stay.', () => {
                    state.answers = clearText(state.answers, r.id);
                    persistAnswers();
                }));
            }
        }
        body.appendChild(card);
    });
}

function renderTabs(rowCount) {
    const bar = $('study-tabs');
    if (!bar) return;
    const labels = { questions: state.pending.length ? `Questions (${state.pending.length})` : 'Questions', history: rowCount ? `History (${rowCount})` : 'History' };
    bar.querySelectorAll('[role="tab"]').forEach(b => {
        const on = b.dataset.tab === state.tab;
        b.textContent = labels[b.dataset.tab];
        b.setAttribute('aria-selected', String(on));
        b.classList.toggle('on', on);
    });
}

function render() {
    const body = $('study-body');
    if (!body) return;
    const rows = historyRows();
    renderTabs(rows.length);
    body.replaceChildren();
    if (state.tab === 'history') { renderHistory(body, rows); return; }
    if (!state.pending.length) {
        body.appendChild(el('p', 'study-empty', 'Mark a section as read (the \u2713 at its corner) and questions about it will appear here. They come from the FAQs themselves, so they work without any AI.'));
    }
    const shown = state.showAll ? state.pending : state.pending.slice(0, VISIBLE_CARDS);
    shown.forEach(e => body.appendChild(cardNode(e)));
    if (state.pending.length > VISIBLE_CARDS) {
        const n = state.pending.length - VISIBLE_CARDS;
        const toggle = el('button', 'study-more', state.showAll ? 'Show fewer' : `${n} more waiting \u2014 show`);
        toggle.type = 'button';
        toggle.addEventListener('click', () => { state.showAll = !state.showAll; render(); });
        body.appendChild(toggle);
    }

    const engine = getEngine(loadSettings().aiEngine);
    if (aiAvailable(engine) && focusCandidates().length) {
        const more = iconButton('study-more', 'sparkles', state.aiBusy ? 'Writing a question\u2026' : 'Another question from the AI');
        more.disabled = state.aiBusy;
        more.title = 'Sends a passage you have marked as read (a different one each time), and related read passages, to the AI assistant you chose in Settings';
        more.addEventListener('click', askAiForQuestion);
        body.appendChild(more);
        if (state.aiNote) body.appendChild(el('div', 'study-empty', state.aiNote));
    }

    const review = reviewList(state.log).map(r => ({ r, sug: buildSuggestion(model(), r.desc, { langs: langs() }) }))
        .filter(x => x.sug && !state.pending.some(e => e.sug.id === x.sug.id));
    if (review.length) {
        body.appendChild(el('div', 'study-section', `To review (${review.length})`));
        review.forEach(({ sug }) => {
            const row = el('div', 'study-card');
            row.appendChild(el('div', 'study-prompt', sug.title));
            const b = el('button', '', 'Practise again');
            b.type = 'button';
            b.addEventListener('click', () => { state.pending = [makeEntry(sug, null), ...state.pending].slice(0, MAX_PENDING); updateBadge(); saveSession(); render(); });
            const actions = el('div', 'study-actions');
            actions.appendChild(b);
            row.appendChild(actions);
            body.appendChild(row);
        });
    }
}

// ── Building the page furniture and the setting ───────────────────────────
function buildDrawer() {
    if ($('study-drawer')) return;
    const drawer = el('aside', 'ai-drawer study-drawer');
    drawer.id = 'study-drawer';
    drawer.hidden = true;
    drawer.setAttribute('aria-label', 'Study questions');
    const head = el('div', 'ai-head');
    const close = el('button', 'ai-close');
    close.type = 'button';
    close.appendChild(icon(document, 'x'));
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeStudy);
    // Same width controls as the Ask panel (and the same saved width): drag the left edge, or the width button.
    const expand = el('button', 'ai-expand');
    expand.type = 'button';
    expand.appendChild(icon(document, 'arrows-diagonal'));   // the same icon as the Ask panel's width button
    expand.title = 'Wider / narrower';
    expand.setAttribute('aria-label', 'Make the panel wider or narrower');
    expand.addEventListener('click', () => setPanelWidth(currentPanelWidth() < 700 ? WIDE_PANEL : AI_PANEL_WIDTH_DEFAULT));
    const title = el('strong');
    const cap = el('span', 'ic');
    cap.appendChild(icon(document, 'school'));
    title.append(cap, 'Study companion');
    head.append(title, expand, close);
    const tabs = el('div', 'study-tabs');
    tabs.id = 'study-tabs';
    tabs.setAttribute('role', 'tablist');
    [['questions', 'Questions'], ['history', 'History']].forEach(([key, label]) => {
        const t = el('button', 'study-tab', label);
        t.type = 'button';
        t.setAttribute('role', 'tab');
        t.dataset.tab = key;
        t.addEventListener('click', () => { state.tab = key; state.histConfirm = null; render(); });
        tabs.appendChild(t);
    });
    const body = el('div', 'study-body');
    body.id = 'study-body';
    body.setAttribute('aria-live', 'polite');
    const note = el('div', 'ai-disclaimer', 'Questions come from the FAQs themselves. Check your answers against the passages, shlokas and videos.');
    drawer.append(buildResizeHandle('study-resize', 'Resize the study panel (drag, or use the arrow keys)'), head, tabs, body, note);
    document.body.appendChild(drawer);
    drawer.style.setProperty('--ai-width', `${loadSettings().aiPanelWidth}px`);

    // The page follows the panel: its width (dragged or buttoned), the window's size, and which view is showing.
    window.addEventListener('resize', syncPush);
    if (typeof MutationObserver !== 'undefined') {
        const watcher = new MutationObserver(syncPush);
        watcher.observe(drawer, { attributes: true, attributeFilter: ['style'] });
        ['scroll-container', 'book-container'].forEach(id => { const c = $(id); if (c) watcher.observe(c, { attributes: true, attributeFilter: ['style'] }); });
        // A4 / A3 <-> Dynamic, and full screen (zen-mode hides the header, so the panel starts at the top). syncPush only
        // acts when something changed, so its own class changes on the body do not loop.
        watcher.observe(document.body, { attributes: true, attributeFilter: ['data-paper-size', 'class'] });
    }

    const nudge = el('div', 'study-nudge');
    nudge.id = 'study-nudge';
    nudge.hidden = true;
    nudge.setAttribute('role', 'status');
    const open = el('button', 'study-nudge-open');
    open.type = 'button';
    open.addEventListener('click', () => { state.tab = 'questions'; openStudy(); });   // the nudge is about a question
    const dismiss = el('button', 'study-nudge-dismiss');
    dismiss.type = 'button';
    dismiss.appendChild(icon(document, 'x'));
    dismiss.setAttribute('aria-label', 'Dismiss');
    dismiss.addEventListener('click', hideNudge);
    nudge.append(open, dismiss);
    document.body.appendChild(nudge);
}

const RT_SWITCHES = ['toggle-read-tracking', 'home-toggle-read-tracking'];
const LOCK_NOTES = ['rt-lock-note', 'home-rt-lock-note'];
const LOCK_TEXT = 'Read tracking stays on while the study companion is on. Switch Study off to change it.';

/** A refused click on the locked Read tracking switch: highlight the note that explains why. */
function flashLockNote() {
    LOCK_NOTES.forEach(id => {
        const n = $(id);
        if (!n || n.hidden) return;
        n.classList.add('rt-lock-flash');
        n.textContent = '';
        n.textContent = LOCK_TEXT;          // re-announced by the status region
        setTimeout(() => n.classList.remove('rt-lock-flash'), 1400);
    });
}

/**
 * Shows or hides the Study button and syncs both switches (header and Home) to the saved setting.
 * Study needs the ✓ ticks, so while it is on, Read tracking is switched on and locked (both places).
 * That also repairs a saved "Study on, Read tracking off" (e.g. from an older version, or another tab).
 */
export function applyStudySetting() {
    const on = enabled();
    ['toggle-study', 'home-toggle-study'].forEach(id => { const c = $(id); if (c) c.checked = on; });
    const btn = $('study-btn');
    if (btn) btn.hidden = !on;
    if (on) {
        const rt = $('toggle-read-tracking');
        if (rt && !rt.checked) { rt.checked = true; rt.dispatchEvent(new Event('change', { bubbles: true })); }   // the header saves it and shows the ticks
        else if (!rt && !loadSettings().readTracking) saveSettings({ readTracking: true });
    }
    RT_SWITCHES.forEach(id => {
        const c = $(id);
        if (!c) return;
        if (on) c.checked = true;
        // Not `disabled`: a disabled switch ignores clicks silently. A locked one refuses them and says why.
        c.dataset.locked = on ? '1' : '';
        c.setAttribute('aria-disabled', String(on));
        c.title = on ? LOCK_TEXT : '';
    });
    LOCK_NOTES.forEach(id => { const n = $(id); if (n) { n.textContent = LOCK_TEXT; n.hidden = !on; } });
    if (!on) { closeStudy({ returnFocus: false }); hideNudge(); }
}

/** Reloads the saved log and the typed answers after sync stored another device's (so the next answer does not overwrite them). */
export function refreshStudyLog() {
    state.log = loadStudyLog(localStorage);
    state.answers = loadAnswers(localStorage);
    updateBadge();
    if (drawerOpen()) render();
}

/**
 * @param {{data: Array, onCite: (blockId: string) => void, config?: Object}} args  config: from loadStudyConfig()
 */
/** A document keydown listener that replaces its earlier version if initStudy runs again (hot reload, tests) instead of stacking. */
function listenOnce(key, handler, capture = false) {
    const store = (document.__studyKeydown ||= {});
    if (store[key]) document.removeEventListener('keydown', store[key].handler, store[key].capture);
    store[key] = { handler, capture };
    document.addEventListener('keydown', handler, capture);
}

export function initStudy({ data, onCite, config }) {
    state.data = data;
    state.config = config || createStudyConfig({});   // the book's names, aliases and title words (study-config.json)
    state.onCite = onCite;
    buildDrawer();
    state.log = loadStudyLog(localStorage);
    state.answers = loadAnswers(localStorage);

    document.addEventListener(READ_EVENT, e => onBlockRead(e.detail || {}));
    document.addEventListener('click', e => {
        const t = e.target;
        if (t?.dataset?.locked === '1' && RT_SWITCHES.includes(t.id)) { e.preventDefault(); flashLockNote(); }
    }, true);
    $('study-btn')?.addEventListener('click', () => (drawerOpen() ? closeStudy() : openStudy()));
    $('ai-btn')?.addEventListener('click', () => closeStudy({ returnFocus: false }));
    // Esc does ONE thing per press, the innermost first, so it never also leaves full screen or closes a menu:
    //   with focus in the panel:  a "Delete?" question is cancelled, else the answer box is left (the typed text stays),
    //                             else the panel closes;
    //   with focus elsewhere:     the page's own Esc comes first (a menu closes, full screen is left); the panel closes
    //                             only when nothing else was closed by that press.
    let escWasInFullScreen = false;
    // A dialog on top (the video, the share sheet) takes its own Esc, whatever has focus behind it.
    const dialogOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])');
    listenOnce('esc-in-panel', e => {
        if (e.key !== 'Escape') return;
        escWasInFullScreen = document.body.classList.contains('zen-mode');
        const drawer = $('study-drawer');
        if (e.defaultPrevented || dialogOpen() || !drawerOpen() || !drawer.contains(document.activeElement)) return;
        e.preventDefault();
        e.stopPropagation();
        if (state.histConfirm) { state.histConfirm = null; render(); return; }
        const a = document.activeElement;
        if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) { drawer.querySelector('.ai-close')?.focus(); return; }
        closeStudy();
    }, true);
    listenOnce('esc-on-page', e => {
        if (e.key !== 'Escape' || e.defaultPrevented || dialogOpen() || !drawerOpen() || escWasInFullScreen) return;
        const menus = [$('settings-menu')?.style.display === 'block', $('progress-pop') && !$('progress-pop').hidden, $('book-zoom-menu') && !$('book-zoom-menu').hidden];
        if (menus.some(Boolean)) return;                    // that press closes the menu; the next one closes the panel
        closeStudy({ returnFocus: false });
    });

    $('toggle-study')?.addEventListener('change', e => {
        saveSettings({ studyCompanion: e.target.checked });
        applyStudySetting();   // also switches Read tracking on and locks it (questions follow the ticks)
    });
    applyStudySetting();

    const saved = readSession();
    if (saved && enabled()) {
        saved.pending?.forEach?.(p => {
            const s = p?.desc && buildSuggestion(model(), p.desc, { langs: langs(), blockId: p.blockId, readSet: getReadBlocks(localStorage) });
            if (!s) return;
            const [added] = addPending([s], p.blockId);
            const entry = added && state.pending.find(e => e.sug.id === s.id);
            if (entry && typeof p.text === 'string') entry.text = p.text;
        });
        updateBadge();
        if (saved.open) openStudy();
    }
}

// CommonJS shim for Jest
if (typeof module !== 'undefined' && module.exports) {
    Object.assign(module.exports, { READ_EVENT, onBlockRead, openStudy, closeStudy, applyStudySetting, initStudy });
}

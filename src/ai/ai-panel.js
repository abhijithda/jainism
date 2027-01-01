// ai/ai-panel.js — The assistant: the Settings engine picker, the header
// "Ask" button, and a slide-over drawer (an overlay, not a side column, so it
// can never change the width the book view paginates against).
//
// Everything the model returns is put on the page with textContent / DOM
// nodes — never innerHTML — so model output can't inject markup.

import { loadSettings, saveSettings, AI_PANEL_WIDTH_MIN, AI_PANEL_WIDTH_MAX, AI_PANEL_WIDTH_DEFAULT } from '../core/settings.js';
import { createIndex } from './retrieval.js';
import { answerQuestion } from './rag.js';
import { getEngine } from './engines/index.js';
import { LOCAL_TIERS } from './config.js';
import { LOCAL_GPU_FAILED } from './engines/local.js';
import { loadModelsFromFolder, downloadModelToFolder, folderSource, loadRecordLookup, NoSavedCopyError } from './engines/model-files.js';
import { recallFolder, rememberFolder, folderAccess } from './engines/model-folder-memory.js';
import { tierUpdateStatus, buildToUse, skipVersion, clearSkip, removeSuperseded } from './engines/model-update.js';
import { destinationHost, isLocalBaseUrl, normalizeBaseUrl } from './engines/custom.js';
import { openAiConfig } from './ai-config.js';
import { loadTranscripts, createVideoIndex, findMoments } from './video-nav.js';
import { formatTime } from '../core/video-time.js';
import { icon } from '../core/icons.js';
import { registerEscLayer, ESC_RANK } from '../core/esc-layers.js';
import { watchPanel, syncPanelLayout } from '../core/panel-layout.js';
import { byId } from '../core/dom.js';
import { readJson, writeJson, localStore, sessionStore } from '../core/storage.js';

// Short on purpose: it sits under the picker in the Settings menu.
function privacyNote(choice, settings) {
    if (choice === 'cloud') {
        if (settings.aiCloudSource === 'own') {
            const host = destinationHost(settings.aiCustom) || 'the service you chose';
            // A server on this computer needs no key, and nothing leaves the machine.
            if (isLocalBaseUrl(settings.aiCustom.baseUrl)) return `Sends your question and the passages found for it to ${host}, a server on this computer.`;
            return `Sends your question and the passages found for it to ${host}, using your own key.`;
        }
        return 'Sends your question and the passages found for it to this site\u2019s cloud assistant. Nothing to set up.';
    }
    if (choice === 'local') {
        if (settings.aiLocalSource === 'server') {
            let host = 'a server on this computer';
            try { host = new URL(normalizeBaseUrl(settings.aiLocalServer.baseUrl)).host; } catch (_) { /* the engine's own message says what's wrong */ }
            // Worded carefully: the page only talks to this computer, but a server could itself forward to an online model.
            return `Sends your question and the passages found for it only to the model server at ${host}, on this computer. Nothing is downloaded.`;
        }
        const t = LOCAL_TIERS[settings.aiLocalModel] || LOCAL_TIERS.small;
        return `Runs on this device. The first use downloads a model (${t.size}).`;
    }
    return '';
}

const state = { data: null, getIndex: null, vindex: null, onCite: null, onWatch: null, history: [], log: [], abort: null, busy: false };

// ── Surviving a reload ───────────────────────────────────────────────────
// Browsers discard idle background tabs to save memory and reload them when the reader comes back; a reload
// starts the page afresh, so the panel (and the conversation) used to vanish. The panel's open/closed state
// and what was said are kept in sessionStorage: it survives a reload or a discarded tab, belongs to this tab
// only, and is gone when the tab is closed (so questions are not kept on the device after that).
const SESSION_KEY = 'aiPanelSession';
const SESSION_MAX_ENTRIES = 24;
const SESSION_MAX_HISTORY = 12;

function readSession() {
    const v = readJson(SESSION_KEY, null, sessionStore());
    return v && typeof v === 'object' && Array.isArray(v.log) ? v : null;
}

function saveSession() {
    writeJson(SESSION_KEY, {   // storage full or blocked: the panel just won't survive a reload
        open: !!byId('ai-drawer') && !byId('ai-drawer').hidden,
        log: state.log.slice(-SESSION_MAX_ENTRIES),
        history: state.history.slice(-SESSION_MAX_HISTORY),
    }, sessionStore());
}

function logEntry(entry) { state.log.push(entry); saveSession(); }

// Passages are shown cut to PASSAGE_PREVIEW_CHARS, so that is all that needs keeping (plus one character,
// so a cut passage still gets its ellipsis when drawn again).
function trimPassages(list) {
    return (list || []).map(p => ({
        id: p.id, label: p.label,
        text: Object.fromEntries(Object.entries(p.text || {}).map(([k, v]) => [k, String(v).slice(0, PASSAGE_PREVIEW_CHARS + 1)])),
    }));
}

/** Splits an answer into text and [label] citations and appends them as nodes. */
export function renderAnswer(container, text, citations, onCite) {
    container.replaceChildren();
    const byLabel = new Map(citations.map(c => [c.label, c.blockId]));
    text.split(/(\[[A-Za-z]-\d+\.\d+\])/).forEach(part => {
        const label = part.slice(1, -1);
        if (/^\[[A-Za-z]-\d+\.\d+\]$/.test(part) && byLabel.has(label)) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'ai-cite';
            chip.textContent = label;
            chip.title = 'Go to this passage';
            chip.addEventListener('click', () => onCite && onCite(byLabel.get(label)));
            container.appendChild(chip);
        } else if (part) {
            container.appendChild(document.createTextNode(part));
        }
    });
}

const PASSAGE_PREVIEW_CHARS = 500;

/**
 * The book's own words, word for word, under an answer: one card per passage,
 * with a chip that opens it in the book. Text goes in as plain text.
 * @param {HTMLElement} container
 * @param {Object[]} passages  [{id, label, text: {lang: string}}]
 * @param {(blockId: string) => void} onCite
 * @param {{title: string, open: boolean}} opts
 */
export function renderPassages(container, passages, onCite, { title, open, more = [] }) {
    if (!passages.length) return;
    const details = document.createElement('details');
    details.className = 'ai-sources';
    details.open = open;
    const summary = document.createElement('summary');
    summary.textContent = title;
    details.appendChild(summary);

    const addCard = (p) => {
        const card = document.createElement('div');
        card.className = 'ai-passage';
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'ai-cite';
        chip.textContent = p.label;
        chip.title = 'Open this passage';
        chip.addEventListener('click', () => onCite && onCite(p.id));
        card.appendChild(chip);
        Object.values(p.text).forEach(text => {
            const line = document.createElement('div');
            line.className = 'ai-passage-text';
            line.textContent = text.length > PASSAGE_PREVIEW_CHARS ? text.slice(0, PASSAGE_PREVIEW_CHARS).trimEnd() + '\u2026' : text;
            card.appendChild(line);
        });
        return card;
    };
    passages.forEach(p => details.appendChild(addCard(p)));

    // Further matches, on request: a one-word question like "abhisheka" has far
    // more matching passages than fit in a few cards.
    if (more.length) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ai-more';
        btn.textContent = `Show ${more.length} more matching passage${more.length === 1 ? '' : 's'}`;
        btn.addEventListener('click', () => {
            more.forEach(p => details.insertBefore(addCard(p), btn));
            btn.remove();
        });
        details.appendChild(btn);
    }
    container.appendChild(details);
}

// ── Watch: the moment in a linked video ──────────────────────────────────
// Videos the book links as evidence. The index (transcripts + the author's marks + the video's own passage)
// is built the first time a question is asked and kept for the tab. Seconds come only from the author's marks
// or the transcript, never from a model (see video-nav.js), and the matching words are shown under the button.
const SOURCE_NOTES = {
    captions: 'From YouTube\u2019s captions, which can be wrong. Check by listening.',
    whisper: 'From speech-to-text, which can be wrong. Check by listening.',
    translated: 'Machine-translated from YouTube\u2019s captions, so it can be rough or wrong. Check by listening.',
    // Translated tracks made with Gemini (scripts/translate-transcripts.js) say so: the words above are Gemini\u2019s, and
    // they come from a transcript that can itself be wrong.
    'translated:gemini': 'Machine-translated by Gemini from this video\u2019s transcript, so it can be rough or wrong. Check by listening.',
};

const noteFor = m => SOURCE_NOTES[m.via ? `${m.source}:${m.via}` : m.source] || SOURCE_NOTES[m.source];

function trimMoments(list) {
    return (list || []).map(m => ({
        videoId: m.videoId, start: m.start, kind: m.kind, snippet: m.snippet || '', source: m.source || '', via: m.via || '',
        label: m.label || '', blockId: m.blockId || '',
    }));
}

async function momentsFor(question, result) {
    // Only next to an answer from the book: a video is never offered for a question the book doesn't cover.
    if (!result?.passages?.length) return [];
    try {
        if (!state.vindex) {
            state.vindex = loadTranscripts().then(transcripts => createVideoIndex({ data: state.data, transcripts }));
        }
        const vindex = await state.vindex;
        return trimMoments(findMoments(vindex, question, { passages: result.shown || [] }));
    } catch (_) {
        state.vindex = null;   // try again next time; the answer itself is never held back by this
        return [];
    }
}

/**
 * "Watch" buttons under an answer: one row per video, each opening the player at the moment.
 * Everything is put in as text; nothing is parsed as markup.
 * @param {HTMLElement} container
 * @param {{videoId: string, start: number, kind: string, snippet?: string, source?: string, via?: string, label?: string}[]} moments
 * @param {(m: {videoId: string, start: number, label: string}) => void} onWatch
 */
export function renderMoments(container, moments, onWatch) {
    if (!moments?.length) return;
    const box = document.createElement('div');
    box.className = 'ai-videos';
    const title = document.createElement('div');
    title.className = 'ai-videos-title';
    title.textContent = moments.length === 1 ? 'Watch' : 'Watch (' + moments.length + ')';
    box.appendChild(title);

    moments.forEach(m => {
        const row = document.createElement('div');
        row.className = 'ai-moment';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ai-watch';
        btn.textContent = m.start > 0 ? '\u25B6 ' + formatTime(m.start) : '\u25B6 Watch';
        btn.title = 'Play this video here';
        btn.addEventListener('click', () => onWatch && onWatch({ videoId: m.videoId, start: m.start, label: m.label }));
        row.appendChild(btn);

        const what = document.createElement('span');
        what.className = 'ai-moment-label';
        what.textContent = m.kind === 'owner' ? 'Video with ' + m.label : 'In the video with ' + m.label;
        row.appendChild(what);

        if (m.snippet) {
            const snip = document.createElement('div');
            snip.className = 'ai-moment-snippet';
            snip.textContent = '\u201C' + m.snippet + '\u201D';
            row.appendChild(snip);
        }
        const note = noteFor(m);
        if (m.kind === 'transcript' && note) {
            const n = document.createElement('div');
            n.className = 'ai-moment-note';
            n.textContent = note;
            row.appendChild(n);
        }
        box.appendChild(row);
    });
    container.appendChild(box);
}

/** Scrolls the conversation so the top of `el` (an answer) is in view, not its end: a long answer with its passages open is read from the start. */
function showStartOf(el) {
    const list = byId('ai-messages');
    if (!list || !el) return;
    const delta = el.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop += delta - 8;     // a little air above; the browser stops at the end when the answer is short
}

function addMessage(role, text = '') {
    const list = byId('ai-messages');
    byId('ai-empty')?.remove();
    const el = document.createElement('div');
    el.className = `ai-msg ai-msg--${role}`;
    el.textContent = text;
    list.appendChild(el);
    list.scrollTop = list.scrollHeight;
    return el;
}

function setStatus(text) {
    const el = byId('ai-status');
    if (el) el.textContent = text || '';
}

function currentEngine() {
    return getEngine(loadSettings().aiEngine);
}

/** Show/hide the Ask button and update the Settings note for the chosen engine. */
export function applyAiSetting() {
    const settings = loadSettings();
    const choice = settings.aiEngine;
    const engine = getEngine(choice);
    // The picker exists twice (header Settings menu and the Home page's mirror);
    // both always show the same value and the same one-line note.
    const selects = [byId('ai-engine-select'), byId('home-ai-engine-select')];
    const tag = byId('ai-engine-tag');
    if (tag) tag.textContent = choice === 'cloud' ? 'Online' : choice === 'local' ? 'On this device' : '';
    const notes = [byId('ai-engine-note'), byId('home-ai-engine-note')];
    selects.forEach(sel => { if (sel) sel.value = choice; });

    let reason = '';
    if (engine) {
        const a = engine.available();
        if (!a.ok) reason = a.reason;
    }
    notes.forEach(note => { if (note) note.textContent = reason || privacyNote(choice, settings); });
    // Both hosted and on-device engines have something to set: Cloud (whose service, and the key if it is your own),
    // Local (model size). Only "off" has nothing.
    const showConfigure = choice === 'cloud' || choice === 'local';
    // The button says what there is to choose: Online = which service, On this device = which model.
    const configureText = choice === 'local' ? 'Choose model…' : 'Choose service…';
    [byId('ai-config-btn'), byId('home-ai-config-btn')].forEach(b => {
        if (!b) return;
        b.hidden = !showConfigure;
        const label = b.querySelector('.ai-config-btn-text');
        if (label) label.textContent = configureText;
    });
    const usable = !!engine && !reason;
    const btn = byId('ai-btn');
    if (btn) btn.hidden = !usable;
    if (!usable) closeDrawer();
}

// ── Drawer width ─────────────────────────────────────────────────────────
// Dragging the left edge resizes the drawer (arrow keys too, double-click or
// Home resets); the ⤢ button toggles a wide reading size. Saved in Settings.
export const WIDE_PANEL = 900;

function clampPanelWidth(w) {
    const room = typeof window !== 'undefined' ? Math.floor(window.innerWidth * 0.95) : AI_PANEL_WIDTH_MAX;
    return Math.round(Math.min(AI_PANEL_WIDTH_MAX, room, Math.max(AI_PANEL_WIDTH_MIN, w)));
}

export function setPanelWidth(width, { save = true } = {}) {
    const w = clampPanelWidth(width);
    document.querySelectorAll('.ai-drawer').forEach(d => d.style.setProperty('--ai-width', `${w}px`));   // the study panel shares this width
    document.querySelectorAll('.ai-resize').forEach(h => h.setAttribute('aria-valuenow', String(w)));
    if (save) saveSettings({ aiPanelWidth: w });
    return w;
}

export function currentPanelWidth() {
    return parseInt(document.querySelector('.ai-drawer')?.style.getPropertyValue('--ai-width'), 10) || loadSettings().aiPanelWidth;
}

/**
 * The top bar both side panels share (Ask AI and Study): an icon and a title, the wider / narrower button and the close
 * button. `tag` is an optional element shown after the title; `onClose` is what the close button does.
 */
export function buildPanelHead({ iconName, title, tag = null, onClose }) {
    const head = document.createElement('div');
    head.className = 'ai-head';
    const strong = document.createElement('strong');
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.appendChild(icon(document, iconName));
    strong.append(ic, title);
    if (tag) strong.append(tag);
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'ai-expand';
    expand.appendChild(icon(document, 'arrows-diagonal'));
    expand.title = 'Wider / narrower';
    expand.setAttribute('aria-label', 'Make the panel wider or narrower');
    expand.addEventListener('click', () => setPanelWidth(currentPanelWidth() < 700 ? WIDE_PANEL : AI_PANEL_WIDTH_DEFAULT));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ai-close';
    close.appendChild(icon(document, 'x'));
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', onClose);
    head.append(strong, expand, close);
    return head;
}

export function buildResizeHandle(id = 'ai-resize', label = 'Resize the assistant panel (drag, or use the arrow keys)') {
    const handle = document.createElement('div');
    handle.id = id;
    handle.className = 'ai-resize';
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', label);
    handle.setAttribute('aria-valuemin', String(AI_PANEL_WIDTH_MIN));
    handle.setAttribute('aria-valuemax', String(AI_PANEL_WIDTH_MAX));
    handle.title = 'Drag to resize. Double-click to reset.';

    let dragging = false;
    handle.addEventListener('pointerdown', e => {
        dragging = true;
        handle.setPointerCapture?.(e.pointerId);
        document.body.classList.add('ai-resizing');   // stops text selection while dragging
        e.preventDefault();
    });
    handle.addEventListener('pointermove', e => {
        if (dragging) setPanelWidth(window.innerWidth - e.clientX, { save: false });
    });
    const stop = () => {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('ai-resizing');
        setPanelWidth(currentPanelWidth());          // clamp and save the final width
    };
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('dblclick', () => setPanelWidth(AI_PANEL_WIDTH_DEFAULT));
    handle.addEventListener('keydown', e => {
        const step = e.shiftKey ? 96 : 24;
        if (e.key === 'ArrowLeft') setPanelWidth(currentPanelWidth() + step);
        else if (e.key === 'ArrowRight') setPanelWidth(currentPanelWidth() - step);
        else if (e.key === 'Home') setPanelWidth(AI_PANEL_WIDTH_DEFAULT);
        else return;
        e.preventDefault();
    });
    return handle;
}

/**
 * revealTarget() once the target has stopped moving. A page turn slides in over
 * about half a second, and measuring while it is still sliding would judge the
 * wrong position. Gives up after maxWait ms.
 */
export function revealTargetWhenSettled(blockId, { interval = 120, maxWait = 1500 } = {}) {
    const started = Date.now();
    let last = null;
    const tick = () => {
        const el = document.getElementById(`book-${blockId}`) || document.getElementById(blockId);
        const r = el && el.getBoundingClientRect();
        const key = r ? `${Math.round(r.left)},${Math.round(r.top)}` : null;
        if (key !== null && key === last) { revealTarget(blockId); return; }
        last = key;
        if (Date.now() - started < maxWait) setTimeout(tick, interval);
    };
    setTimeout(tick, interval);
}

export function openDrawer({ focus = true, prefill } = {}) {
    const d = byId('ai-drawer');
    const input = byId('ai-input');
    // A question typed in the header's search box arrives here. It is only filled in: the reader presses Ask.
    if (input && typeof prefill === 'string' && prefill) input.value = prefill;
    if (d) {
        // Only one panel at a time: the Study panel (study-panel.js) closes itself when it hears this.
        window.dispatchEvent(new Event('pooja:ai-opening'));
        d.hidden = false;
        syncPanelLayout();   // on a wide window the page makes room for it (core/panel-layout.js)
        if (focus && input) { input.focus(); input.setSelectionRange?.(input.value.length, input.value.length); }
    }
    hideBackPill();
    saveSession();
}

/** Opens the panel with `question` typed in (used by the header's "Ask AI" row). */
export function askWith(question) { openDrawer({ prefill: question }); }
/** Closes the panel. With `returnFocus`, focus goes back to the Ask AI button (as the Study panel does for its button). */
export function closeDrawer({ returnFocus = false } = {}) {
    const d = byId('ai-drawer');
    const wasOpen = !!d && !d.hidden;
    if (d) d.hidden = true;
    syncPanelLayout();
    hideBackPill();
    saveSession();
    if (wasOpen && returnFocus) {
        const b = byId('ai-btn');
        if (b && !b.hidden && getComputedStyle(b).display !== 'none') b.focus();
    }
}

// ── Reading a cited passage ──────────────────────────────────────────────
// On a narrow window the drawer is an overlay (on a wide one the page makes room for it, see core/panel-layout.js),
// so it can sit on top of the very passage a citation just opened. Then it steps aside to a small "Back to answer"
// button instead of vanishing: one tap brings the conversation back, exactly as it was.
function hideBackPill() { const b = byId('ai-back'); if (b) b.hidden = true; }

export function collapseToPill() {
    const d = byId('ai-drawer');
    if (!d || d.hidden) return;
    d.hidden = true;
    syncPanelLayout();
    const b = byId('ai-back');
    if (b) b.hidden = false;
    saveSession();
}

/** After a citation jump: step aside only if the drawer is covering the target. */
export function revealTarget(blockId) {
    const drawer = byId('ai-drawer');
    if (!drawer || drawer.hidden) return false;
    const target = document.getElementById(`book-${blockId}`) || document.getElementById(blockId);
    if (!target) return false;
    const t = target.getBoundingClientRect();
    const d = drawer.getBoundingClientRect();
    const covered = t.right > d.left && t.left < d.right && t.bottom > 0 && t.top < window.innerHeight;
    if (covered) collapseToPill();
    return covered;
}

// Local is about to download its model. Two offers, both about a folder on the reader's computer:
//  1. If a saved copy of this size exists in the remembered folder, load it instead of downloading (the browser
//     usually wants a click before it lets the page read the folder again; if it still allows reading, no question).
//  2. Otherwise offer to download the model into a folder first (a copy that survives clearing the browser's data),
//     then load it into the browser from there. Only the size about to be used is downloaded.
// Declining, cancelling the folder picker, or any failure leaves the normal download in the browser to go ahead
// (Stop is the exception: it stops).
async function offerSavedFolder({ modelIds, modelId }) {
    const signal = state.abort?.signal;
    const saved = await recallFolder();
    if (saved) {
        const outcome = await loadFromFolder(saved, modelIds, signal);
        if (outcome === 'loaded' || outcome === 'declined') return;
    }
    if (typeof window.showDirectoryPicker !== 'function') return;     // other browsers: the download goes to the browser only

    const tier = Object.values(LOCAL_TIERS).find(t => t.model === modelId || t.compat === modelId);
    const what = tier ? `the ${tier.label.toLowerCase()} model (${tier.size})` : 'the model';
    // A folder the reader already chose, with write access still granted, needs no question.
    const writable = !!saved && await folderAccess(saved, { mode: 'readwrite' }) === 'granted';
    const yes = writable || await askInChat(
        saved
            ? `Download ${what} into the folder \u201c${saved.name}\u201d first, then load it from there? You keep a copy that can be loaded again if the browser\u2019s data is cleared. It takes disk space twice: once in the folder, once in the browser.`
            : `Download ${what} into a folder on this computer first, then load it from there? You keep a copy that can be loaded again if the browser\u2019s data is cleared. It takes disk space twice: once in the folder, once in the browser.`,
        saved ? 'Download into the folder' : 'Choose a folder', 'Browser only');
    if (!yes) return;

    let dir = null;
    try {
        // Straight after the click: the folder picker (or the permission prompt) needs it.
        if (saved && (writable || await folderAccess(saved, { request: true, mode: 'readwrite' }) === 'granted')) dir = saved;
        else if (!saved) dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'pooja-model' });
        else addMessage('assistant', 'The browser didn\u2019t allow writing to that folder, so the model will be downloaded into the browser only.');
    } catch (err) {
        if (err?.name === 'AbortError') addMessage('assistant', 'No folder chosen, so the model will be downloaded into the browser only.');
        else addMessage('assistant', `${err?.message || 'The folder couldn\u2019t be opened.'} The model will be downloaded into the browser only.`);
    }
    if (!dir) return;

    try {
        const lookup = await loadRecordLookup();
        const record = lookup(modelId);
        if (!record) return;
        await downloadModelToFolder({ modelId, record, dir, signal, onProgress: p => setStatus(p.text) });
        await rememberFolder(dir);
        setStatus('Loading the saved model\u2026');
        await loadModelsFromFolder({
            source: folderSource(dir), recordFor: lookup, caches: window.caches, modelIds: [modelId], signal,
            onProgress: p => setStatus(p.text),
        });
    } catch (err) {
        if (err?.name === 'AbortError') throw err;
        // What reached the folder stays there (a retry continues from it); the browser's own download goes ahead now.
        addMessage('assistant', `${err?.message || 'The download into the folder failed.'} The model will be downloaded into the browser only.`);
    }
}

// Loads this size from a folder that holds it. Resolves 'loaded', 'declined' (the reader chose to download),
// or 'none' (nothing usable there: no copy of this size, no permission, or an error, each said in the chat).
async function loadFromFolder(handle, modelIds, signal) {
    let access = await folderAccess(handle);
    let asked = false;
    const attempt = async () => {
        setStatus('Loading the saved model\u2026');
        await loadModelsFromFolder({
            source: folderSource(handle), recordFor: await loadRecordLookup(), caches: window.caches, modelIds, signal,
            onProgress: p => setStatus(p.text),
        });
    };
    try {
        if (access !== 'granted') {
            // The folder can't be looked into until the browser allows it, so this asks before knowing whether it has this size.
            const yes = await askInChat(`Load the saved model from the folder \u201c${handle.name}\u201d instead of downloading it?`, 'Load from folder', 'Download instead');
            asked = true;
            if (!yes) return 'declined';
            access = await folderAccess(handle, { request: true });   // straight after the click, so the browser may show its prompt
            if (access !== 'granted') {
                addMessage('assistant', 'The browser didn\u2019t allow reading that folder, so the model will be downloaded.');
                return 'none';
            }
        }
        await attempt();
        return 'loaded';
    } catch (err) {
        if (err?.name === 'AbortError') throw err;
        if (err instanceof NoSavedCopyError) { addMessage('assistant', 'That folder has no saved copy of this size.'); return 'none'; }
        addMessage('assistant', `${err?.message || 'The saved model couldn\u2019t be loaded.'} ${asked ? 'The model will be downloaded instead.' : ''}`.trim());
        return 'none';
    }
}

// A question in the chat with two buttons; resolves true for the first, false for the second (or when stopped).
function askInChat(text, yesLabel, noLabel) {
    return new Promise(resolve => {
        const box = addMessage('assistant', text);
        const done = answer => { box.querySelectorAll('button').forEach(b => { b.disabled = true; }); resolve(answer); };
        const mk = (label, answer) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ai-retry';
            b.textContent = label;
            b.addEventListener('click', () => done(answer));
            return b;
        };
        box.append(document.createElement('br'), mk(yesLabel, true), ' ', mk(noLabel, false));
        state.abort?.signal.addEventListener('abort', () => done(false), { once: true });
    });
}

// A size's model id can change over time (config/local-models.js). A reader who already holds the older build is
// asked before anything new downloads: "Update model" fetches the current one, "Skip this version" keeps the older
// one running and remembers the choice for this model only (engines/model-update.js). Nothing downloads here.
// Inert for the model-server source, for engines without setModels, and where the browser has no cache storage.
async function resolveLocalBuild(engine) {
    const settings = loadSettings();
    if (settings.aiLocalSource === 'server' || typeof engine.setModels !== 'function' || !window.caches) return null;
    const tierId = LOCAL_TIERS[settings.aiLocalModel] ? settings.aiLocalModel : 'small';
    const tier = LOCAL_TIERS[tierId];
    let status = await tierUpdateStatus(tierId, tier, window.caches, localStore());
    if (status.state === 'update') {
        const yes = await askInChat(
            `A newer ${tier.label.toLowerCase()} model is available (${tier.size}). Update now, or skip this version and keep using the one you have?`,
            'Update model', 'Skip this version');
        if (state.abort?.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        if (yes) clearSkip(localStore(), tierId);
        else { skipVersion(localStore(), tierId, tier); status = { ...status, state: 'skipped' }; }
    }
    const use = buildToUse(tier, status);
    engine.setModels(use.model, use.compat);
    return { tierId, tier };
}

// "Update now" in the model dialog: switch to that size and load its current model, in the chat, with progress.
// The older build is removed from the browser only after the new one has loaded, so a failed update loses nothing.
async function updateLocalNow(tierId) {
    const tier = LOCAL_TIERS[tierId];
    if (!tier || state.busy) return;
    clearSkip(localStore(), tierId);
    saveSettings({ aiEngine: 'local', aiLocalSource: 'browser', aiLocalModel: tierId });
    state.history = [];
    applyAiSetting();
    openDrawer();
    const engine = getEngine('local');
    if (!engine || typeof engine.setModels !== 'function' || !engine.available().ok) return;   // the note under the picker says why
    const what = `${tier.label.toLowerCase()} model`;
    state.busy = true;
    byId('ai-send').disabled = true;
    state.abort = new AbortController();
    const note = addMessage('assistant', `Updating the ${what} (${tier.size})\u2026`);
    try {
        engine.setModels(tier.model, tier.compat);
        await engine.prepare(p => setStatus(p.text || 'Preparing the on-device model\u2026'), { beforeDownload: offerSavedFolder });
        setStatus('');
        const cleared = await removeSuperseded(tier, window.caches).catch(() => []);
        note.textContent = `The ${what} is updated.${cleared.length ? ' The previous version was removed from this browser to free the space.' : ''} Ask your question when you\u2019re ready.`;
    } catch (err) {
        setStatus('');
        note.textContent = err?.name === 'AbortError'
            ? 'Update stopped. The model you had is still in this browser.'
            : `${err?.message || 'The update didn\u2019t finish.'} The model you had is still in this browser.`;
        if (err?.name !== 'AbortError') note.classList.add('ai-msg--error');
    } finally {
        state.busy = false;
        state.abort = null;
        byId('ai-send').disabled = false;
        byId('ai-messages').scrollTop = byId('ai-messages').scrollHeight;
    }
}

async function ask(question, { retry = false } = {}) {
    const engine = currentEngine();
    if (state.busy) return;
    // Nothing can answer: the assistant is off, or the chosen engine isn't usable (Cloud with no address set,
    // Local without WebGPU, your own cloud service without a key...). Show the question and say why, instead of calling an
    // engine that can only fail with something unreadable. (The panel can still be open here: it can be
    // switched off or become unusable underneath an open panel, or be reopened from the "Back to answer" pill.)
    const unusable = !engine ? '' : engine.available();
    if (!engine || !unusable.ok) {
        const off = 'The AI assistant is turned off. To ask questions, turn it on in Settings \u2192 AI assistant (Cloud or Local).';
        const why = engine ? unusable.reason : off;
        if (!retry) { addMessage('user', question); logEntry({ r: 'user', text: question }); }
        const el = addMessage('assistant', why);
        if (engine) el.classList.add('ai-msg--error');
        logEntry({ r: engine ? 'error' : 'note', text: why });
        return;
    }
    state.busy = true;
    byId('ai-send').disabled = true;
    if (!retry) { addMessage('user', question); logEntry({ r: 'user', text: question }); }
    const reply = addMessage('assistant', '…');
    state.abort = new AbortController();

    try {
        if (engine.id === 'local') {
            const chosen = await resolveLocalBuild(engine);
            await engine.prepare(p => setStatus(p.text || 'Preparing the on-device model…'), { beforeDownload: offerSavedFolder });
            setStatus('');
            // The current model is loaded: an older build of this size only takes up disk space now.
            if (chosen) removeSuperseded(chosen.tier, window.caches).catch(() => {});
        }
        const index = state.getIndex();
        const langs = loadSettings().langs;
        const result = await answerQuestion({
            question, index, engine, langs,
            history: state.history, signal: state.abort.signal,
            // Raw model text is not shown while it is written: it hasn't been
            // checked against the book yet (see rag.js).
            onToken: () => setStatus('Writing the answer\u2026'),
        });
        setStatus('');
        renderAnswer(reply, result.text, result.citations, state.onCite);
        const title = result.fallback ? 'Matching passages' : (engine.id === 'local' ? 'From the FAQs' : 'Passages cited');
        const open = result.fallback || engine.id === 'local';
        renderPassages(reply, result.shown, state.onCite, { title, open, more: result.more });
        const moments = await momentsFor(question, result);
        renderMoments(reply, moments, state.onWatch);
        if (result.grounded) {
            state.history.push({ role: 'user', content: question }, { role: 'assistant', content: result.text });
        }
        logEntry({ r: 'answer', text: result.text, citations: result.citations, shown: trimPassages(result.shown), more: trimPassages(result.more), title, open, moments });
    } catch (err) {
        const failure = err?.name === 'AbortError' ? 'Stopped.' : (err?.message || 'Something went wrong.');
        reply.textContent = failure;
        reply.classList.add('ai-msg--error');
        if (err?.name !== 'AbortError') logEntry({ r: 'error', text: failure });
        setStatus('');
        // The on-device model couldn't start: offer the one thing that may
        // still work, without downloading anything until the reader agrees.
        if (err?.code === LOCAL_GPU_FAILED && !err.compat && typeof engine.setCompatMode === 'function') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ai-retry';
            btn.textContent = 'Try compatibility mode';
            btn.addEventListener('click', () => {
                btn.disabled = true;
                engine.setCompatMode(true);
                ask(question, { retry: true });
            });
            reply.append(document.createElement('br'), btn);
        }
    } finally {
        state.busy = false;
        state.abort = null;
        byId('ai-send').disabled = false;
        showStartOf(reply);   // the answer was just filled in below the question: start reading at its top
    }
}

function buildDrawer() {
    if (byId('ai-drawer')) return;
    const drawer = document.createElement('aside');
    drawer.id = 'ai-drawer';
    drawer.className = 'ai-drawer';
    drawer.hidden = true;
    drawer.setAttribute('aria-label', 'Ask AI');

    const tag = document.createElement('span');
    tag.id = 'ai-engine-tag';
    tag.className = 'ai-tag';
    const head = buildPanelHead({ iconName: 'sparkles', title: 'Ask AI', tag, onClose: () => closeDrawer({ returnFocus: true }) });

    const messages = document.createElement('div');
    messages.id = 'ai-messages';
    messages.className = 'ai-messages';
    messages.setAttribute('aria-live', 'polite');
    const empty = document.createElement('div');
    empty.id = 'ai-empty';
    empty.className = 'ai-empty';
    const emptyIcon = document.createElement('span');
    emptyIcon.className = 'ic';
    emptyIcon.appendChild(icon(document, 'sparkles', 26));
    empty.append(emptyIcon, 'Ask a question. Answers come from the FAQs themselves, with the passages shown so you can check them.');
    messages.appendChild(empty);

    const status = document.createElement('div');
    status.id = 'ai-status';
    status.className = 'ai-status';

    const form = document.createElement('div');
    form.className = 'ai-form';
    const input = document.createElement('textarea');
    input.id = 'ai-input';
    input.rows = 2;
    input.placeholder = 'Ask a question… / ಪ್ರಶ್ನೆ ಕೇಳಿ…';
    const send = document.createElement('button');
    send.type = 'button';
    send.id = 'ai-send';
    send.setAttribute('aria-label', 'Ask');
    send.title = 'Ask';
    send.appendChild(icon(document, 'arrow-up', 18));
    const submit = () => {
        const q = input.value.trim();
        if (!q) return;
        input.value = '';
        ask(q);
    };
    send.addEventListener('click', submit);
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    form.append(input, send);

    const note = document.createElement('div');
    note.className = 'ai-disclaimer';
    note.textContent = 'Answers come only from the FAQs and can still be wrong. Check the cited passages, shlokas and videos.';

    drawer.append(buildResizeHandle(), head, messages, status, form, note);
    document.body.appendChild(drawer);
    watchPanel(drawer);   // the page follows the panel: its width, the window's size, and which view is showing

    const back = document.createElement('button');
    back.type = 'button';
    back.id = 'ai-back';
    back.className = 'ai-back';
    back.hidden = true;
    back.append(icon(document, 'sparkles', 18), 'Back to answer');
    back.addEventListener('click', openDrawer);
    document.body.appendChild(back);
    setPanelWidth(loadSettings().aiPanelWidth, { save: false });
}

/**
 * @param {{data: Array, onCite: (blockId: string) => void, onWatch?: (m: {videoId: string, start: number, label: string}) => void, getDraft?: () => string, clearDraft?: () => void, getIndex?: () => Object}} args
 */
export function initAi({ data, onCite, onWatch, getDraft = () => '', clearDraft = () => {}, getIndex } = {}) {
    let localIndex = null;
    state.data = data;
    state.getIndex = getIndex || (() => (localIndex ||= createIndex(state.data)));
    state.onCite = onCite;
    state.onWatch = onWatch || null;
    state.vindex = null;
    // Read what a previous load of this tab left behind BEFORE anything below can overwrite it.
    const saved = readSession();
    state.log = [];
    state.history = [];
    buildDrawer();
    if (saved) restoreSession(saved);

    const configure = () => openAiConfig({ section: loadSettings().aiEngine, onSaved: () => { state.history = []; applyAiSetting(); }, onUpdate: updateLocalNow });
    byId('ai-engine-select')?.addEventListener('change', e => {
        saveSettings({ aiEngine: e.target.value });
        state.history = [];
        applyAiSetting();
        // Cloud with the reader's own service does nothing until it has a service and a key: take them straight to that.
        if (e.target.value === 'cloud' && loadSettings().aiCloudSource === 'own' && !getEngine('cloud').available().ok) configure();
    });
    byId('ai-config-btn')?.addEventListener('click', configure);
    // Home's button just presses the header's, like the rest of Home's settings.
    byId('home-ai-config-btn')?.addEventListener('click', () => byId('ai-config-btn')?.click());
    byId('ai-btn')?.addEventListener('click', () => {
        // With something typed in the search box the chip means "ask this"; with nothing typed it opens/closes the panel.
        const typed = getDraft();
        if (typed) { clearDraft(); openDrawer({ prefill: typed }); return; }
        if (byId('ai-drawer').hidden) openDrawer(); else closeDrawer({ returnFocus: true });
    });
    // Esc closes the panel: before any menu or full screen when focus is inside it, after them when focus is elsewhere
    // (core/esc-layers.js). One press does one thing.
    const focusInDrawer = e => { const d = byId('ai-drawer'); return !!d && (d.contains(document.activeElement) || (!!e && d.contains(e.target))); };
    registerEscLayer({
        id: 'ask-ai',
        rank: e => (focusInDrawer(e) ? ESC_RANK.PANEL_FOCUSED : ESC_RANK.PANEL),
        isOpen: () => { const d = byId('ai-drawer'); return !!d && !d.hidden; },
        close: e => closeDrawer({ returnFocus: focusInDrawer(e) }),
    });
    applyAiSetting();
    // Bring the panel back if it was open (applyAiSetting has by now closed it if the assistant is off or unusable).
    if (saved?.open && byId('ai-btn') && !byId('ai-btn').hidden) openDrawer({ focus: false });
}

/** Draws the earlier conversation again from what was kept. */
function restoreSession(saved) {
    state.history = Array.isArray(saved.history) ? saved.history : [];
    state.log = [];
    saved.log.forEach(e => {
        if (!e || typeof e.text !== 'string') return;
        state.log.push(e);
        if (e.r === 'user') { addMessage('user', e.text); return; }
        const el = addMessage('assistant', e.r === 'answer' ? '' : e.text);
        if (e.r === 'error') el.classList.add('ai-msg--error');
        if (e.r === 'answer') {
            renderAnswer(el, e.text, e.citations || [], state.onCite);
            renderPassages(el, e.shown || [], state.onCite, { title: e.title, open: !!e.open, more: e.more || [] });
            renderMoments(el, e.moments || [], state.onWatch);
        }
    });
    const box = byId('ai-messages');
    if (box) box.scrollTop = box.scrollHeight;
}

// core/nav-state.js — Where the reader was, remembered on this device: which view (Book or Scroll), which screen
// (Home included) and how far down Scroll view they were. The only place these keys are read or written, so
// "what counts as a valid view" and "what the default is" are decided once. All of it goes through storage.js,
// so blocked or full storage just means nothing is remembered.
//
// Why `lastScreen` and `viewMode` are two things: `viewMode` only ever holds 'book' or 'scroll' (it drives
// print and title formatting) and never changes just because Home was opened; `lastScreen` is "what was on
// screen at the last moment", Home included, so a reload from Home stays on Home.

import { readText, writeText } from './storage.js';

export const VIEW_MODES = ['book', 'scroll'];
export const DEFAULT_VIEW_MODE = 'book';
export const SCREENS = ['home', ...VIEW_MODES];

const VIEW_MODE_KEY = 'viewMode';
const LAST_SCREEN_KEY = 'lastScreen';
const SCROLL_KEY = 'scrollPosition';

/** The view the reader uses: 'book' or 'scroll'. Anything else (nothing stored, a stale value) means the default. */
export function getViewMode() {
    const saved = readText(VIEW_MODE_KEY);
    return VIEW_MODES.includes(saved) ? saved : DEFAULT_VIEW_MODE;
}

/** True once the reader has opened a view at least once (Home then says "Continue reading"). */
export function hasViewModePreference() {
    return readText(VIEW_MODE_KEY) !== null;
}

export function rememberViewMode(mode) {
    if (VIEW_MODES.includes(mode)) writeText(VIEW_MODE_KEY, mode);
}

/** The screen that was open last: 'home', 'book' or 'scroll'; null when nothing valid is stored. */
export function getLastScreen() {
    const saved = readText(LAST_SCREEN_KEY);
    return SCREENS.includes(saved) ? saved : null;
}

export function rememberLastScreen(screen) {
    if (SCREENS.includes(screen)) writeText(LAST_SCREEN_KEY, screen);
}

/** How far down Scroll view the reader was, in px (0 when unknown). */
export function getScrollPosition() {
    const y = parseInt(readText(SCROLL_KEY, '0'), 10);
    return Number.isFinite(y) && y > 0 ? y : 0;
}

export function rememberScrollPosition(y) {
    if (Number.isFinite(y) && y >= 0) writeText(SCROLL_KEY, Math.round(y));
}

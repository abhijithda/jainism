// header/skip-link.js — "Skip to the content": the first thing a keyboard user reaches with Tab. It stays out of
// sight until it has focus, and Enter (or Space) moves focus past the toolbar into the screen that is showing, so
// they don't have to Tab through every header button on each visit. (The screen's role="main" follows the visible
// screen, see setActiveScreen in app.js, so the button always lands on the right one.) It is a button rather than
// a link so that a shared-link page, which promises to contain no links at all, can carry it too.

import { byId } from '../core/dom.js';

export function initSkipLink(doc = document) {
    const button = byId('skip-link', doc);
    if (!button) return;
    button.addEventListener('click', () => {
        const main = doc.querySelector('[role="main"]');
        if (!main) return;
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');   // focusable by script, not by Tab
        main.focus();
    });
}

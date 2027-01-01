// core/shortcut-actions.js — What each engine entry of the table (shortcuts.js) does.
//
// An action never changes a setting behind the page's back: it presses the REAL control (the Settings switch, the AI
// picker, the header button) so every existing rule still applies. For example the Read tracking switch that is locked
// while Study is on stays locked, and choosing Cloud with your own service still opens its setup. Home's mirror of the
// settings follows by itself, because it listens to those controls.
//
// Dependencies are passed in, so this file imports nothing from the panels and is easy to test.

const ENGINE_NAMES = { cloud: 'Cloud', local: 'Local', off: 'off' };
const THEME_MESSAGES = { auto: 'Theme: Auto (follows your device)', dark: 'Theme: Dark', light: 'Theme: Light' };

/**
 * @param {object} deps
 * @param {Document} [deps.doc]
 * @param {() => void} deps.openAsk                    opens the Ask AI panel and focuses its box (openDrawer)
 * @param {() => void} deps.openStudy                  opens the Study panel (openStudy)
 * @param {(opts?: object) => void} deps.closeStudy
 * @param {() => void} deps.peekHeader                 in full screen: shows the header without leaving full screen
 * @param {() => void} deps.openHelp                   opens the "?" list
 * @param {(text: string) => void} deps.toast          says what happened (also read out by screen readers)
 * @param {{code: string, name: string}[]} [deps.langs]  the languages (core/langs.js), for the names in messages
 * @param {{next: () => void, prev: () => void, toggleRead: () => void}} [deps.reading]  J, K and R in Scroll view (core/reading-keys.js)
 */
export function createActions({ doc = document, openAsk, openStudy, closeStudy, peekHeader, openHelp, toast, langs = [], reading = null }) {
    const $ = id => doc.getElementById(id);
    const inFullScreen = () => doc.body.classList.contains('zen-mode');
    /** The header is hidden in full screen: bring it in (once) before using something that lives in it. */
    const showHeader = () => { if (inFullScreen() && typeof peekHeader === 'function') peekHeader(); };
    const say = text => { if (typeof toast === 'function') toast(text); };

    /** Presses a Settings switch and reports the state it ends in. A refused press (a locked switch) leaves it as it was. */
    function flip(id, nameOn, nameOff) {
        const sw = $(id);
        if (!sw) return null;
        sw.click();
        say(sw.checked ? nameOn : nameOff);
        return sw;
    }

    function setEngine(value) {
        const select = $('ai-engine-select');
        if (!select) return;
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));   // the same path as the picker: saves, applies, opens the setup if it needs one
        const btn = $('ai-btn');
        const ready = !!btn && !btn.hidden;
        say(value === 'off' ? 'Ask AI: off' : ready ? `Ask AI: ${ENGINE_NAMES[value]}` : `Ask AI: ${ENGINE_NAMES[value]}. It needs setup: press , for Settings.`);
    }

    /** Chooses the colour theme through the Settings picker, the same path as clicking it (saves, applies, updates both pickers). */
    function setTheme(value) {
        const select = $('theme-select');
        if (!select || select.disabled || !THEME_MESSAGES[value]) return;
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        say(THEME_MESSAGES[value]);
    }

    /** Not while typing in the Ask or Study panel or in Settings: there J, K and R belong to what is being done. */
    const inPanel = e => !!(e && e.target && e.target.closest && e.target.closest('#study-drawer, #ai-drawer, #settings-menu'));

    const langName = code => langs.find(l => l.code === code)?.name || code.toUpperCase();

    /** Presses the language's own checkbox in the list, so the rules (two at most, one at least) are the list's own. */
    function toggleLang(code) {
        const boxes = [...doc.querySelectorAll('#lang-list input[type="checkbox"]')];
        const box = doc.getElementById(`lang-chk-${code}`);
        if (!box) return;
        const on = boxes.filter(b => b.checked);
        if (box.checked && on.length <= 1) { say('At least one language stays on'); return; }
        if (!box.checked && box.disabled) { say('Two languages at most. Turn one off first.'); return; }
        box.click();
        const now = boxes.filter(b => b.checked).map(b => langName(b.id.replace('lang-chk-', '')));
        say(now.join(' + '));
    }

    return {
        search() {
            showHeader();
            const input = $('search-bar');
            if (!input) return;
            input.focus();
            if (doc.activeElement !== input) {          // on a phone the box is hidden behind the search button
                $('search-toggle')?.click();
                $('search-bar')?.focus();
            } else if (typeof input.select === 'function') input.select();
        },

        settings() {
            showHeader();
            const btn = $('settings-btn');
            if (!btn) return;
            btn.focus();
            btn.click();
        },

        ask() {
            const btn = $('ai-btn');
            if (!btn || btn.hidden) { say('Ask AI is off. Press T then A to choose how it runs.'); return; }
            closeStudy?.({ returnFocus: false });
            openAsk();
        },

        study() {
            const btn = $('study-btn');
            if (!btn || btn.hidden) { say('Study questions are off. Press T then S to turn them on.'); return; }
            openStudy();
        },

        fullscreen() { $('zen-mode-btn')?.click(); },     // the button enters, and from full screen it leaves

        help() { openHelp?.(); },

        toggleStudy() { flip('toggle-study', 'Study questions on. Read ticks stay on with them.', 'Study questions off'); },

        toggleReadTicks() {
            const sw = $('toggle-read-tracking');
            if (sw && sw.dataset.locked === '1') { say('Read ticks stay on while Study is on. Press T then S to turn Study off.'); return; }
            flip('toggle-read-tracking', 'Read ticks on', 'Read ticks off');
        },

        toggleVideos() { flip('toggle-videos', 'Videos on', 'Videos off'); },
        toggleQrs() { flip('toggle-qrs', 'QR codes on', 'QR codes off'); },

        // Go to: press the real header buttons, so the screen, its highlight and the saved last screen all follow the usual path.
        goHome() { $('home-btn')?.click(); },
        goBook() { doc.querySelector('.view-toggle-btn[data-view="book"]')?.click(); },
        goScroll() { doc.querySelector('.view-toggle-btn[data-view="scroll"]')?.click(); },

        toggleLang(e, entry) { if (entry && entry.arg) toggleLang(entry.arg); },

        cardNext(e) { if (!inPanel(e)) reading?.next(); },
        cardPrev(e) { if (!inPanel(e)) reading?.prev(); },
        cardRead(e) { if (!inPanel(e)) reading?.toggleRead(); },

        aiCloud() { setEngine('cloud'); },
        aiLocal() { setEngine('local'); },
        aiOff() { setEngine('off'); },

        themeAuto() { setTheme('auto'); },
        themeDark() { setTheme('dark'); },
        themeLight() { setTheme('light'); },
    };
}

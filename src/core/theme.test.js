/** @jest-environment jsdom */
import { applyTheme, initThemeControl, resolveTheme, THEME_COLORS, THEMES } from './theme.js';
import { loadSettings, saveSettings, SETTINGS_KEY } from './settings.js';

// jsdom has no matchMedia: a controllable stand-in for "the device prefers dark".
function mockDevice(dark) {
    const listeners = new Set();
    const mq = {
        matches: dark,
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
    };
    window.matchMedia = jest.fn(() => mq);
    return {
        flip(next) { mq.matches = next; listeners.forEach(fn => fn({ matches: next })); },
        count: () => listeners.size,
    };
}

function page() {
    document.documentElement.removeAttribute('data-theme');
    document.head.innerHTML = '<meta name="theme-color" content="#ffffff">';
    document.body.innerHTML = `
        <select id="theme-select"><option value="auto"></option><option value="light"></option><option value="dark"></option></select>
        <select id="home-theme-select"><option value="auto"></option><option value="light"></option><option value="dark"></option></select>`;
}
const attr = () => document.documentElement.getAttribute('data-theme');
const metaColor = () => document.querySelector('meta[name="theme-color"]').getAttribute('content');

beforeEach(() => { localStorage.clear(); page(); delete window.matchMedia; });

describe('resolveTheme', () => {
    test('light and dark are themselves; auto asks the device', () => {
        mockDevice(true);
        expect(resolveTheme('light')).toBe('light');
        expect(resolveTheme('dark')).toBe('dark');
        expect(resolveTheme('auto')).toBe('dark');
        mockDevice(false);
        expect(resolveTheme('auto')).toBe('light');
    });
    test('without matchMedia, auto is light', () => {
        expect(resolveTheme('auto')).toBe('light');
    });
});

describe('applyTheme', () => {
    test('dark and light set data-theme and the theme-color meta', () => {
        mockDevice(false);
        applyTheme('dark');
        expect(attr()).toBe('dark');
        expect(metaColor()).toBe(THEME_COLORS.dark);
        applyTheme('light');
        expect(attr()).toBe('light');
        expect(metaColor()).toBe(THEME_COLORS.light);
    });

    test('auto removes data-theme so the CSS follows the device, and the meta follows the device too', () => {
        mockDevice(true);
        applyTheme('dark');
        applyTheme('auto');
        expect(attr()).toBeNull();
        expect(metaColor()).toBe(THEME_COLORS.dark);
    });

    test('an unknown value falls back to auto', () => {
        mockDevice(false);
        applyTheme('dark');
        expect(applyTheme('sepia')).toBe('auto');
        expect(attr()).toBeNull();
    });

    test('with no argument it applies the saved setting', () => {
        mockDevice(false);
        saveSettings({ theme: 'dark' });
        applyTheme();
        expect(attr()).toBe('dark');
    });

    test('keeps both Settings selects (header and Home) showing the current choice', () => {
        mockDevice(false);
        applyTheme('dark');
        expect(document.getElementById('theme-select').value).toBe('dark');
        expect(document.getElementById('home-theme-select').value).toBe('dark');
    });

    test('works on a page with no selects and no theme-color meta', () => {
        mockDevice(false);
        document.head.innerHTML = '';
        document.body.innerHTML = '';
        expect(() => applyTheme('dark')).not.toThrow();
        expect(attr()).toBe('dark');
    });
});

describe('initThemeControl', () => {
    test('applies the saved theme on start', () => {
        mockDevice(false);
        saveSettings({ theme: 'dark' });
        initThemeControl();
        expect(attr()).toBe('dark');
    });

    test('changing the select saves the choice and applies it', () => {
        mockDevice(false);
        initThemeControl();
        const select = document.getElementById('theme-select');
        select.value = 'dark';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(loadSettings().theme).toBe('dark');
        expect(attr()).toBe('dark');
        // saved under the one shared settings key, nothing new
        expect(localStorage.length).toBe(1);
        expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)).theme).toBe('dark');
    });

    test('while on auto, a device switch to dark updates the theme-color meta; a fixed choice ignores the device', () => {
        const device = mockDevice(false);
        initThemeControl();
        expect(metaColor()).toBe(THEME_COLORS.light);
        device.flip(true);
        expect(metaColor()).toBe(THEME_COLORS.dark);
        expect(attr()).toBeNull();

        saveSettings({ theme: 'light' });
        applyTheme('light');
        device.flip(false);
        device.flip(true);
        expect(attr()).toBe('light');
        expect(metaColor()).toBe(THEME_COLORS.light);
    });

    test('calling it again does not listen twice (one change saves once, the device listener is replaced)', () => {
        const device = mockDevice(false);
        initThemeControl();
        initThemeControl();
        const select = document.getElementById('theme-select');
        const saves = [];
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { saves.push(k); return orig.call(this, k, v); };
        select.value = 'dark';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        Storage.prototype.setItem = orig;
        expect(saves).toEqual([SETTINGS_KEY]);
        // and only one device listener is left registered
        expect(device.count()).toBe(1);
    });

    test('offers exactly auto, light and dark', () => {
        expect(THEMES).toEqual(['auto', 'light', 'dark']);
    });
});

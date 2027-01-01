import {
    VIEW_MODES, DEFAULT_VIEW_MODE, SCREENS,
    getViewMode, hasViewModePreference, rememberViewMode,
    getLastScreen, rememberLastScreen, getScrollPosition, rememberScrollPosition,
} from './nav-state.js';

beforeEach(() => localStorage.clear());

describe('view mode', () => {
    test('defaults to book, and says no choice has been made yet', () => {
        expect(getViewMode()).toBe(DEFAULT_VIEW_MODE);
        expect(hasViewModePreference()).toBe(false);
    });
    test('remembers book or scroll', () => {
        rememberViewMode('scroll');
        expect(getViewMode()).toBe('scroll');
        expect(hasViewModePreference()).toBe(true);
        rememberViewMode('book');
        expect(getViewMode()).toBe('book');
    });
    test('ignores values that are not a view, both ways', () => {
        rememberViewMode('home');
        rememberViewMode(undefined);
        expect(hasViewModePreference()).toBe(false);
        localStorage.setItem('viewMode', 'sideways');
        expect(getViewMode()).toBe('book');
    });
    test('the list of views is the book/scroll pair', () => expect(VIEW_MODES).toEqual(['book', 'scroll']));
});

describe('last screen', () => {
    test('null until set; home counts as a screen', () => {
        expect(getLastScreen()).toBeNull();
        SCREENS.forEach(s => { rememberLastScreen(s); expect(getLastScreen()).toBe(s); });
    });
    test('rejects unknown screens and stale stored values', () => {
        rememberLastScreen('settings');
        expect(getLastScreen()).toBeNull();
        localStorage.setItem('lastScreen', 'zzz');
        expect(getLastScreen()).toBeNull();
    });
});

describe('scroll position', () => {
    test('0 when nothing (or something unreadable) is stored', () => {
        expect(getScrollPosition()).toBe(0);
        localStorage.setItem('scrollPosition', 'abc');
        expect(getScrollPosition()).toBe(0);
        localStorage.setItem('scrollPosition', '-40');
        expect(getScrollPosition()).toBe(0);
    });
    test('round-trips, rounding to whole pixels', () => {
        rememberScrollPosition(1234.6);
        expect(getScrollPosition()).toBe(1235);
    });
    test('does not store nonsense', () => {
        rememberScrollPosition(NaN);
        rememberScrollPosition(-5);
        expect(localStorage.getItem('scrollPosition')).toBeNull();
    });
});

test('storage that throws never breaks it', () => {
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => { rememberViewMode('scroll'); rememberLastScreen('home'); rememberScrollPosition(10); }).not.toThrow();
    spy.mockRestore();
});

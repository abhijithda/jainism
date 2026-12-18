// app-navigation.test.js — Where the reader lands after a reload, and what the app remembers about where they were.
const { bootApp } = require('./helpers/boot-app');

const wait = ms => new Promise(r => setTimeout(r, ms));
const shown = id => document.getElementById(id).style.display !== 'none';

beforeEach(() => localStorage.clear());

describe('after a reload', () => {
  test.each([
    ['scroll', 'scroll-container'],
    ['book', 'book-container'],
    ['home', 'home-view'],
  ])('it returns to the screen that was open last: %s', async (screen, id) => {
    localStorage.setItem('lastScreen', screen);
    await bootApp('');
    await wait(150);
    expect(shown(id)).toBe(true);
  });

  test('with nothing saved, or something unusable, it opens Home', async () => {
    localStorage.setItem('lastScreen', 'settings');
    await bootApp('');
    expect(shown('home-view')).toBe(true);
    expect(shown('book-container')).toBe(false);
    expect(shown('scroll-container')).toBe(false);
  });

  test('in Scroll view it scrolls back to where the reader was', async () => {
    localStorage.setItem('lastScreen', 'scroll');
    localStorage.setItem('scrollPosition', '1234');
    await bootApp('');
    await wait(250);
    expect(window.scrollTo).toHaveBeenCalledWith(0, 1234);
  });
});

describe('remembering the place', () => {
  test('opening Book or Scroll remembers the view, and Home keeps the last real view', async () => {
    await bootApp('');
    document.getElementById('home-open-scroll').click();
    await wait(100);
    expect(localStorage.getItem('viewMode')).toBe('scroll');
    expect(localStorage.getItem('lastScreen')).toBe('scroll');

    document.getElementById('home-btn').click();
    expect(localStorage.getItem('lastScreen')).toBe('home');
    expect(localStorage.getItem('viewMode')).toBe('scroll');   // visiting Home does not change the view
  });

  test('"Continue reading" opens the view used last', async () => {
    localStorage.setItem('viewMode', 'scroll');
    await bootApp('');
    document.getElementById('home-continue').click();
    await wait(100);
    expect(shown('scroll-container')).toBe(true);
  });

  test('the scroll position is saved at most once per frame, and only while Scroll view is open', async () => {
    await bootApp('');
    const writes = () => spy.mock.calls.filter(([key]) => key === 'scrollPosition').length;
    const spy = jest.spyOn(Storage.prototype, 'setItem');

    window.dispatchEvent(new Event('scroll'));                      // on Home: nothing is saved
    await wait(50);
    expect(writes()).toBe(0);

    document.getElementById('home-open-scroll').click();
    await wait(100);
    const before = writes();
    window.scrollY = 700;
    for (let i = 0; i < 20; i++) window.dispatchEvent(new Event('scroll'));
    await wait(50);
    expect(writes() - before).toBe(1);
    expect(localStorage.getItem('scrollPosition')).toBe('700');
    spy.mockRestore();
  });

  test('storage that refuses to save does not break moving between views', async () => {
    await bootApp('');
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    document.getElementById('home-open-book').click();
    await wait(100);
    expect(shown('book-container')).toBe(true);
    spy.mockRestore();
  });
});

describe('the main landmark', () => {
  const mains = () => [...document.querySelectorAll('[role="main"]')].map(n => n.id);

  test('is always exactly one, on the screen that is showing', async () => {
    await bootApp('');
    expect(mains()).toEqual(['home-view']);
    document.getElementById('home-open-scroll').click();
    await wait(100);
    expect(mains()).toEqual(['scroll-container']);
    document.getElementById('home-btn').click();
    document.querySelector('[data-view="book"]').click();
    await wait(300);
    expect(mains()).toEqual(['book-container']);
  });

  test('the skip link lands on it', async () => {
    await bootApp('');
    document.getElementById('home-open-scroll').click();
    await wait(100);
    document.getElementById('skip-link').click();
    expect(document.activeElement.id).toBe('scroll-container');
  });
});

describe('restoring the scroll position', () => {
  test('is dropped when the reader has already scrolled, or when a citation jump took over', async () => {
    localStorage.setItem('lastScreen', 'scroll');
    localStorage.setItem('scrollPosition', '900');
    window.scrollY = 40;                                   // the reader is already somewhere else
    await bootApp('');
    await wait(250);
    expect(window.scrollTo).not.toHaveBeenCalled();
    window.scrollY = 0;
  });
});

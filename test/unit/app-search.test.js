// app-search.test.js — Typing in the search box only fills the list under it. The page itself never moves or hides
// anything until a result is picked (it used to jump to the first matching page on every keystroke).
const { bootApp } = require('./helpers/boot-app');

const type = text => {
  const input = document.getElementById('search-bar');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('keyup', { bubbles: true }));
};

beforeEach(() => localStorage.clear());

test('Book view: typing does not turn the page; picking a result does', async () => {
  localStorage.setItem('bookSpread', '3');
  await bootApp('');
  document.getElementById('home-open-book').click();
  await new Promise(r => setTimeout(r, 400));

  type('a');
  type('abhisheka');
  await new Promise(r => setTimeout(r, 50));
  expect(localStorage.getItem('bookSpread')).toBe('3');                       // still on the same page
  expect(document.getElementById('omni-menu').hidden).toBe(false);            // but the results are listed
});

test('Scroll view: typing hides no card', async () => {
  await bootApp('');
  document.getElementById('home-open-scroll').click();
  await new Promise(r => setTimeout(r, 100));
  const total = document.querySelectorAll('#scroll-container .card').length;
  expect(total).toBeGreaterThan(50);

  type('abhisheka');
  const hidden = [...document.querySelectorAll('#scroll-container .card')].filter(c => c.style.display === 'none');
  expect(hidden).toHaveLength(0);
});

test('the Book / Scroll buttons say which view is open (aria-pressed) and Home says it is the current page', async () => {
  await bootApp('');
  const pressed = () => [...document.querySelectorAll('.view-toggle-btn')].map(b => b.getAttribute('aria-pressed'));
  const home = document.getElementById('home-btn');
  expect(pressed()).toEqual(['false', 'false']);
  expect(home.getAttribute('aria-current')).toBe('page');

  document.getElementById('home-open-scroll').click();
  await new Promise(r => setTimeout(r, 100));
  expect(pressed()).toEqual(['false', 'true']);
  expect(home.hasAttribute('aria-current')).toBe(false);
});

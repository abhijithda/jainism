// a11y-markup.test.js — Static checks on index.html, so the basics of accessibility cannot quietly regress.
const { html } = require('./helpers/boot-app');

let doc;
beforeAll(() => { doc = new DOMParser().parseFromString(html, 'text/html'); });

test('the page says its language', () => {
  expect(doc.documentElement.getAttribute('lang')).toBeTruthy();
});

test('the page starts with one main landmark (the Home screen); the app moves it to whichever screen is showing', () => {
  const mains = [...doc.querySelectorAll('[role="main"]')];
  expect(mains.map(m => m.id)).toEqual(['home-view']);
});

test('the first thing in the page is the "skip to the content" link', () => {
  const first = doc.body.firstElementChild;
  expect(first.id).toBe('skip-link');
  expect(first.tagName).toBe('BUTTON');   // not a link: a shared-link page must contain no links at all
  expect(first.textContent.trim()).not.toBe('');
});

test('the search box has a name and the combobox roles that go with its results list', () => {
  const input = doc.getElementById('search-bar');
  expect(input.getAttribute('aria-label')).toBeTruthy();
  expect(input.getAttribute('role')).toBe('combobox');
  expect(input.getAttribute('aria-controls')).toBe('omni-menu');
  expect(doc.getElementById('omni-menu').getAttribute('role')).toBe('listbox');
});

test('every button has a name: its text, or an aria-label', () => {
  const unnamed = [...doc.querySelectorAll('button')].filter(b => {
    const text = [...b.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && !n.classList.contains('ic'))).map(n => n.textContent).join('').trim();
    return !text && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby');
  }).map(b => b.id || b.className);
  expect(unnamed).toEqual([]);
});

test('every image in the page has an alt attribute (empty when it is decorative)', () => {
  const missing = [...doc.querySelectorAll('img')].filter(i => !i.hasAttribute('alt')).map(i => i.id || i.src);
  expect(missing).toEqual([]);
});

test('every form field has a label or an aria-label', () => {
  const unnamed = [...doc.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(f => {
    const wrapped = f.closest('label');
    const forLabel = f.id && doc.querySelector(`label[for="${f.id}"]`);
    return !wrapped && !forLabel && !f.getAttribute('aria-label') && !f.getAttribute('aria-labelledby') && !f.getAttribute('title');
  }).map(f => f.id || f.name || f.className);
  expect(unnamed).toEqual([]);
});

test('motion is switched off for readers who ask for less of it', () => {
  expect(doc.querySelector('link[href$="core/motion.css"]')).not.toBeNull();
  const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'src/core/motion.css'), 'utf8');
  expect(css).toMatch(/prefers-reduced-motion:\s*reduce/);
});

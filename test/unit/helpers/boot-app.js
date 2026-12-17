// boot-app.js — Boots the real app.js against the real index.html and data.json in jsdom (shared by the app-level tests).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data.json'), 'utf8'));

// Every boot adds its own listeners to the shared window/document; remove the previous boot's, so tests don't hear each other.
const added = [];
for (const target of [window, document]) {
  const original = target.addEventListener.bind(target);
  target.addEventListener = (type, fn, opts) => { added.push([target, type, fn, opts]); return original(type, fn, opts); };
}
const removeOldListeners = () => {
  while (added.length) { const [target, type, fn, opts] = added.pop(); target.removeEventListener(type, fn, opts); }
};

/** Loads the page (with the given URL hash) and resolves once it has had time to start up. */
function bootApp(hash = '') {
  removeOldListeners();
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
  window.history.replaceState(null, '', '/jainism/' + hash);
  global.fetch = jest.fn(async () => ({ json: async () => data }));
  Element.prototype.scrollIntoView = jest.fn();
  window.scrollTo = jest.fn();
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
  jest.isolateModules(() => { require('../../../src/app.js'); });
  return new Promise(r => setTimeout(r, 50));
}

module.exports = { bootApp, html, data, ROOT };

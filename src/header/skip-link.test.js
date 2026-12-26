import { initSkipLink } from './skip-link.js';

const page = (mainId = 'b') => {
    document.body.innerHTML = `<button type="button" id="skip-link">Skip</button><header><button id="first">x</button></header>
        <div id="a"></div><div id="b"></div>`;
    document.getElementById(mainId)?.setAttribute('role', 'main');
    initSkipLink();
    return document.getElementById('skip-link');
};

test('activating it moves focus to the screen that is showing', () => {
    const link = page('b');
    link.click();
    expect(document.activeElement).toBe(document.getElementById('b'));
    expect(document.getElementById('b').getAttribute('tabindex')).toBe('-1');
});

test('it follows whichever screen currently has role="main"', () => {
    const link = page('a');
    link.click();
    expect(document.activeElement).toBe(document.getElementById('a'));
});

test('no main screen, or no link on the page, is handled quietly', () => {
    document.body.innerHTML = '<button type="button" id="skip-link">Skip</button>';
    initSkipLink();
    expect(() => document.getElementById('skip-link').click()).not.toThrow();
    document.body.innerHTML = '';
    expect(() => initSkipLink()).not.toThrow();
});

import { byId, isShown, createEl, el } from './dom.js';

afterEach(() => { document.body.innerHTML = ''; });

describe('byId / isShown', () => {
    test('finds an element by id, in the page or in a given document', () => {
        document.body.innerHTML = '<div id="a"></div>';
        expect(byId('a')).toBe(document.getElementById('a'));
        expect(byId('missing')).toBeNull();
        const other = document.implementation.createHTMLDocument('x');
        other.body.innerHTML = '<p id="b"></p>';
        expect(byId('b', other)).toBe(other.getElementById('b'));
    });
    test('isShown is false for a missing element, and follows display', () => {
        document.body.innerHTML = '<div id="a"></div><div id="b" style="display:none"></div>';
        expect(isShown('a')).toBe(true);
        expect(isShown('b')).toBe(false);
        expect(isShown('missing')).toBe(false);
    });
});

describe('el / createEl', () => {
    test('a string is the class name; the rest are children', () => {
        const n = el('button', 'btn primary', 'Save', null, undefined, false, '');
        expect(n.tagName).toBe('BUTTON');
        expect(n.className).toBe('btn primary');
        expect(n.textContent).toBe('Save');
        expect(n.childNodes).toHaveLength(1);
    });
    test('an empty class string adds no class attribute', () => {
        expect(el('div', '').hasAttribute('class')).toBe(false);
    });
    test('no props at all is fine', () => {
        expect(el('span').outerHTML).toBe('<span></span>');
    });
    test('object props: className, text, properties, and attributes for the rest', () => {
        const n = el('input', { className: 'q', id: 'x', type: 'search', hidden: true, 'aria-label': 'Find', 'data-k': '1' });
        expect(n.className).toBe('q');
        expect(n.id).toBe('x');
        expect(n.type).toBe('search');
        expect(n.hidden).toBe(true);
        expect(n.getAttribute('aria-label')).toBe('Find');
        expect(n.dataset.k).toBe('1');
        expect(el('p', { text: 'Hi' }).textContent).toBe('Hi');
    });
    test('children can be nodes', () => {
        const child = el('i');
        expect(el('div', 'w', child, 'tail').innerHTML).toBe('<i></i>tail');
    });
    test('createEl builds in a given document', () => {
        const other = document.implementation.createHTMLDocument('x');
        expect(createEl(other, 'div', 'c').ownerDocument).toBe(other);
    });
});

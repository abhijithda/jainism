// core/dom.js — The small DOM helpers every module used to define for itself (`$`, `isShown`, `el`).
// One copy here, so a fix or a new option lands everywhere at once.

/** The element with this id (in `doc`, default the page), or null. */
export const byId = (id, doc = document) => doc.getElementById(id);

/** True when the element with this id exists and is not display:none. */
export function isShown(id, doc = document) {
    const node = byId(id, doc);
    if (!node) return false;
    const view = doc.defaultView || window;
    return view.getComputedStyle(node).display !== 'none';
}

/**
 * Builds an element.
 *   el('div', 'card')                        a class name
 *   el('button', 'btn', 'Save')              ...and text
 *   el('input', { type: 'text', id: 'q' })   properties, or attributes where the element has no such property
 *   el('p', { className: 'x', text: 'Hi' }, childNode)
 * `props` may be a class-name string or an object (`className`, `text`, anything else is set as a property
 * when the element has it — `type`, `value`, `hidden: true` — and as an attribute otherwise, e.g. `aria-label`).
 * Children can be nodes or strings; null, undefined, false and '' are skipped so callers can pass conditionals.
 */
export function createEl(doc, tag, props, ...children) {
    const node = doc.createElement(tag);
    if (typeof props === 'string') {
        if (props) node.className = props;
    } else if (props) {
        Object.entries(props).forEach(([key, value]) => {
            if (key === 'className') node.className = value;
            else if (key === 'text') node.textContent = value;
            else if (key in node) node[key] = value;
            else node.setAttribute(key, value);
        });
    }
    children.forEach(child => {
        if (child === null || child === undefined || child === false || child === '') return;
        node.append(child);
    });
    return node;
}

/** createEl on the page's own document. */
export const el = (tag, props, ...children) => createEl(document, tag, props, ...children);

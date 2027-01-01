const { ESC_RANK, registerEscLayer, unregisterEscLayer, topEscLayer, isModalOpen, openEscLayers, handleEscape, resetEscLayers } = require('./esc-layers');

const esc = (target = document.body, init = {}) => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
};

// A layer that is open until closed, and records what closed.
function layer(id, rank, log, open = { v: true }) {
    registerEscLayer({ id, rank, isOpen: () => open.v, close: () => { open.v = false; log.push(id); } });
    return open;
}

beforeEach(() => { resetEscLayers(); document.body.innerHTML = ''; });

describe('Esc layers: one press closes one thing', () => {
    test('the lowest rank closes first, then the next, one per press', () => {
        const log = [];
        layer('panel', ESC_RANK.PANEL, log);
        layer('full-screen', ESC_RANK.FULL_SCREEN, log);
        layer('menu', ESC_RANK.MENU, log);
        layer('dialog', ESC_RANK.MODAL, log);
        esc(); expect(log).toEqual(['dialog']);
        esc(); expect(log).toEqual(['dialog', 'menu']);
        esc(); expect(log).toEqual(['dialog', 'menu', 'full-screen']);
        esc(); expect(log).toEqual(['dialog', 'menu', 'full-screen', 'panel']);
    });

    test('the ranks keep the documented order', () => {
        const order = ['MODAL', 'PENDING', 'PANEL_CONFIRM', 'PANEL_BOX', 'PANEL_FOCUSED', 'SEARCH', 'MENU', 'PEEK', 'FULL_SCREEN', 'PANEL'];
        const ranks = order.map(k => ESC_RANK[k]);
        expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
        expect(new Set(ranks).size).toBe(ranks.length);
    });

    test('the press is stopped: nothing else on the page sees it, and the default is prevented', () => {
        const seen = [];
        document.addEventListener('keydown', e => seen.push(['document', e.key]));
        document.body.addEventListener('keydown', e => seen.push(['body', e.key]));
        const log = [];
        layer('menu', ESC_RANK.MENU, log);
        const e = esc();
        expect(log).toEqual(['menu']);
        expect(e.defaultPrevented).toBe(true);
        expect(seen).toEqual([]);
    });

    test('with nothing open the press is left alone (the browser may use it, e.g. to leave real full screen)', () => {
        const seen = [];
        document.addEventListener('keydown', e => seen.push(e.key));
        layer('menu', ESC_RANK.MENU, [], { v: false });
        const e = esc();
        expect(e.defaultPrevented).toBe(false);
        expect(seen).toEqual(['Escape']);
    });

    test('other keys are ignored', () => {
        const log = [];
        layer('menu', ESC_RANK.MENU, log);
        const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        document.body.dispatchEvent(e);
        expect(log).toEqual([]);
        expect(e.defaultPrevented).toBe(false);
    });

    test('an Esc that cancels an input-method composition is not ours', () => {
        const log = [];
        layer('menu', ESC_RANK.MENU, log);
        esc(document.body, { isComposing: true });
        expect(log).toEqual([]);
        const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        Object.defineProperty(e, 'keyCode', { value: 229 });
        document.body.dispatchEvent(e);
        expect(log).toEqual([]);
    });

    test('a rank can depend on where focus is: a panel with focus inside closes before a menu, otherwise after it', () => {
        const log = [];
        const inside = { v: false };
        registerEscLayer({ id: 'panel', rank: () => (inside.v ? ESC_RANK.PANEL_FOCUSED : ESC_RANK.PANEL), isOpen: () => true, close: () => log.push('panel') });
        layer('menu', ESC_RANK.MENU, log);
        inside.v = false;
        esc(); expect(log).toEqual(['menu']);          // focus on the page: the menu first
        inside.v = true;
        layer('menu', ESC_RANK.MENU, log);              // the menu is open again
        esc(); expect(log).toEqual(['menu', 'panel']);  // focus in the panel: the panel first
    });

    test('a tie goes to the layer registered last', () => {
        const log = [];
        layer('first', ESC_RANK.MENU, log);
        layer('second', ESC_RANK.MENU, log);
        esc(); expect(log).toEqual(['second']);
        esc(); expect(log).toEqual(['second', 'first']);
    });

    test('registering an id again replaces it, and the old registration cannot remove the new one', () => {
        const log = [];
        const off = registerEscLayer({ id: 'menu', rank: ESC_RANK.MENU, isOpen: () => true, close: () => log.push('old') });
        registerEscLayer({ id: 'menu', rank: ESC_RANK.MENU, isOpen: () => true, close: () => log.push('new') });
        off();
        esc();
        expect(log).toEqual(['new']);
        unregisterEscLayer('menu');
        expect(esc().defaultPrevented).toBe(false);
    });

    test('a layer whose isOpen throws counts as closed instead of breaking Esc', () => {
        const log = [];
        registerEscLayer({ id: 'broken', rank: ESC_RANK.MODAL, isOpen: () => { throw new Error('boom'); }, close: () => log.push('broken') });
        layer('menu', ESC_RANK.MENU, log);
        esc();
        expect(log).toEqual(['menu']);
    });

    test('isModalOpen is true only while a dialog layer is open', () => {
        const open = layer('dialog', ESC_RANK.MODAL, []);
        layer('menu', ESC_RANK.MENU, []);
        expect(isModalOpen()).toBe(true);
        open.v = false;
        expect(isModalOpen()).toBe(false);
    });

    test('openEscLayers lists what would close, in order; topEscLayer names the next one', () => {
        layer('panel', ESC_RANK.PANEL, []);
        layer('menu', ESC_RANK.MENU, []);
        layer('closed', ESC_RANK.MODAL, [], { v: false });
        expect(openEscLayers()).toEqual(['menu', 'panel']);
        expect(topEscLayer().id).toBe('menu');
    });

    test('handleEscape reports the id it closed, or null', () => {
        layer('menu', ESC_RANK.MENU, []);
        const e = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        expect(handleEscape(e)).toBe('menu');
        expect(handleEscape(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))).toBeNull();
        expect(handleEscape(null)).toBeNull();
    });

    test('layers are shared by a second copy of the module (hot reload, isolated tests)', () => {
        const log = [];
        layer('menu', ESC_RANK.MENU, log);
        let other;
        jest.isolateModules(() => { other = require('./esc-layers'); });
        other.registerEscLayer({ id: 'dialog', rank: ESC_RANK.MODAL, isOpen: () => true, close: () => log.push('dialog (other copy)') });
        esc();
        expect(log).toEqual(['dialog (other copy)']);
        other.unregisterEscLayer('dialog');
        esc();
        expect(log).toEqual(['dialog (other copy)', 'menu']);
    });
});

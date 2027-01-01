// Asking a question through the drawer, with a fake engine: what the reader
// actually sees (not just what rag.js returns).

const fs = require('fs');
const path = require('path');

const mockEngine = { id: 'local', generate: jest.fn(), prepare: jest.fn(async () => {}), available: () => ({ ok: true }) };
let mockOff = false;
jest.mock('./engines/index.js', () => ({ getEngine: () => (mockOff ? null : mockEngine) }));

const { initAi } = require('./ai-panel');
const { saveSettings } = require('../core/settings');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'data.json'), 'utf8'));

const flush = () => new Promise(r => setTimeout(r, 0));
async function ask(question) {
    document.getElementById('ai-input').value = question;
    document.getElementById('ai-send').click();
    for (let i = 0; i < 20 && document.getElementById('ai-send').disabled; i++) await flush();
}
const last = () => [...document.querySelectorAll('.ai-msg--assistant')].pop();

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    saveSettings({ aiEngine: 'local' });
    document.body.innerHTML = '<button id="ai-btn"></button><select id="ai-engine-select"><option value="local"></option></select><span id="ai-engine-note"></span>';
    mockOff = false;
    mockEngine.generate.mockReset();
    initAi({ data, onCite: jest.fn() });
});

test('an answer that cites the book is shown, with the book\u2019s own passages open underneath', async () => {
    mockEngine.generate.mockResolvedValue('The book says this is wrong [A-1.1].');
    await ask('what is the result of worshipping shasana devata as bhagawan');
    expect(last().textContent).toContain('The book says this is wrong');
    expect(last().querySelector('button.ai-cite').textContent).toBe('A-1.1');
    expect(last().querySelector('details.ai-sources').open).toBe(true);
    expect(last().querySelectorAll('.ai-passage').length).toBeGreaterThan(0);
});

test('an uncited answer is never shown: the reader sees the closest passages instead', async () => {
    mockEngine.generate.mockResolvedValue('Abhisheka is a ritual to purify oneself or a deity.');
    await ask('what is the result of worshipping shasana devata as bhagawan');
    expect(last().textContent).not.toMatch(/purify oneself/);
    expect(last().textContent).toMatch(/couldn.t write a reliable summary/);
    expect(last().querySelector('summary').textContent).toBe('Matching passages');
    expect(last().querySelectorAll('.ai-passage').length).toBeGreaterThan(0);
});

test('raw text from the model is not shown while it is being written', async () => {
    let seen = '';
    mockEngine.generate.mockImplementation(async (_m, { onToken }) => {
        onToken('Half of an unchecked answer');
        seen = document.getElementById('ai-messages').textContent;
        return 'Checked [A-1.1].';
    });
    await ask('shasana devata');
    expect(seen).not.toMatch(/unchecked answer/);
    expect(document.getElementById('ai-status').textContent).toBe('');
});

test('"really?" to the on-device model does not produce the same answer again', async () => {
    mockEngine.id = 'local';
    mockEngine.generate.mockResolvedValue('Ok [Q-19.1].');
    await ask('pooja');
    const first = last().textContent;
    await ask('really?');
    expect(mockEngine.generate).toHaveBeenCalledTimes(1);          // not asked again
    expect(last().textContent).not.toBe(first);
    expect(last().textContent).toMatch(/Open one, or ask a more specific question/);
    expect(last().querySelectorAll('.ai-passage').length).toBeGreaterThan(0);
});

test('with the hosted model a follow-up is answered using the conversation', async () => {
    mockEngine.id = 'cloud';
    mockEngine.generate.mockResolvedValue('Ok [Q-19.1].');
    await ask('pooja');
    mockEngine.generate.mockResolvedValue('Still on it [Q-19.1].');
    await ask('really?');
    expect(mockEngine.generate).toHaveBeenCalledTimes(2);
    expect(last().textContent).toContain('Still on it');
    mockEngine.id = 'local';
});

test('"show more" adds further matching passages under the answer', async () => {
    mockEngine.id = 'local';
    mockEngine.generate.mockResolvedValue('See [Q-19.1].');
    await ask('abhisheka');
    const before = last().querySelectorAll('.ai-passage').length;
    const btn = last().querySelector('button.ai-more');
    expect(btn.textContent).toMatch(/Show \d+ more matching passage/);
    btn.click();
    expect(last().querySelectorAll('.ai-passage').length).toBeGreaterThan(before);
    expect(last().querySelector('button.ai-more')).toBeNull();
});

test('an empty answer from the model shows the matching passages, not an error', async () => {
    mockEngine.id = 'cloud';
    mockEngine.generate.mockResolvedValue('');
    await ask('what is the result of worshipping shasana devata as bhagawan');
    expect(last().classList.contains('ai-msg--error')).toBe(false);
    expect(last().textContent).toMatch(/couldn.t write a reliable summary/);
    expect(last().querySelector('summary').textContent).toBe('Matching passages');
    expect(last().querySelectorAll('.ai-passage').length).toBeGreaterThan(0);
    mockEngine.id = 'local';
});

test('with AI off, a question is still shown and the reader is told why nothing answers', async () => {
    mockOff = true;
    await ask('abhisheka');
    const msgs = [...document.querySelectorAll('.ai-msg')].map(m => m.textContent);
    expect(msgs[0]).toBe('abhisheka');                                   // the reader's own words stay visible
    expect(msgs[1]).toMatch(/turned off/);
    expect(msgs[1]).toMatch(/Settings/);
    expect(mockEngine.generate).not.toHaveBeenCalled();
    expect(document.getElementById('ai-send').disabled).toBe(false);     // and they can try again
});

test('an engine that cannot be used (Cloud with no address) is not called: the reader is told why', async () => {
    const real = mockEngine.available;
    mockEngine.available = () => ({ ok: false, reason: 'Cloud AI isn\u2019t set up for this site yet.' });
    await ask('tell me about rani vishalakshi');
    const msgs = [...document.querySelectorAll('.ai-msg')];
    expect(msgs[0].textContent).toBe('tell me about rani vishalakshi');
    expect(msgs[1].textContent).toMatch(/isn.t set up/);
    expect(msgs[1].classList.contains('ai-msg--error')).toBe(true);
    expect(mockEngine.generate).not.toHaveBeenCalled();
    expect(document.getElementById('ai-send').disabled).toBe(false);
    mockEngine.available = real;
});

test('after an answer the panel shows its beginning, not its end (a long answer is read from the top)', async () => {
    const list = document.getElementById('ai-messages');
    let top = 0;
    Object.defineProperty(list, 'scrollTop', { get: () => top, set: v => { top = v; }, configurable: true });
    const rect = t => ({ top: t, bottom: t, left: 0, right: 0, width: 0, height: 0 });
    const spy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
        if (this === list) return rect(100);
        if (this.classList?.contains('ai-msg--assistant')) return rect(900);   // the answer starts 800px below the top of the list
        return rect(0);
    });
    mockEngine.generate.mockResolvedValue('The book says this is wrong [A-1.1].');
    await ask('what is the result of worshipping shasana devata as bhagawan');
    spy.mockRestore();
    expect(top).toBe(792);     // 800px down, less a little air: the answer's first line is at the top
});

const { loadAnswers, saveAnswers, recordTry, clearText, hasText, keepAnswers, setKeepAnswers, MAX_TRIES, MAX_QUESTIONS, MAX_TEXT } = require('./study-answers.js');

const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const meta = { kind: 'compare', title: 'Deva vs Loka', desc: { type: 'compare', a: 'x', b: 'y' } };
const t = (n, status = 'got', text = `answer ${n}`) => ({ at: n, text, status });

test('a try is recorded under its question, and a second try is kept beside the first', () => {
    let map = recordTry({}, 'q1', meta, t(1, 'again'));
    map = recordTry(map, 'q1', meta, t(2, 'got'));
    expect(map.q1.tries.map(x => [x.at, x.status])).toEqual([[1, 'again'], [2, 'got']]);
    expect(map.q1.title).toBe('Deva vs Loka');
    expect(map.q1.desc).toEqual(meta.desc);
});

test('the question moves to the end each time (most recent last), and only the latest tries are kept', () => {
    let map = recordTry({}, 'a', meta, t(1));
    map = recordTry(map, 'b', meta, t(2));
    map = recordTry(map, 'a', meta, t(3));
    expect(Object.keys(map)).toEqual(['b', 'a']);
    for (let i = 4; i < 4 + MAX_TRIES + 2; i++) map = recordTry(map, 'a', meta, t(i));
    expect(map.a.tries).toHaveLength(MAX_TRIES);
    expect(map.a.tries.at(-1).at).toBe(3 + MAX_TRIES + 2);
});

test('saving keeps the most recent questions only; a long answer is cut', () => {
    const storage = mem();
    let map = {};
    for (let i = 0; i < MAX_QUESTIONS + 5; i++) map = recordTry(map, `q${i}`, meta, t(i, 'got', 'x'.repeat(MAX_TEXT + 50)));
    saveAnswers(map, storage);
    const back = loadAnswers(storage);
    expect(Object.keys(back)).toHaveLength(MAX_QUESTIONS);
    expect(back[`q${MAX_QUESTIONS + 4}`]).toBeDefined();
    expect(back.q0).toBeUndefined();
    expect(back[`q${MAX_QUESTIONS + 4}`].tries[0].text).toHaveLength(MAX_TEXT);
});

test('unreadable or malformed saved data is dropped, never thrown', () => {
    const storage = mem();
    storage.setItem('studyAnswers', '{not json');
    expect(loadAnswers(storage)).toEqual({});
    storage.setItem('studyAnswers', JSON.stringify({ ok: { kind: 'ai', title: 'Q?', focus: 'N-2.3', tries: [t(1), { at: 'x', status: 'got' }, { at: 2, status: 'maybe' }] }, bad1: { kind: 'zzz', title: 'x', tries: [] }, bad2: 5, bad3: { kind: 'ai', tries: [] } }));
    const back = loadAnswers(storage);
    expect(Object.keys(back)).toEqual(['ok']);
    expect(back.ok.tries).toHaveLength(1);
    expect(back.ok.focus).toBe('N-2.3');
});

test('deleting answers removes the typed text but keeps each try\u2019s date and status', () => {
    const map = recordTry(recordTry({}, 'q1', meta, t(1, 'again')), 'q1', meta, t(2, 'got'));
    expect(hasText(map.q1)).toBe(true);
    const cleared = clearText(map, 'q1');
    expect(hasText(cleared.q1)).toBe(false);
    expect(cleared.q1.tries.map(x => x.status)).toEqual(['again', 'got']);
    expect(map.q1.tries[0].text).toBe('answer 1');   // the original is not changed
});

test('a try with a bad status or an unknown kind is ignored', () => {
    expect(recordTry({}, 'q', meta, { at: 1, text: 'x', status: 'maybe' })).toEqual({});
    expect(recordTry({}, 'q', { kind: 'nope', title: 't' }, t(1))).toEqual({});
});

test('keeping typed answers is on by default and can be switched off', () => {
    const storage = mem();
    expect(keepAnswers(storage)).toBe(true);
    setKeepAnswers(storage, false);
    expect(keepAnswers(storage)).toBe(false);
    setKeepAnswers(storage, true);
    expect(keepAnswers(storage)).toBe(true);
});

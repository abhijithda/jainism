const { loadAnswers, saveAnswers, recordTry, clearText, mergeAnswers, cleanEntry, capAnswers, hasText, MAX_TRIES, MAX_QUESTIONS, MAX_TEXT, MAX_TOTAL_TEXT } = require('./study-answers.js');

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
    for (let i = 0; i < MAX_QUESTIONS + 5; i++) map = recordTry(map, `q${i}`, meta, t(i, 'got', i === MAX_QUESTIONS + 4 ? 'x'.repeat(MAX_TEXT + 50) : 'x'));
    saveAnswers(map, storage);
    const back = loadAnswers(storage);
    expect(Object.keys(back)).toHaveLength(MAX_QUESTIONS);
    expect(back[`q${MAX_QUESTIONS + 4}`]).toBeDefined();
    expect(back.q0).toBeUndefined();
    expect(back[`q${MAX_QUESTIONS + 4}`].tries[0].text).toHaveLength(MAX_TEXT);
});

test('all the typed text together is capped: the oldest questions go first, the newest always stays', () => {
    let map = {};
    const perQuestion = MAX_TEXT * 2;                              // two long tries per question
    const n = Math.ceil(MAX_TOTAL_TEXT / perQuestion) + 10;
    for (let i = 0; i < n; i++) {
        map = recordTry(map, `q${i}`, meta, t(i * 2, 'got', 'a'.repeat(MAX_TEXT)));
        map = recordTry(map, `q${i}`, meta, t(i * 2 + 1, 'got', 'b'.repeat(MAX_TEXT)));
    }
    const capped = capAnswers(map);
    const total = Object.values(capped).reduce((sum, e) => sum + e.tries.reduce((x, y) => x + y.text.length, 0), 0);
    expect(total).toBeLessThanOrEqual(MAX_TOTAL_TEXT);
    expect(capped[`q${n - 1}`]).toBeDefined();
    expect(capped.q0).toBeUndefined();
    expect(Object.keys(capped).length).toBeGreaterThan(5);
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


test('two tries of one question never share a time, even when recorded in the same millisecond', () => {
    let map = recordTry({}, 'q1', meta, t(100, 'got', 'first'));
    map = recordTry(map, 'q1', meta, t(100, 'got', 'second'));          // same clock reading
    map = recordTry(map, 'q1', meta, t(50, 'got', 'third'));            // a clock that went back
    expect(map.q1.tries.map(x => x.at)).toEqual([100, 101, 102]);
    expect(map.q1.tries.map(x => x.text)).toEqual(['first', 'second', 'third']);
});

test('deleting answers remembers when, and a new try after that keeps its text', () => {
    let map = recordTry({}, 'q1', meta, t(1, 'got', 'old answer'));
    map = clearText(map, 'q1', 100);
    expect(map.q1.cleared).toBe(100);
    map = recordTry(map, 'q1', meta, t(200, 'got', 'new answer'));
    expect(map.q1.cleared).toBe(100);                               // still remembered
    expect(map.q1.tries.map(x => x.text)).toEqual(['', 'new answer']);
});

test('cleanEntry keeps a good `cleared` time and drops a bad one', () => {
    const base = { kind: 'ai', title: 'Q?', focus: 'N-2.3', tries: [t(1)] };
    expect(cleanEntry({ ...base, cleared: 50 }).cleared).toBe(50);
    expect(cleanEntry({ ...base, cleared: 'soon' }).cleared).toBeUndefined();
    expect(cleanEntry({ ...base, cleared: -5 }).cleared).toBeUndefined();
    expect(cleanEntry({ kind: 'nope', title: 'x', tries: [] })).toBeNull();
});

describe('mergeAnswers (two devices)', () => {
    const phone = recordTry(recordTry({}, 'q1', meta, t(1, 'again', 'phone answer')), 'q2', meta, t(5, 'got', 'only on the phone'));
    const laptop = recordTry(recordTry({}, 'q1', meta, t(3, 'got', 'laptop answer')), 'q3', meta, t(4, 'again', 'only on the laptop'));

    test('every try from both sides is kept, in time order; questions from either side appear', () => {
        const m = mergeAnswers(phone, laptop);
        expect(m.q1.tries.map(x => [x.at, x.text])).toEqual([[1, 'phone answer'], [3, 'laptop answer']]);
        expect(Object.keys(m).sort()).toEqual(['q1', 'q2', 'q3']);
    });

    test('merge(a, b) equals merge(b, a), and merging again changes nothing', () => {
        expect(JSON.stringify(mergeAnswers(phone, laptop))).toBe(JSON.stringify(mergeAnswers(laptop, phone)));
        const once = mergeAnswers(phone, laptop);
        expect(JSON.stringify(mergeAnswers(once, laptop))).toBe(JSON.stringify(once));
        expect(JSON.stringify(mergeAnswers(once, once))).toBe(JSON.stringify(once));
    });

    test('questions are ordered by their latest try, oldest first, so the caps mean the same on both devices', () => {
        expect(Object.keys(mergeAnswers(phone, laptop))).toEqual(['q1', 'q3', 'q2']);
    });

    test('the same try on both sides is one try; the text that exists wins and "review later" beats "got it"', () => {
        const a = recordTry({}, 'q', meta, { at: 7, text: 'my answer', status: 'got' });
        const b = recordTry({}, 'q', meta, { at: 7, text: '', status: 'again' });
        expect(mergeAnswers(a, b).q.tries).toEqual([{ at: 7, text: 'my answer', status: 'again' }]);
        expect(mergeAnswers(b, a).q.tries).toEqual([{ at: 7, text: 'my answer', status: 'again' }]);
    });

    test('a deletion on one device removes the older typed text everywhere, but not an answer typed after it', () => {
        const typed = recordTry(recordTry({}, 'q', meta, t(10, 'got', 'first')), 'q', meta, t(20, 'got', 'second'));
        const deletedHere = clearText(typed, 'q', 25);                  // deleted at 25
        const typedElsewhere = recordTry(typed, 'q', meta, t(30, 'got', 'typed after the deletion'));
        const m = mergeAnswers(deletedHere, typedElsewhere);
        expect(m.q.tries.map(x => x.text)).toEqual(['', '', 'typed after the deletion']);
        expect(m.q.cleared).toBe(25);
        expect(JSON.stringify(mergeAnswers(typedElsewhere, deletedHere))).toBe(JSON.stringify(m));
    });

    test('only the most recent tries are kept, and the question is named by the side answered last', () => {
        const old = {}; let a = old;
        for (let i = 1; i <= MAX_TRIES; i++) a = recordTry(a, 'q', { ...meta, title: 'old title' }, t(i));
        const b = recordTry({}, 'q', { ...meta, title: 'new title' }, t(100));
        const m = mergeAnswers(a, b);
        expect(m.q.tries).toHaveLength(MAX_TRIES);
        expect(m.q.tries.at(-1).at).toBe(100);
        expect(m.q.title).toBe('new title');
    });

    test('merging with nothing returns the other side', () => {
        expect(JSON.stringify(mergeAnswers(phone, {}))).toBe(JSON.stringify(mergeAnswers(phone, phone)));
        expect(mergeAnswers(undefined, undefined)).toEqual({});
    });
});

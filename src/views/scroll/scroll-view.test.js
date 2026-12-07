const {
    jumpToReference,
    goBackToMessage,
    filterScroll,
    renderScrollView,
} = require('./scroll-view');

// jsdom doesn't implement scrollIntoView.
Element.prototype.scrollIntoView = jest.fn();
window.scrollTo = jest.fn();

function baseBlock(overrides = {}) {
    return {
        id: 'a_999_b_1',
        type: 'answer',
        content: { kn: [], en: [] },
        images: [],
        videos: [],
        ...overrides,
    };
}

beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="scroll-container"></div><span id="read-progress"></span><button id="back-to-message" style="display:none"></button>';
    // backStack is module-private and only reset as a side effect of
    // renderScrollView — reset it explicitly so jumpToReference/
    // goBackToMessage tests don't leak state into each other.
    renderScrollView([], document.getElementById('scroll-container'));
});

describe('jumpToReference / goBackToMessage', () => {
    test('jumping to a missing target is a no-op', () => {
        expect(() => jumpToReference('nope')).not.toThrow();
        expect(document.getElementById('back-to-message').style.display).toBe('none');
    });

    test('jumping to an existing target shows Back and scrolls to it', () => {
        document.body.insertAdjacentHTML('beforeend', '<div id="q_001_b_1"></div>');
        jumpToReference('q_001_b_1');

        expect(document.getElementById('back-to-message').style.display).toBe('block');
        expect(document.getElementById('q_001_b_1').classList.contains('jump-highlight')).toBe(true);
    });

    test('going back hides Back to Message once the stack is empty', () => {
        document.body.insertAdjacentHTML('beforeend', '<div id="q_001_b_1"></div>');
        jumpToReference('q_001_b_1');
        goBackToMessage();
        expect(document.getElementById('back-to-message').style.display).toBe('none');
    });
});

describe('filterScroll', () => {
    test('hides cards whose text does not match the query, case-insensitively', () => {
        document.getElementById('scroll-container').innerHTML =
            '<div class="card">Abhisheka details</div><div class="card">Daana giving</div>';

        filterScroll('daana');

        const cards = document.querySelectorAll('#scroll-container .card');
        expect(cards[0].style.display).toBe('none');
        expect(cards[1].style.display).toBe('');
    });

    test('an empty query shows every card', () => {
        document.getElementById('scroll-container').innerHTML =
            '<div class="card">A</div><div class="card">B</div>';
        filterScroll('');
        document.querySelectorAll('#scroll-container .card').forEach(c => {
            expect(c.style.display).toBe('');
        });
    });
});

describe('renderScrollView', () => {
    let container;
    beforeEach(() => { container = document.getElementById('scroll-container'); });

    test('renders one card per item, id set to the item id', () => {
        const data = [
            { id: 'q_001', type: 'question', references: null, blocks: [baseBlock({ id: 'q_001_b_1', content: { kn: ['ಪ್ರಶ್ನೆ'], en: ['Question'] } })] },
        ];
        renderScrollView(data, container);
        expect(document.getElementById('q_001')).not.toBeNull();
        expect(document.querySelectorAll('#scroll-container .card').length).toBe(1);
    });

    test.each([
        ['kn', true, false],
        ['en', false, true],
        ['all', true, true],
    ])('lang="%s" shows kn=%s / en=%s', (lang, showsKn, showsEn) => {
        const data = [
            { id: 'q_001', type: 'question', references: null, blocks: [baseBlock({ id: 'q_001_b_1', content: { kn: ['ಪ್ರಶ್ನೆ'], en: ['Question'] } })] },
        ];
        renderScrollView(data, container, lang);
        const row = document.getElementById('q_001_b_1');
        expect(row.querySelector('.col-kn') !== null).toBe(showsKn);
        expect(row.querySelector('.col-en') !== null).toBe(showsEn);
    });

    test('renders a reply-excerpt for items with references, resolving to the source block text', () => {
        const referenced = { id: 'q_010', type: 'question', references: null, blocks: [baseBlock({ id: 'q_010_b_1', content: { kn: ['ಪ್ರ'], en: ['Q text'] } })] };
        const followUp = { id: 'a_010', type: 'answer', references: ['q_010_b_1'], blocks: [baseBlock({ id: 'a_010_b_1', content: { kn: ['ಉ'], en: ['A text'] } })] };
        renderScrollView([referenced, followUp], container, 'all');

        const excerpt = document.getElementById('a_010').querySelector('.reply-excerpt.multi-block');
        expect(excerpt).not.toBeNull();
        expect(excerpt.textContent).toContain('Q text');
    });

    test('marks a row read and updates the progress counter when the read-tick is clicked', () => {
        const data = [{ id: 'q_020', type: 'question', references: null, blocks: [baseBlock({ id: 'q_020_b_1', content: { kn: ['ಪ'], en: ['Text'] } })] }];
        renderScrollView(data, container, 'all');

        document.getElementById('q_020_b_1').querySelector('.read-tick').click();

        expect(document.getElementById('q_020_b_1').classList.contains('read')).toBe(true);
        expect(document.getElementById('read-progress').textContent).toBe('✓ 1/1 read');
    });

    test('a block with no text content is marked media-only', () => {
        const data = [{ id: 'i_001', type: 'images', references: null, blocks: [baseBlock({ id: 'i_001_b_1', content: { kn: [], en: [] }, images: [{ src: 'x.jpg', caption: {} }] })] }];
        renderScrollView(data, container, 'all');
        expect(document.getElementById('i_001_b_1').classList.contains('media-only')).toBe(true);
    });

    // A standalone image has nothing to "read" (per read-tracking.js's
    // isBlockTrackable) — no tick, and it shouldn't inflate the denominator
    // of the read-progress counter either.
    test('a standalone image block (no text, no video) gets no read-tick and is excluded from the progress count', () => {
        const data = [{ id: 'i_002', type: 'images', references: null, blocks: [baseBlock({ id: 'i_002_b_1', content: { kn: [], en: [] }, images: [{ src: 'x.jpg', caption: {} }] })] }];
        renderScrollView(data, container, 'all');

        expect(document.getElementById('i_002_b_1').querySelector('.read-tick')).toBeNull();
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/0 read');
    });

    // A video can run long, so watching it is worth tracking even with no
    // accompanying text — unlike a plain standalone image.
    test('a video-only block (no text) still gets a read-tick and counts toward progress', () => {
        const data = [{ id: 'v_001', type: 'answer', references: null, blocks: [baseBlock({ id: 'v_001_b_1', content: { kn: [], en: [] }, videos: [{ url: 'https://www.youtube.com/watch?v=abc12345678' }] })] }];
        renderScrollView(data, container, 'all');

        const tick = document.getElementById('v_001_b_1').querySelector('.read-tick');
        expect(tick).not.toBeNull();
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/1 read');

        tick.click();
        expect(document.getElementById('v_001_b_1').classList.contains('read')).toBe(true);
        expect(document.getElementById('read-progress').textContent).toBe('✓ 1/1 read');
    });

    // A mix of trackable and non-trackable blocks in one render: the
    // progress denominator should count only the trackable ones.
    test('progress total only counts trackable blocks when standalone images are mixed in', () => {
        const data = [{
            id: 'mix_001', type: 'answer', references: null,
            blocks: [
                baseBlock({ id: 'mix_001_b_1', content: { kn: ['ಪ'], en: ['Text'] } }), // trackable (text)
                baseBlock({ id: 'mix_001_b_2', type: 'images', content: { kn: [], en: [] }, images: [{ src: 'x.jpg', caption: {} }] }), // not trackable
            ],
        }];
        renderScrollView(data, container, 'all');
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/1 read');
    });

    test('re-rendering clears the container instead of appending to previous content', () => {
        const data = [{ id: 'q_030', type: 'question', references: null, blocks: [baseBlock({ id: 'q_030_b_1' })] }];
        renderScrollView(data, container, 'all');
        renderScrollView(data, container, 'all');
        expect(document.querySelectorAll('#scroll-container .card').length).toBe(1);
    });

    test('an insert item (cover/divider) renders as an image + text card, not through the normal block loop', () => {
        const data = [{
            id: 'ins_001', type: 'insert',
            blocks: [{ id: 'ins_001_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀರ್ಷಿಕೆ'], en: ['Title'] } }],
        }];
        renderScrollView(data, container, 'all');

        const card = document.getElementById('ins_001_b_1'); // block id, not item id — see jumpToReference note
        expect(card.classList.contains('title-style')).toBe(true);
        expect(card.querySelector('.title-style-image').src).toContain('assets/images/x.jpg');
        expect(card.querySelector('.title-style-text-line.lang-kn').textContent).toBe('ಶೀರ್ಷಿಕೆ');
        expect(card.querySelector('.title-style-text-line.lang-en').textContent).toBe('Title');
        // An insert's block has no text/video by isBlockTrackable's rule, so it must not count toward read progress.
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/0 read');
    });

    test('a title-style insert\'s image uses the same media-only image markup as any other photo, so core/media.css sizes it identically', () => {
        const data = [{
            id: 'ins_010', type: 'insert',
            blocks: [{ id: 'ins_010_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }],
        }];
        renderScrollView(data, container, 'all');
        const img = document.querySelector('#ins_010_b_1 .block-row.media-only .col-media.has-images .image-card img');
        expect(img).not.toBeNull();
        expect(img.src).toContain('assets/images/x.jpg');
    });

    test('an insert with an image + per-image caption but no content (a plain standalone photo) falls through to the normal per-block row — not the big centered title-style card', () => {
        const data = [{
            id: 'ins_002', type: 'insert',
            blocks: [{ id: 'ins_002_b_1', type: 'images', images: [{ src: 'x.jpg', caption: { kn: 'ಶೀ', en: 'Caption' } }] }],
        }];
        renderScrollView(data, container, 'all');

        const row = document.getElementById('ins_002_b_1');
        expect(row).not.toBeNull();
        expect(row.classList.contains('block-row')).toBe(true);
        expect(row.classList.contains('title-style')).toBe(false);
        expect(row.querySelector('.block-id')).not.toBeNull(); // left-aligned id, same as any other block row
        const card = row.querySelector('.image-card');
        expect(card.querySelector('img').src).toContain('assets/images/x.jpg');
        // Each language on its own line, never joined with "/".
        expect(card.querySelector('.image-caption.lang-kn').textContent).toBe('ಶೀ');
        expect(card.querySelector('.image-caption.lang-en').textContent).toBe('Caption');
    });

    test('hideId: true suppresses the DOM id and the id badge, so it cannot be jumped to by reference — but the content itself still renders, same as any other insert', () => {
        const data = [{
            id: 'ins_002', type: 'insert', hideId: true,
            blocks: [{ id: 'ins_002_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }],
        }];
        renderScrollView(data, container, 'all');
        expect(document.getElementById('ins_002_b_1')).toBeNull();
        expect(document.getElementById('ins_002')).toBeNull();

        const card = document.querySelector('#scroll-container .card');
        expect(card).not.toBeNull();
        expect(card.querySelector('.block-id')).toBeNull();
        expect(card.querySelector('.title-style-image').src).toContain('assets/images/x.jpg');
        expect(card.querySelector('.title-style-text-line.lang-en').textContent).toBe('Title');
    });

    test.each([
        ['kn', true, false],
        ['en', false, true],
        ['all', true, true],
    ])('insert text respects the active-language filter: lang="%s" shows kn=%s / en=%s', (lang, showsKn, showsEn) => {
        const data = [{
            id: 'ins_003', type: 'insert',
            blocks: [{ id: 'ins_003_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀರ್ಷಿಕೆ'], en: ['Title'] } }],
        }];
        renderScrollView(data, container, lang);
        const card = document.getElementById('ins_003_b_1');
        expect(card.querySelector('.title-style-text-line.lang-kn') !== null).toBe(showsKn);
        expect(card.querySelector('.title-style-text-line.lang-en') !== null).toBe(showsEn);
    });

    test('an insert with neither image nor content still renders — a blank card, same as book view\'s blank page', () => {
        const data = [
            { id: 'ins_004', type: 'insert', blocks: [{ id: 'ins_004_b_1', type: 'images' }] },
            { id: 'q_040', type: 'question', references: null, blocks: [baseBlock({ id: 'q_040_b_1' })] },
        ];
        renderScrollView(data, container, 'all');
        const card = document.getElementById('ins_004_b_1');
        expect(card).not.toBeNull();
        expect(card.classList.contains('insert-blank')).toBe(true);
        expect(card.querySelector('img')).toBeNull();
        expect(document.querySelectorAll('#scroll-container .card').length).toBe(2);
    });
});

describe('renderScrollView against the real test/data.json fixture', () => {
    const fixtureData = require('../../../test/data.json');

    test('renders without throwing and resolves a_001\'s reference to q_001', () => {
        const container = document.getElementById('scroll-container');
        expect(() => renderScrollView(fixtureData, container, 'all')).not.toThrow();
        expect(document.getElementById('a_001').querySelector('.reply-excerpt')).not.toBeNull();
    });
});

describe('renderScrollView for a share link (partial data + opts.indexData)', () => {
    const full = () => [
        { id: 'qa1', num: 3, type: 'question', blocks: [
            { id: 'qb1', num: 1, type: 'paragraph', content: { kn: [], en: ['Why do we do pooja?'] } }] },
        { id: 'aa1', type: 'answer', references: ['qa1'], blocks: [
            { id: 'ab1', num: 1, type: 'paragraph', content: { kn: [], en: ['First answer'] } },
            { id: 'ab2', num: 2, type: 'paragraph', content: { kn: [], en: ['Second answer'] } }] },
    ];

    test('shows only the shared block, with its A-3.2 label and its question as the excerpt', () => {
        const data = full();
        const shared = [{ ...data[1], blocks: [data[1].blocks[1]] }];
        const container = document.getElementById('scroll-container');
        renderScrollView(shared, container, 'en', { indexData: data });
        expect(container.querySelectorAll('.card')).toHaveLength(1);
        expect(container.textContent).toContain('Second answer');
        expect(container.textContent).not.toContain('First answer');
        // (jsdom has no innerText layout; the view sets innerText, so read it back the same way)
        expect(container.querySelector('.card > .block-row .block-id').innerText).toBe('A-3.2');
        expect(container.querySelector('.reply-excerpt').textContent).toContain('Why do we do pooja?');
        expect(container.querySelector('.reply-excerpt .block-id').innerText).toBe('Q-3.1');
    });

    test('every normal card gets a whole-item share icon and every block a block share icon', () => {
        const data = full();
        const container = document.getElementById('scroll-container');
        renderScrollView(data, container, 'en');
        expect(container.querySelectorAll('.card > .share-btn.share-item')).toHaveLength(2);
        expect(container.querySelectorAll('.card > .block-row .share-btn')).toHaveLength(3);
    });
});

describe('renderScrollView: the chosen languages (up to two of three)', () => {
    let container;
    beforeEach(() => { container = document.getElementById('scroll-container'); });

    const three = () => [{
        id: 'q_001', type: 'question', references: null,
        blocks: [baseBlock({ id: 'q_001_b_1', content: { kn: ['ಪ್ರಶ್ನೆ'], en: ['Question'], hi: ['प्रश्न'] } })],
    }];

    test.each([
        [['kn', 'en'], true, true, false],
        [['kn', 'hi'], true, false, true],
        [['en', 'hi'], false, true, true],
        [['hi'], false, false, true],
    ])('langs %j shows kn=%s en=%s hi=%s (not "all of them")', (langs, kn, en, hi) => {
        renderScrollView(three(), container, langs);
        const row = document.getElementById('q_001_b_1');
        expect(row.querySelector('.col-kn') !== null).toBe(kn);
        expect(row.querySelector('.col-en') !== null).toBe(en);
        expect(row.querySelector('.col-hi') !== null).toBe(hi);
    });

    test('the Hindi column holds the Hindi text', () => {
        renderScrollView(three(), container, ['kn', 'hi']);
        expect(document.querySelector('#q_001_b_1 .col-hi').textContent).toBe('प्रश्न');
    });

    test('image captions follow the chosen languages, one line each', () => {
        const data = [{
            id: 'ins_002', type: 'insert',
            blocks: [{ id: 'ins_002_b_1', type: 'images', images: [{ src: 'x.jpg', caption: { kn: 'ಶೀ', en: 'Caption', hi: 'शीर्षक' } }] }],
        }];
        renderScrollView(data, container, ['kn', 'hi']);
        const card = document.querySelector('#ins_002_b_1 .image-card');
        expect(card.querySelector('.image-caption.lang-kn').textContent).toBe('ಶೀ');
        expect(card.querySelector('.image-caption.lang-hi').textContent).toBe('शीर्षक');
        expect(card.querySelector('.image-caption.lang-en')).toBeNull();
        expect(card.querySelector('img').alt).toBe('ಶೀ');
    });

    test('a block with text only in a language that is not chosen counts as media-only', () => {
        const data = [{
            id: 'a_001', type: 'answer', references: null,
            blocks: [baseBlock({ id: 'a_001_b_1', content: { kn: [], en: [], hi: ['केवल हिन्दी'] }, videos: [{ url: 'https://youtu.be/abc' }] })],
        }];
        renderScrollView(data, container, ['kn', 'en']);
        expect(document.getElementById('a_001_b_1').classList.contains('media-only')).toBe(true);
    });
});

describe('title-style text pages — dash between languages', () => {
    const container = () => document.getElementById('scroll-container');
    const textOnly = { id: 'ins_020', type: 'insert', hideId: true, blocks: [{ id: 'ins_020_b_1', type: 'shloka', content: { kn: ['ಒಂದು'], en: ['One'] } }] };

    test('a page without a picture gets a short dash between its two languages, and the dash frame above and below', () => {
        renderScrollView([textOnly], container(), 'all');
        const wrap = document.querySelector('.title-style-text-wrap');
        expect(wrap.querySelectorAll('.title-style-lang-sep').length).toBe(1);
        expect(wrap.querySelectorAll('.title-style-text-rule').length).toBe(3);
    });

    test('the cover (a picture plus text) keeps its look: no dash between languages', () => {
        const cover = { id: 'ins_021', type: 'insert', hideId: true, blocks: [{ id: 'ins_021_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }] };
        renderScrollView([cover], container(), 'all');
        expect(document.querySelector('.title-style-lang-sep')).toBeNull();
        expect(document.querySelectorAll('.title-style-text-rule').length).toBe(2);
    });
});

describe('filterScroll — letters with a dot under them', () => {
    test('typing "namo" keeps a card that spells it "Ṇamo"', () => {
        const data = [{ id: 'q_040', type: 'question', references: null, blocks: [baseBlock({ id: 'q_040_b_1', type: 'mantra', content: { kn: [], en: ['Ṇamo Arihantaaṇam'] } })] },
                      { id: 'q_041', type: 'question', references: null, blocks: [baseBlock({ id: 'q_041_b_1', content: { kn: [], en: ['Something else'] } })] }];
        renderScrollView(data, document.getElementById('scroll-container'), 'all');
        filterScroll('namo');
        expect(document.getElementById('q_040').style.display).toBe('');
        expect(document.getElementById('q_041').style.display).toBe('none');
    });
});


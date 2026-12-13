const {
    initBookView,
    renderCurrentSpread,
    goToPrevSpread,
    goToNextSpread,
    jumpToPage,
    jumpToBlock,
    onBookLangChange,
    fitTextInserts,
    MIN_TEXT_SCALE,
} = require('./book-view');

// jsdom does not compute real layout — clientWidth/scrollWidth are always 0
// unless stubbed. The pagination math in book-view.js depends entirely on
// these two numbers, so tests that exercise navigation define them explicitly.
function mockSpreadLayout({ spreadWidth = 800, columnsScrollWidth = 800 } = {}) {
    const spread = document.getElementById('book-spread');
    const columns = document.getElementById('book-columns');
    Object.defineProperty(spread, 'clientWidth', { value: spreadWidth, configurable: true });
    Object.defineProperty(columns, 'scrollWidth', { value: columnsScrollWidth, configurable: true });
}

function baseBlock(overrides = {}) {
    return {
        id: 'a_999_b_1',
        type: 'paragraph',
        content: { kn: [], en: [] },
        tags: [],
        videos: [],
        images: [],
        ...overrides,
    };
}

beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="book-container"></div><span id="read-progress"></span>';
});

describe('initBookView: rendering', () => {
    test('renders one book-card per block, id-prefixed with "book-"', () => {
        const data = [{
            id: 'a_001',
            type: 'answer',
            references: null,
            blocks: [
                baseBlock({ id: 'a_001_b_1', content: { kn: ['ಒಂದು'], en: ['One'] } }),
                baseBlock({ id: 'a_001_b_2', content: { kn: ['ಎರಡು'], en: ['Two'] } }),
            ],
        }];

        initBookView(data, ['kn', 'en']);

        expect(document.getElementById('book-a_001_b_1')).not.toBeNull();
        expect(document.getElementById('book-a_001_b_2')).not.toBeNull();
        expect(document.querySelectorAll('#book-columns .book-card').length).toBe(2);
    });

    test('a standalone "images" item renders as a single centered standalone-image card', () => {
        const data = [{
            id: 'i_001',
            type: 'insert',
            references: null,
            blocks: [baseBlock({
                id: 'i_001_b_1',
                type: 'images',
                images: [{ src: 'test.jpg', caption: { en: 'Caption EN', kn: 'ಶೀರ್ಷಿಕೆ' } }],
            })],
        }];

        initBookView(data, ['kn', 'en']);

        const card = document.getElementById('book-i_001');
        expect(card).not.toBeNull();
        expect(card.classList.contains('standalone-image')).toBe(true);
        expect(document.querySelectorAll('#book-columns .book-card').length).toBe(1);
    });

    test('an insert with no image and no content renders an empty blank-page card, not nothing', () => {
        const data = [{
            id: 'i_002',
            type: 'insert',
            references: null,
            blocks: [baseBlock({ id: 'i_002_b_1', type: 'images', images: [] })],
        }];

        expect(() => initBookView(data, ['kn', 'en'])).not.toThrow();
        const card = document.getElementById('book-i_002');
        expect(card).not.toBeNull();
        expect(card.classList.contains('standalone-image')).toBe(true);
        expect(card.querySelector('.book-image-wrap')).toBeNull();
        expect(document.querySelectorAll('#book-columns .book-card').length).toBe(1);
    });

    test('standalone image caption renders once per active language that has text, skips languages without one', () => {
        const data = [{
            id: 'i_003',
            type: 'insert',
            references: null,
            blocks: [baseBlock({
                id: 'i_003_b_1',
                type: 'images',
                images: [{ src: 'test.jpg', caption: { kn: 'ಕನ್ನಡ ಶೀರ್ಷಿಕೆ' } }], // en missing
            })],
        }];

        initBookView(data, ['kn', 'en']);

        const wrap = document.getElementById('book-i_003').querySelector('.book-image-wrap');
        expect(wrap.querySelectorAll('.book-image-caption').length).toBe(1);
        expect(wrap.querySelector('.book-image-caption.lang-kn')).not.toBeNull();
        expect(wrap.querySelector('.book-image-caption.lang-en')).toBeNull();
    });

    test('only languages with non-blank content render a book-lang-line', () => {
        const data = [{
            id: 'a_002',
            type: 'answer',
            references: null,
            blocks: [baseBlock({
                id: 'a_002_b_1',
                content: { kn: ['ಪಠ್ಯ'], en: [''] }, // en present but blank
            })],
        }];

        initBookView(data, ['kn', 'en']);

        const card = document.getElementById('book-a_002_b_1');
        expect(card.querySelectorAll('.book-lang-line').length).toBe(1);
        expect(card.querySelector('.book-lang-line.lang-kn')).not.toBeNull();
        expect(card.querySelector('.book-lang-line.lang-en')).toBeNull();
    });

    test('card className includes both item.type and block.type when they differ', () => {
        const data = [{
            id: 'a_003',
            type: 'answer',
            references: null,
            blocks: [baseBlock({ id: 'a_003_b_1', type: 'shloka' })],
        }];

        initBookView(data, ['kn', 'en']);

        const card = document.getElementById('book-a_003_b_1');
        expect(card.classList.contains('answer')).toBe(true);
        expect(card.classList.contains('shloka')).toBe(true);
    });

    test('card className does not duplicate the type when block.type matches item.type', () => {
        const data = [{
            id: 'q_001',
            type: 'question',
            references: null,
            blocks: [baseBlock({ id: 'q_001_b_1', type: 'question' })],
        }];

        initBookView(data, ['kn', 'en']);

        const card = document.getElementById('book-q_001_b_1');
        expect(card.className).toBe('book-card question');
    });
});

describe('initBookView: reply-excerpt (book-excerpt)', () => {
    const referencedItem = {
        id: 'q_010',
        type: 'question',
        references: null,
        blocks: [baseBlock({ id: 'q_010_b_1', content: { kn: ['ಪ್ರಶ್ನೆ'], en: ['Question text'] } })],
    };

    test('renders a book-excerpt strip on the first block when the item has references', () => {
        const followUp = {
            id: 'a_010',
            type: 'answer',
            references: ['q_010_b_1'],
            blocks: [baseBlock({ id: 'a_010_b_1', content: { kn: ['ಉತ್ತರ'], en: ['Answer'] } })],
        };

        initBookView([referencedItem, followUp], ['kn', 'en']);

        // Preview uses the first active language (kn here) — see
        // createBookCard's `refBlock.content?.[activeLangs[0]]`.
        const excerpt = document.getElementById('book-a_010_b_1').querySelector('.book-excerpt');
        expect(excerpt).not.toBeNull();
        expect(excerpt.textContent).toContain('ಪ್ರಶ್ನೆ');
    });

    test('does not render a book-excerpt when the item has no references', () => {
        initBookView([referencedItem], ['kn', 'en']);
        expect(document.getElementById('book-q_010_b_1').querySelector('.book-excerpt')).toBeNull();
    });

    test('a dangling reference is skipped rather than breaking the render', () => {
        const followUp = {
            id: 'a_011',
            type: 'answer',
            references: ['does_not_exist'],
            blocks: [baseBlock({ id: 'a_011_b_1', content: { kn: ['ಉತ್ತರ'], en: ['Answer'] } })],
        };

        expect(() => initBookView([followUp], ['kn', 'en'])).not.toThrow();
        expect(document.getElementById('book-a_011_b_1').querySelector('.book-excerpt')).toBeNull();
    });
});

describe('initBookView: read tracking (isBlockTrackable)', () => {
    test('a text block gets an unchecked tick', () => {
        const data = [{ id: 'q_020', type: 'question', references: null, blocks: [baseBlock({ id: 'q_020_b_1', content: { kn: ['ಪಠ್ಯ'], en: ['Text'] } })] }];
        initBookView(data, ['kn', 'en']);
        const tick = document.getElementById('book-q_020_b_1').querySelector('.read-tick');
        expect(tick).not.toBeNull();
        expect(tick.classList.contains('read')).toBe(false);
    });

    test('clicking the tick marks the block read and updates the progress counter', () => {
        const data = [{ id: 'q_020', type: 'question', references: null, blocks: [baseBlock({ id: 'q_020_b_1', content: { kn: ['ಪಠ್ಯ'], en: ['Text'] } })] }];
        initBookView(data, ['kn', 'en']);
        document.getElementById('book-q_020_b_1').querySelector('.read-tick').click();
        expect(document.getElementById('read-progress').textContent).toBe('✓ 1/1 read');
    });

    test('read state persists in localStorage across a re-init', () => {
        const data = [{ id: 'q_020', type: 'question', references: null, blocks: [baseBlock({ id: 'q_020_b_1', content: { kn: ['ಪಠ್ಯ'], en: ['Text'] } })] }];
        initBookView(data, ['kn', 'en']);
        document.getElementById('book-q_020_b_1').querySelector('.read-tick').click();

        initBookView(data, ['kn', 'en']);

        const tick = document.getElementById('book-q_020_b_1').querySelector('.read-tick');
        expect(tick.classList.contains('read')).toBe(true);
    });

    // A standalone image item never goes through createBookCard at all, so
    // it already had no tick before isBlockTrackable existed — confirming
    // that stays true rather than a regression.
    test('a standalone image item gets no read-tick', () => {
        const data = [{
            id: 'i_004', type: 'insert', references: null,
            blocks: [baseBlock({ id: 'i_004_b_1', type: 'images', images: [{ src: 'x.jpg', caption: {} }] })],
        }];
        initBookView(data, ['kn', 'en']);
        expect(document.getElementById('book-i_004').querySelector('.read-tick')).toBeNull();
    });

    // The actual bug being fixed here: an inline image-only block (inside a
    // regular, non-image item) used to get a tick unconditionally, same as
    // any text block — inconsistent with scroll view's rule.
    test('an inline image-only block (no text, no video) gets no read-tick', () => {
        const data = [{
            id: 'a_013', type: 'answer', references: null,
            blocks: [baseBlock({ id: 'a_013_b_4', content: { kn: [], en: [] }, images: [{ src: 'x.jpg', caption: {} }] })],
        }];
        initBookView(data, ['kn', 'en']);
        expect(document.getElementById('book-a_013_b_4').querySelector('.read-tick')).toBeNull();
    });

    // A video-only block (no text) still gets a tick — videos can run long,
    // marking one "watched" is meaningful even with no accompanying text.
    test('a video-only block still gets a read-tick', () => {
        const data = [{
            id: 'a_014', type: 'answer', references: null,
            blocks: [baseBlock({ id: 'a_014_b_1', content: { kn: [], en: [] }, videos: [{ url: 'https://www.youtube.com/watch?v=abc12345678' }] })],
        }];
        initBookView(data, ['kn', 'en']);
        expect(document.getElementById('book-a_014_b_1').querySelector('.read-tick')).not.toBeNull();
    });

    // The progress denominator should only count trackable blocks — an
    // image-only block mixed in should read "0/1" (on initial render, now
    // that initBookView itself calls updateProgressDisplay), not "0/2".
    test('progress total only counts trackable blocks when an image-only block is mixed in', () => {
        const data = [{
            id: 'mix_001', type: 'answer', references: null,
            blocks: [
                baseBlock({ id: 'mix_001_b_1', content: { kn: ['ಪ'], en: ['Text'] } }),
                baseBlock({ id: 'mix_001_b_2', content: { kn: [], en: [] }, images: [{ src: 'x.jpg', caption: {} }] }),
            ],
        }];
        initBookView(data, ['kn', 'en']);
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/1 read');
    });

    // initBookView must set the initial progress text itself, not rely on
    // scroll view's render having already done it (which is how this
    // worked, by coincidence, before updateProgressDisplay existed).
    test('initBookView sets the initial progress text on its own, without any tick being clicked', () => {
        const data = [{ id: 'q_050', type: 'question', references: null, blocks: [baseBlock({ id: 'q_050_b_1', content: { kn: ['ಪಠ್ಯ'], en: ['Text'] } })] }];
        initBookView(data, ['kn', 'en']);
        expect(document.getElementById('read-progress').textContent).toBe('✓ 0/1 read');
    });
});

describe('Navigation: goToPrevSpread / goToNextSpread', () => {
    const twoSpreadData = [{
        id: 'a_100', type: 'answer', references: null,
        blocks: [baseBlock({ id: 'a_100_b_1' })],
    }];

    beforeEach(() => {
        initBookView(twoSpreadData, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 1600 });
        renderCurrentSpread();
    });

    test('starts on spread 0 (pages 1 & 2) with Prev disabled', () => {
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(document.getElementById('book-page-num-right').textContent).toBe('2');
        expect(document.getElementById('book-prev').disabled).toBe(true);
        expect(document.getElementById('book-next').disabled).toBe(false);
    });

    test('goToNextSpread advances the spread and page numbers, and persists it', () => {
        goToNextSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('3');
        expect(document.getElementById('book-page-num-right').textContent).toBe('4');
        expect(document.getElementById('book-next').disabled).toBe(true);
        expect(localStorage.getItem('bookSpread')).toBe('1');
    });

    test('goToPrevSpread does not go below spread 0', () => {
        goToPrevSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(document.getElementById('book-prev').disabled).toBe(true);
    });

    test('goToNextSpread then goToPrevSpread returns to the first spread', () => {
        goToNextSpread();
        goToPrevSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(localStorage.getItem('bookSpread')).toBe('0');
    });

    // Regression test: initBookView used to register a fresh document-level
    // keydown listener on every call, without removing the previous one.
    // Since app.js now re-calls initBookView on every view-toggle click (to
    // keep read-state in sync between views), that meant re-entering book
    // view N times made a single arrow-key press advance N spreads at once.
    // The listener now lives at module scope, registered exactly once.
    test('re-initializing book view does not cause a single ArrowRight press to advance more than one spread', () => {
        const threeSpreadData = [{
            id: 'a_101', type: 'answer', references: null,
            blocks: [baseBlock({ id: 'a_101_b_1' })],
        }];

        // Simulate book view being (re-)entered multiple times in one
        // session, as app.js's toggle-click handler now does.
        initBookView(threeSpreadData, ['kn', 'en']);
        initBookView(threeSpreadData, ['kn', 'en']);
        initBookView(threeSpreadData, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 2400 }); // 3 spreads
        renderCurrentSpread();
        // The keydown listener only acts while book view is the active
        // view (checked via this class) — app.js normally sets it, not
        // book-view.js itself, so this unit test sets it manually.
        document.getElementById('book-container').classList.add('active');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));

        expect(document.getElementById('book-page-num-left').textContent).toBe('3'); // spread 1, not spread 2 (page 5)
    });

    // Typing in a box (search, the assistant's or the study panel's answer) and pressing an arrow key to
    // fix a typo must move the caret, not turn the page.
    describe('arrow keys while typing', () => {
        beforeEach(() => {
            initBookView([{ id: 'a_101', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_101_b_1' })] }], ['kn', 'en']);
            mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 2400 });
            renderCurrentSpread();
            document.getElementById('book-container').classList.add('active');
        });
        const press = (target, init = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, ...init }));
        const page = () => document.getElementById('book-page-num-left').textContent;

        test.each(['textarea', 'input', 'select'])('does not turn the page from a <%s>', tag => {
            const el = document.createElement(tag);
            document.body.appendChild(el);
            press(el);
            expect(page()).toBe('1');
            el.remove();
        });

        test('does not turn the page from inside an editable element, or from a control that handled the key', () => {
            const ed = document.createElement('div');
            ed.setAttribute('contenteditable', 'true');
            document.body.appendChild(ed);
            press(ed);
            expect(page()).toBe('1');
            ed.remove();

            const handle = document.createElement('div');
            handle.addEventListener('keydown', e => e.preventDefault());
            document.body.appendChild(handle);
            press(handle);
            expect(page()).toBe('1');
            handle.remove();
        });

        test('leaves Alt/Ctrl/Cmd + arrow to the browser', () => {
            ['altKey', 'ctrlKey', 'metaKey'].forEach(k => press(document.body, { [k]: true }));
            expect(page()).toBe('1');
        });

        test('still turns the page from the page itself', () => {
            press(document.body);
            expect(page()).toBe('3');
        });

        test('End goes to the last spread and Home back to the first; neither works from inside a text box', () => {
            const k = (key, target = document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            k('End');
            expect(page()).toBe('5');
            k('Home');
            expect(page()).toBe('1');
            const box = document.createElement('input');
            document.body.appendChild(box);
            k('End', box);
            expect(page()).toBe('1');
            box.remove();
        });

        test('Home and End pause while a dialog is open', () => {
            const { registerEscLayer, ESC_RANK } = require('../../core/esc-layers.js');
            const off = registerEscLayer({ id: 'test-dialog', rank: ESC_RANK.MODAL, isOpen: () => true, close: () => {} });
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
            expect(page()).toBe('1');
            off();
        });

        // The "?" list, the share sheet and the video dialog are modal: PgUp/PgDn scroll the list, and the book behind must not move.
        test.each(['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp'])('does not turn the page on %s while a dialog is open, and turns it again after', key => {
            const { registerEscLayer, ESC_RANK } = require('../../core/esc-layers.js');
            const open = { v: true };
            const off = registerEscLayer({ id: 'test-dialog', rank: ESC_RANK.MODAL, isOpen: () => open.v, close: () => { open.v = false; } });
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            expect(page()).toBe('1');
            open.v = false;
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
            expect(page()).toBe('3');
            off();
        });
    });
});

describe('Navigation: jumpToPage', () => {
    const data = [{
        id: 'a_101', type: 'answer', references: null,
        blocks: [baseBlock({ id: 'a_101_b_1' })],
    }];

    beforeEach(() => {
        initBookView(data, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 3200 }); // 4 spreads
        renderCurrentSpread();
    });

    test('jumping to page 1 lands on spread 0', () => {
        jumpToPage(1);
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
    });

    test('jumping to an even page lands on the spread that starts one page earlier (Acrobat-style)', () => {
        jumpToPage(4);
        expect(document.getElementById('book-page-num-left').textContent).toBe('3');
        expect(document.getElementById('book-page-num-right').textContent).toBe('4');
    });

    test('jumping to page 0 or a negative page clamps to the first spread instead of throwing', () => {
        expect(() => jumpToPage(0)).not.toThrow();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(() => jumpToPage(-5)).not.toThrow();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
    });

    test('jump input reflects the new page after jumping', () => {
        const jumpInput = document.getElementById('book-jump-input');
        jumpToPage(3);
        expect(jumpInput.value).toBe('3');
    });
});

describe('Cover page (insert item) — spread 0, unnumbered, real content starts at page 1', () => {
    const dataWithCover = [
        { id: 'ins_001', type: 'insert', hideId: true, blocks: [{ id: 'ins_001_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀರ್ಷಿಕೆ'], en: ['Title'] } }] },
        { id: 'a_101', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_101_b_1' })] },
        { id: 'a_102', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_102_b_1' })] },
    ];

    beforeEach(() => {
        initBookView(dataWithCover, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 3200 }); // 4 spreads incl. cover
        renderCurrentSpread();
    });

    test('cover spread (0) renders the image and text on one page, and is unnumbered', () => {
        const coverCard = document.getElementById('book-ins_001');
        expect(coverCard.classList.contains('title-style-page')).toBe(true);
        expect(coverCard.querySelector('.title-style-text-line.lang-kn').textContent).toBe('ಶೀರ್ಷಿಕೆ');
        expect(coverCard.querySelector('.title-style-text-line.lang-en').textContent).toBe('Title');

        expect(document.getElementById('book-page-num-left').textContent).toBe('');
        expect(document.getElementById('book-page-num-right').textContent).toBe('');
        expect(document.getElementById('book-spread').classList.contains('cover-spread')).toBe(true);
    });

    test('the spread right after the cover is numbered page 1, not page 3', () => {
        goToNextSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(document.getElementById('book-page-num-right').textContent).toBe('2');
        expect(document.getElementById('book-spread').classList.contains('cover-spread')).toBe(false);
    });

    test('jumpToPage(1) lands on the spread after the cover, not spread 0', () => {
        jumpToPage(1);
        expect(document.getElementById('book-spread').classList.contains('cover-spread')).toBe(false);
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
    });

    test('jumpToPage(0) returns to the unnumbered cover', () => {
        jumpToPage(1);
        jumpToPage(0);
        expect(document.getElementById('book-spread').classList.contains('cover-spread')).toBe(true);
    });
});

describe('Insert item as a blank/divider page — book-view-only pagination tool', () => {
    const dataWithDivider = [
        { id: 'ins_001', type: 'insert', hideId: true, blocks: [{ id: 'ins_001_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }] },
        { id: 'ins_002', type: 'insert', blocks: [{ id: 'ins_002_b_1', type: 'images', content: { kn: ['ಭಾಗ ೧'], en: ['Part 1'] } }] },
        { id: 'a_101', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_101_b_1' })] },
    ];

    test('a text-only insert (no image) renders as its own page and forces a break', () => {
        initBookView(dataWithDivider, ['kn', 'en']);
        const dividerCard = document.getElementById('book-ins_002');
        expect(dividerCard.classList.contains('title-style-page')).toBe(true);
        expect(dividerCard.querySelector('.title-style-text-line.lang-kn').textContent).toBe('ಭಾಗ ೧');
        expect(dividerCard.querySelector('.title-style-text-line.lang-en').textContent).toBe('Part 1');
    });

    test('the id badge is shown for a divider (no hideId) but suppressed for the cover (hideId: true) — matching scroll view\'s rule', () => {
        initBookView(dataWithDivider, ['kn', 'en']);
        expect(document.getElementById('book-ins_001').querySelector('.book-bid')).toBeNull();
        const dividerBid = document.getElementById('book-ins_002').querySelector('.book-bid');
        expect(dividerBid).not.toBeNull();
        expect(dividerBid.textContent.length).toBeGreaterThan(0);
    });

    test('a plain standalone photo (caption-style, no hideId) also shows its id badge — the regression this fixes', () => {
        const data = [{
            id: 'ins_photo', type: 'insert',
            blocks: [{ id: 'ins_photo_b_1', type: 'images', images: [{ src: 'x.jpg', caption: { en: 'Caption' } }] }],
        }];
        initBookView(data, ['kn', 'en']);
        const card = document.getElementById('book-ins_photo');
        expect(card.classList.contains('standalone-image')).toBe(true);
        expect(card.querySelector('.book-bid')).not.toBeNull();
    });

    test('a blank insert (no blocks at all) renders without throwing and with no id badge', () => {
        const data = [{ id: 'blank_000', type: 'insert' }];
        expect(() => initBookView(data, ['kn', 'en'])).not.toThrow();
        const card = document.getElementById('book-blank_000');
        expect(card).not.toBeNull();
        expect(card.classList.contains('standalone-image')).toBe(true);
        expect(card.querySelector('.book-bid')).toBeNull();
    });
});

// Book view builds its videos with the SAME markup as scroll view
// (createVideoCard in core/media.js); visibility is core/media.css's
// body.show-videos / body.show-qrs rules, not per-element JS, so what is
// testable here is the markup.
describe('video markup in book cards', () => {
    const videoUrl = 'https://www.youtube.com/watch?v=abc12345678';
    const data = [{
        id: 'a_200', type: 'answer', references: null,
        blocks: [
            baseBlock({
                id: 'a_200_b_1',
                content: { kn: ['ಪಠ್ಯ'], en: ['Text'] },
                videos: [{ url: videoUrl, youtubeId: 'abc12345678' }, { url: 'https://example.com/not-youtube' }],
            }),
            baseBlock({ id: 'a_200_b_2', content: { kn: ['ಇನ್ನೊಂದು'], en: ['Other'] } }),
        ],
    }];

    beforeEach(() => {
        document.body.innerHTML = '<div id="book-container"></div><span id="read-progress"></span>';
        initBookView(data, ['kn', 'en']);
    });

    test('a video becomes .media-wrap > .video-card + .qr-code inside its card', () => {
        const wrap = document.querySelector('#book-container #book-a_200_b_1 .media-wrap');
        expect(wrap).not.toBeNull();
        expect(wrap.querySelector('.video-card a').getAttribute('href')).toBe(videoUrl);
        expect(wrap.querySelector('.video-card img').getAttribute('src')).toBe('assets/images/thumbs/abc12345678.jpg');
        expect(wrap.querySelector('.video-card img').getAttribute('data-fallback-src')).toContain('img.youtube.com/vi/abc12345678/0.jpg');
        expect(wrap.querySelector('.qr-code img').getAttribute('src')).toContain('data:image/svg+xml');
    });

    test('a non-YouTube URL renders nothing, and only video blocks get a media row', () => {
        expect(document.querySelectorAll('#book-container #book-a_200_b_1 .media-wrap').length).toBe(1);
        expect(document.querySelector('#book-container #book-a_200_b_2 .media-wrap')).toBeNull();
    });

    test('the old book-only video classes are gone (one markup, one badge rule)', () => {
        expect(document.querySelector('#book-container .book-vid-row')).toBeNull();
        expect(document.querySelector('#book-container .book-vid-play')).toBeNull();
    });
});

describe('onBookLangChange', () => {
    test('re-populates cards using the newly selected languages only', () => {
        const data = [{
            id: 'a_300', type: 'answer', references: null,
            blocks: [baseBlock({ id: 'a_300_b_1', content: { kn: ['ಪಠ್ಯ'], en: ['Text'] } })],
        }];
        initBookView(data, ['kn', 'en']);
        onBookLangChange(['en']);
        const card = document.getElementById('book-a_300_b_1');
        expect(card.querySelector('.book-lang-line.lang-en')).not.toBeNull();
        expect(card.querySelector('.book-lang-line.lang-kn')).toBeNull();
    });
});

describe('initBookView against the real test/data.json fixture', () => {
    const fixtureData = require('../../../test/data.json');

    test('renders one book-card (or standalone-image/insert card) per item/block without throwing', () => {
        expect(() => initBookView(fixtureData, ['kn', 'en'])).not.toThrow();
        expect(document.getElementById('book-ins_001').classList.contains('title-style-page')).toBe(true);
        expect(document.getElementById('book-a_001_b_1').querySelector('.book-excerpt')).not.toBeNull();
    });
});

describe('jumpToBlock (used by the AI assistant\u2019s citations)', () => {
    const data = [{
        id: 'a_102', type: 'answer', references: null,
        blocks: [baseBlock({ id: 'a_102_b_1' }), baseBlock({ id: 'a_102_b_2' })],
    }];

    beforeEach(() => {
        initBookView(data, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 3200 });   // 4 spreads
        renderCurrentSpread();
    });

    test('turns to the spread that holds the block\u2019s card and flashes it', () => {
        jest.useFakeTimers();
        const card = document.getElementById('book-a_102_b_2');
        Object.defineProperty(card, 'offsetLeft', { value: 1700, configurable: true });   // 3rd spread
        expect(jumpToBlock('a_102_b_2')).toBe(true);
        expect(document.getElementById('book-columns').style.transform).toBe('translateX(-1600px)');
        expect(card.classList.contains('jump-highlight')).toBe(true);
        jest.advanceTimersByTime(2000);
        expect(card.classList.contains('jump-highlight')).toBe(false);
        jest.useRealTimers();
    });

    test('remembers the new spread like any other page turn', () => {
        const card = document.getElementById('book-a_102_b_1');
        Object.defineProperty(card, 'offsetLeft', { value: 900, configurable: true });
        jumpToBlock('a_102_b_1');
        expect(JSON.stringify(Object.values(localStorage))).toMatch(/1/);
    });

    test('returns false and stays put for a block the book has no card for', () => {
        expect(jumpToBlock('does_not_exist')).toBe(false);
        expect(document.getElementById('book-columns').style.transform).toBe('translateX(-0px)');
    });
});

// ── Text-only insert pages: dash between languages, and fitting them to the page ──────────────────────────
describe('text-only insert pages (front matter, dividers)', () => {
    const lines = (n, w) => Array.from({ length: n }, (_, i) => `${w}${i + 1}`);
    const page = (id, kn, en) => ({ id, type: 'insert', hideId: true, blocks: [{ id: `${id}_b_1`, type: 'mantra', content: { kn, en } }] });
    const cover = { id: 'ins_cover', type: 'insert', hideId: true, blocks: [{ id: 'ins_cover_b_1', type: 'images', images: [{ src: 'x.jpg' }], content: { kn: ['ಶೀ'], en: ['Title'] } }] };

    // jsdom has no layout. Stand in for it: a title page is PAGE_H tall, and its text block is 30px a line,
    // scaled by --ts-scale like the real CSS scales it.
    let PAGE_H;
    const realClient = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
    const realOffset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    beforeEach(() => {
        PAGE_H = 600;
        Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return this.classList && this.classList.contains('title-style-page') ? PAGE_H : 0; } });
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() {
            if (!this.classList || !this.classList.contains('title-style-text-wrap')) return 0;
            const scale = parseFloat(this.style.getPropertyValue('--ts-scale')) || 1;
            return this.querySelectorAll('.title-style-text-line').length * 30 * scale;
        } });
    });
    afterEach(() => {
        Object.defineProperty(Element.prototype, 'clientHeight', realClient);
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realOffset);
    });

    const cards = id => [...document.querySelectorAll(`#book-columns [id^="book-${id}"]`)];
    const langsOf = card => [...new Set([...card.querySelectorAll('.title-style-text-line')].map(l => l.dataset.lang || l.className.match(/lang-(\w+)/)[1]))];

    test('draws a short dash between the languages, but not on the cover and not for one language', () => {
        initBookView([cover, page('ins_a', ['ಒಂದು'], ['One'])], ['kn', 'en']);
        expect(document.getElementById('book-ins_a').querySelectorAll('.title-style-lang-sep').length).toBe(1);
        expect(document.getElementById('book-ins_cover').querySelector('.title-style-lang-sep')).toBeNull();

        initBookView([cover, page('ins_a', ['ಒಂದು'], ['One'])], ['kn']);
        expect(document.getElementById('book-ins_a').querySelector('.title-style-lang-sep')).toBeNull();
        expect(document.querySelectorAll('#book-ins_a .title-style-text-rule').length).toBe(2);   // the frame stays
    });

    test('a page whose languages fit together stays one page', () => {
        initBookView([cover, page('ins_a', lines(4, 'k'), lines(4, 'e'))], ['kn', 'en']);
        fitTextInserts();
        expect(cards('ins_a').length).toBe(1);
        expect(langsOf(cards('ins_a')[0])).toEqual(['kn', 'en']);
    });

    test('a page whose languages do not fit together is split: one language per page, in the reader\'s order', () => {
        initBookView([cover, page('ins_a', lines(17, 'k'), lines(17, 'e'))], ['kn', 'en']);   // 34 lines x 30px > 600px
        fitTextInserts();
        const pages = cards('ins_a');
        expect(pages.length).toBe(2);
        expect(pages.map(c => c.id)).toEqual(['book-ins_a', 'book-ins_a-en']);   // the first keeps the id jumps and shares use
        expect(langsOf(pages[0])).toEqual(['kn']);
        expect(langsOf(pages[1])).toEqual(['en']);
        expect(pages[0].querySelectorAll('.title-style-text-line').length).toBe(17);
        expect(pages.every(c => c.querySelector('.title-style-lang-sep') === null)).toBe(true);
        expect(pages.every(c => c.querySelectorAll('.title-style-text-rule').length === 2)).toBe(true);
        // Each half fits (17 x 30 = 510 <= 600), so it is not shrunk.
        expect(pages.every(c => !c.querySelector('.title-style-text-wrap').style.getPropertyValue('--ts-scale'))).toBe(true);

        // English first when the reader put English first.
        initBookView([cover, page('ins_a', lines(17, 'k'), lines(17, 'e'))], ['en', 'kn']);
        fitTextInserts();
        expect(cards('ins_a').map(langsOf)).toEqual([['en'], ['kn']]);
    });

    test('splitting changes nothing else: the pages around it are untouched and in order', () => {
        const after = { id: 'a_1', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_1_b_1' })] };
        initBookView([cover, page('ins_a', lines(17, 'k'), lines(17, 'e')), after], ['kn', 'en']);
        fitTextInserts();
        expect([...document.querySelectorAll('#book-columns > .book-card')].map(c => c.id))
            .toEqual(['book-ins_cover', 'book-ins_a', 'book-ins_a-en', 'book-a_1_b_1']);
    });

    test('a split is merged back when the page becomes tall enough', () => {
        initBookView([cover, page('ins_a', lines(17, 'k'), lines(17, 'e'))], ['kn', 'en']);
        fitTextInserts();
        expect(cards('ins_a').length).toBe(2);
        PAGE_H = 2000;
        fitTextInserts();
        expect(cards('ins_a').length).toBe(1);
        expect(langsOf(cards('ins_a')[0])).toEqual(['kn', 'en']);
    });

    test('one language that is still too tall is shrunk to fit, not cut off', () => {
        initBookView([cover, page('ins_a', lines(25, 'k'), lines(25, 'e'))], ['kn']);   // 25 x 30 = 750 > 600
        fitTextInserts();
        expect(cards('ins_a').length).toBe(1);
        const wrap = cards('ins_a')[0].querySelector('.title-style-text-wrap');
        const scale = parseFloat(wrap.style.getPropertyValue('--ts-scale'));
        expect(scale).toBeLessThan(1);
        expect(wrap.offsetHeight).toBeLessThanOrEqual(PAGE_H + 1);
    });

    test('shrinking stops at MIN_TEXT_SCALE: text is never made unreadably small', () => {
        initBookView([cover, page('ins_a', lines(100, 'k'), lines(100, 'e'))], ['kn']);   // would need a scale of 0.2
        fitTextInserts();
        const wrap = cards('ins_a')[0].querySelector('.title-style-text-wrap');
        expect(parseFloat(wrap.style.getPropertyValue('--ts-scale'))).toBeCloseTo(MIN_TEXT_SCALE, 2);
    });

    test('with no layout at all (a hidden book) nothing is split or shrunk', () => {
        PAGE_H = 0;
        initBookView([cover, page('ins_a', lines(17, 'k'), lines(17, 'e'))], ['kn', 'en']);
        fitTextInserts();
        expect(cards('ins_a').length).toBe(1);
        expect(cards('ins_a')[0].querySelector('.title-style-text-wrap').style.getPropertyValue('--ts-scale')).toBe('');
    });

    test('the cover (a picture plus text) is never split', () => {
        initBookView([page('ins_x', lines(2, 'k'), lines(2, 'e'))], ['kn', 'en']);
        PAGE_H = 10;
        initBookView([cover], ['kn', 'en']);
        fitTextInserts();
        expect(cards('ins_cover').length).toBe(1);
    });

    test('changing the languages rebuilds the text pages for the new languages', () => {
        initBookView([cover, page('ins_a', lines(4, 'k'), lines(4, 'e'))], ['kn', 'en']);
        onBookLangChange(['en']);
        expect(langsOf(document.getElementById('book-ins_a'))).toEqual(['en']);
    });
});

describe('One page beside the Study panel (body.panel-single)', () => {
    const data = [{ id: 'a_100', type: 'answer', references: null, blocks: [baseBlock({ id: 'a_100_b_1' })] }];
    afterEach(() => { document.body.classList.remove('panel-single'); delete document.body.dataset.paperSize; });

    test('Dynamic shows one page at a time and keeps its own saved position (bookPage, not bookSpread)', () => {
        document.body.classList.add('panel-single');
        initBookView(data, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 500, columnsScrollWidth: 1500 });   // three pages of 500px
        renderCurrentSpread();
        expect(document.getElementById('book-page-num-right').textContent).toBe('');   // no second page
        goToNextSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('2');
        expect(localStorage.getItem('bookPage')).toBe('1');
        expect(localStorage.getItem('bookSpread')).not.toBe('1');
    });

    test('A4 and A3 keep the two-page spread even then', () => {
        document.body.classList.add('panel-single');
        document.body.dataset.paperSize = 'a4';
        initBookView(data, ['kn', 'en']);
        mockSpreadLayout({ spreadWidth: 800, columnsScrollWidth: 1600 });
        renderCurrentSpread();
        expect(document.getElementById('book-page-num-left').textContent).toBe('1');
        expect(document.getElementById('book-page-num-right').textContent).toBe('2');
        goToNextSpread();
        expect(localStorage.getItem('bookSpread')).toBe('1');
    });
});

import { expect, test } from 'bun:test';
import { highlight, matchesWords, moveActive, placePanel } from '../src/lib/combobox';

/** Matches between brackets, which reads better than a list of segments. */
const marked = (text: string, query: string) =>
    highlight(text, query)
        .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
        .join('');

test('every word must appear, in any order, ignoring case and accents', () => {
    const texts = ['Anthropic: Claude Haiku', 'anthropic/claude-haiku-5.5'];
    expect(matchesWords('HAIKU claude', texts)).toBe(true);
    expect(matchesWords('háiku 5.5', texts)).toBe(true);
    expect(matchesWords('haiku gpt', texts)).toBe(false);
    expect(matchesWords('rapido', ['Modelo rápido'])).toBe(true);
});

test('a blank query matches everything', () => {
    expect(matchesWords('   ', ['Haiku'])).toBe(true);
});

test('a word cannot match across two texts', () => {
    expect(matchesWords('haikuacme', ['Haiku', 'acme/x'])).toBe(false);
});

test('the typed words are marked without changing the text', () => {
    expect(marked('Claude Haiku', 'hai')).toBe('Claude [Hai]ku');
    expect(marked('gpt-5 and GPT-4', 'gpt')).toBe('[gpt]-5 and [GPT]-4');
    expect(marked('Claude Haiku', ' ')).toBe('Claude Haiku');
    expect(marked('Claude (v1.5)', '(v1.')).toBe('Claude [(v1.]5)');
});

test('overlapping and adjacent matches become one', () => {
    expect(marked('Haiku', 'hai aik')).toBe('[Haik]u');
    expect(marked('Haiku', 'hai ku')).toBe('[Haiku]');
});

test('marks stay in place when folding changes the length of the text', () => {
    expect(marked('Versión rápida', 'rapi')).toBe('Versión [rápi]da');
    const decomposed = 'Versión rápida'.normalize('NFD');
    expect(marked(decomposed, 'sion')).toBe('Ver[sión] rápida'.normalize('NFD'));
    expect(marked('İstanbul 😀 model', 'model')).toBe('İstanbul 😀 [model]');
});

test('the active option wraps around, and starts at the end it moves from', () => {
    expect(moveActive(-1, 3, 1)).toBe(0);
    expect(moveActive(-1, 3, -1)).toBe(2);
    expect(moveActive(2, 3, 1)).toBe(0);
    expect(moveActive(0, 3, -1)).toBe(2);
    expect(moveActive(1, 3, 1)).toBe(2);
    expect(moveActive(-1, 0, 1)).toBe(-1);
});

test('the panel opens below while it fits there', () => {
    const { side, maxHeight } = placePanel({ top: 100, bottom: 148 }, { top: 0, bottom: 780 });
    expect(side).toBe('below');
    expect(maxHeight).toBeGreaterThan(300);
    // A shorter panel in the expected place is better than a taller one above.
    expect(placePanel({ top: 420, bottom: 468 }, { top: 0, bottom: 760 }).side).toBe('below');
});

test('the panel goes to the side with more room and never leaves the screen', () => {
    const above = placePanel({ top: 600, bottom: 648 }, { top: 0, bottom: 780 });
    expect(above.side).toBe('above');
    expect(above.maxHeight).toBeLessThan(600);
    const below = placePanel({ top: 100, bottom: 148 }, { top: 0, bottom: 400 });
    expect(below.side).toBe('below');
    expect(below.maxHeight).toBeLessThan(400 - 148);
    // The keyboard of some phones moves the visible part instead of resizing the page.
    expect(placePanel({ top: 400, bottom: 448 }, { top: 350, bottom: 780 }).side).toBe('below');
});

test('the panel keeps a usable height where there is no room at all', () => {
    const { maxHeight } = placePanel({ top: 40, bottom: 88 }, { top: 0, bottom: 130 });
    expect(maxHeight).toBeGreaterThan(100);
});

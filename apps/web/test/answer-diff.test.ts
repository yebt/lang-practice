import { expect, test } from 'bun:test';
import { markDifferences } from '../src/lib/answer-diff';

/** The differing parts in brackets, to read the expectations at a glance. */
const marked = (answer: string, expected: string[]) =>
    markDifferences(answer, expected)
        .map(({ text, isDifferent }) => (isDifferent ? `[${text}]` : text))
        .join('');

test('marks a wrong, an extra and a swapped letter', () => {
    expect(marked('bibliotexa', ['biblioteca'])).toBe('bibliote[x]a');
    expect(marked('telefomo', ['teléfono'])).toBe('telefo[m]o');
    expect(marked('kitcxhen', ['kitchen'])).toBe('kitc[x]hen');
    expect(marked('teléfnoo', ['teléfono'])).toBe('teléf[no]o');
});

test('a missing letter marks the letter where it should be', () => {
    expect(marked('despgar', ['despegar'])).toBe('desp[g]ar');
    expect(marked('cocin', ['cocina'])).toBe('coci[n]');
});

test('compares with the closest expected answer', () => {
    expect(marked('cozina', ['comedor', 'cocina'])).toBe('co[z]ina');
});

test('ignores case, accents and punctuation, as grading does', () => {
    expect(markDifferences('Telefono.', ['teléfono'])).toEqual([
        { text: 'Telefono.', isDifferent: false },
    ]);
});

test('without an expected answer nothing is marked', () => {
    expect(markDifferences('casa', [])).toEqual([{ text: 'casa', isDifferent: false }]);
    expect(markDifferences('', ['casa'])).toEqual([]);
});

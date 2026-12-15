import { describe, expect, test } from 'bun:test';
import { itemKey, normalizeAnswer, slugify } from '../src';
import { enEs, exerciseRef } from './fixtures';

test('itemKey identifies the item and its direction', () => {
    expect(itemKey(enEs('a1'))).toBe('sense:a1:en_es');
    expect(itemKey(exerciseRef('b2'))).toBe('exercise:b2:none');
});

describe('normalizeAnswer', () => {
    test.each([
        ['  Hello,   WORLD! ', 'hello world'],
        ['¿Cómo está el niño?', 'como esta el nino'],
        ['well-known', 'well known'],
        ['...', ''],
    ])('%p becomes %p', (input, output) => {
        expect(normalizeAnswer(input)).toBe(output);
    });

    test.each([
        ["I'm", 'I am'],
        ['I’m', 'I am'],
        ["isn't", 'is not'],
        ['isnt', 'is not'],
        ["it's not", "it isn't"],
        ["can't", 'cannot'],
        ["won't", 'will not'],
        ["he's been here", 'he has been here'],
        ["she's never been here", 'she has never been here'],
        ["I'd like", 'I would like'],
        ["you'd better go", 'you had better go'],
        ["let's go", 'let us go'],
    ])('%p equals %p', (contracted, full) => {
        expect(normalizeAnswer(contracted)).toBe(normalizeAnswer(full));
    });

    test('its is not it is', () => {
        expect(normalizeAnswer('its')).not.toBe(normalizeAnswer("it's"));
    });
});

test('slugify is stable across case, accents and punctuation', () => {
    expect(slugify('  Verbo "To Be": Introducción ')).toBe('verbo-to-be-introduccion');
    expect(slugify('verbo to-be introduccion')).toBe('verbo-to-be-introduccion');
});

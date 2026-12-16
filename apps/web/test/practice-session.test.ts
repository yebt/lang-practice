import { describe, expect, test } from 'bun:test';
import type { ItemRef } from '@lp/contracts';
import { groupMistakes } from '../src/lib/mistakes';
import { lessonResult, nextStep } from '../src/lib/practice-session';
import { review } from './fixtures';

const ref = (itemId: string): ItemRef => ({ itemType: 'sense', itemId, direction: 'en_es' });
const items = [ref('a'), ref('b'), ref('c')];
const wrong = { verdict: 'wrong' as const };

describe('nextStep', () => {
    test('starts with the first item and advances as answers are stored', () => {
        expect(nextStep(items, [])).toMatchObject({ ref: ref('a'), isRetry: false, position: 1 });
        expect(nextStep(items, [review('1', 'a')])).toMatchObject({ ref: ref('b'), position: 2 });
    });

    test('resumes from stored reviews in any order', () => {
        const stored = [review('2', 'b', { reviewedAt: 2 }), review('1', 'a')];
        expect(nextStep(items, stored)).toMatchObject({ ref: ref('c'), total: 3 });
    });

    test('a wrong item returns exactly once at the end', () => {
        const pass = [
            review('1', 'a', { ...wrong, reviewedAt: 1 }),
            review('2', 'b', { reviewedAt: 2 }),
            review('3', 'c', { ...wrong, reviewedAt: 3 }),
        ];
        expect(nextStep(items, pass)).toEqual({
            ref: ref('a'),
            isRetry: true,
            position: 1,
            total: 2,
        });
        const retried = [...pass, review('4', 'a', { ...wrong, reviewedAt: 4 })];
        expect(nextStep(items, retried)).toMatchObject({ ref: ref('c'), position: 2, total: 2 });
        expect(nextStep(items, [...retried, review('5', 'c', { reviewedAt: 5 })])).toBeNull();
    });

    test('a disputed answer does not return', () => {
        const stored = [review('1', 'a', { ...wrong, isOverridden: true })];
        expect(nextStep([ref('a')], stored)).toBeNull();
    });

    test('the same item listed twice is asked once', () => {
        expect(nextStep([ref('a'), ref('a')], [review('1', 'a')])).toBeNull();
    });
});

test('the lesson result scores first answers, so a retry does not hide a mistake', () => {
    const result = lessonResult(items, [
        review('1', 'a', { ...wrong, reviewedAt: 1 }),
        review('2', 'b', { verdict: 'almost', reviewedAt: 2 }),
        review('3', 'c', { ...wrong, isOverridden: true, reviewedAt: 3 }),
        review('4', 'a', { reviewedAt: 4 }),
    ]);
    expect(result).toMatchObject({ answered: 3, correct: 2 });
    expect(result.mistakes.map((r) => r.id)).toEqual(['1']);
});

test('a retry disputed in the lesson leaves nothing to review, but still scores', () => {
    const result = lessonResult(
        [ref('a')],
        [
            review('1', 'a', { ...wrong, reviewedAt: 1 }),
            review('2', 'a', { ...wrong, isOverridden: true, reviewedAt: 2 }),
        ],
    );
    expect(result).toMatchObject({ answered: 1, correct: 0, mistakes: [] });
});

test('mistakes group by item, count repeats and leave out disputed ones', () => {
    const groups = groupMistakes([
        review('1', 'a', { ...wrong, reviewedAt: 1 }),
        review('2', 'a', { ...wrong, reviewedAt: 5 }),
        review('3', 'b', { ...wrong, reviewedAt: 2 }),
        review('4', 'b', { lessonId: 'l2', reviewedAt: 9 }),
        review('5', 'c', { ...wrong, isOverridden: true, reviewedAt: 8 }),
    ]);
    expect(groups.map((g) => [g.answers.map((r) => r.id), g.isRecovered])).toEqual([
        [['2', '1'], false],
        [['3'], true],
    ]);
});

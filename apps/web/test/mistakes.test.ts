import { describe, expect, test } from 'bun:test';
import type { Explanation } from '@lp/contracts';
import { groupMistakes, overrideReview, reviewToExplain } from '../src/lib/mistakes';
import { review } from './fixtures';

const wrong = { verdict: 'wrong' as const };
const older = review('1', 'a', { ...wrong, answer: 'older', reviewedAt: 1 });
const newest = review('2', 'a', { ...wrong, answer: 'newest', reviewedAt: 2 });
const explanation = (reviewId: string, isAnswerAcceptable = false): Explanation => ({
    id: reviewId,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    reviewId,
    summary: 's',
    rule: 'r',
    examples: [],
    isAnswerAcceptable,
});
const group = () => groupMistakes([older, newest])[0]!;

describe('reviewToExplain', () => {
    test('reuses the explanation of an older failure', () => {
        expect(reviewToExplain(group(), [])).toBe(newest);
        expect(reviewToExplain(group(), [explanation('1')])).toBe(older);
        expect(reviewToExplain(group(), [explanation('1'), explanation('2')])).toBe(newest);
    });

    test('an older answer considered valid says nothing about the one on screen', () => {
        expect(reviewToExplain(group(), [explanation('1', true)])).toBe(newest);
        expect(reviewToExplain(group(), [explanation('2', true)])).toBe(newest);
    });
});

test('accepting the answer on screen recovers the item', () => {
    const accepted = overrideReview(newest);
    expect(groupMistakes([older, accepted])).toMatchObject([
        { isRecovered: true, answers: [{ id: '1' }] },
    ]);
    expect(groupMistakes([accepted])).toEqual([]);
});

import { describe, expect, test } from 'bun:test';
import type { Verdict } from '@lp/contracts';
import { itemKey, replayCards } from '../src';
import { DAY, enEs, esEn, NOW, review, seeded } from './fixtures';

const key = itemKey(enEs('a'));
const after = (verdict: Verdict, over = {}) =>
    replayCards([review(enEs('a'), verdict, NOW, over)], NOW).get(key)!;

describe('replayCards', () => {
    test('a better answer schedules the next review later', () => {
        expect(after('wrong').due).toBeLessThan(after('almost').due);
        expect(after('almost').due).toBeLessThan(after('correct').due);
        expect(after('correct').due).toBeGreaterThan(NOW + DAY);
    });

    test('an overridden answer is scheduled as correct', () => {
        expect(after('wrong', { isOverridden: true }).due).toBe(after('correct').due);
    });

    test('a wrong answer is due again the same day', () => {
        expect(after('wrong').due).toBeLessThan(NOW + DAY / 24);
    });

    test('retrievability falls with time and is about 0.9 when due', () => {
        const reviews = [review(enEs('a'), 'correct', NOW)];
        const { due } = replayCards(reviews, NOW).get(key)!;
        expect(replayCards(reviews, due).get(key)!.retrievability).toBeCloseTo(0.9, 2);
        expect(replayCards(reviews, due + 30 * DAY).get(key)!.retrievability).toBeLessThan(0.88);
    });

    test('a review dated after now does not break the state', () => {
        const card = replayCards([review(enEs('a'), 'correct', NOW + DAY)], NOW).get(key)!;
        expect(card.retrievability).toBeGreaterThan(0.99);
    });

    test('counts repetitions, and failures after the first review as lapses', () => {
        const reviews = [
            review(enEs('a'), 'wrong', NOW - 9 * DAY),
            review(enEs('a'), 'correct', NOW - 8 * DAY),
            review(enEs('a'), 'wrong', NOW - 3 * DAY),
            review(esEn('a'), 'correct', NOW - 3 * DAY),
        ];
        const cards = replayCards(reviews, NOW);
        expect(cards.get(key)).toMatchObject({ key, ref: enEs('a'), reps: 3, lapses: 1 });
        expect(cards.get(itemKey(esEn('a')))).toMatchObject({ reps: 1, lapses: 0 });
    });

    test('skips deleted reviews', () => {
        expect(replayCards([review(enEs('a'), 'wrong', NOW, { deletedAt: 1 })], NOW).size).toBe(0);
    });

    test('any input order gives the same state, even for simultaneous reviews', () => {
        const reviews = [
            review(enEs('a'), 'correct', NOW - 9 * DAY),
            review(enEs('a'), 'wrong', NOW - 4 * DAY),
            review(enEs('a'), 'correct', NOW - 4 * DAY),
            review(enEs('a'), 'almost', NOW - DAY),
        ];
        const expected = replayCards(reviews, NOW);
        expect(replayCards(reviews.toReversed(), NOW)).toEqual(expected);
        expect(
            replayCards(
                [2, 0, 3, 1].map((i) => reviews[i]!),
                NOW,
            ),
        ).toEqual(expected);
    });

    test('replays 20k reviews well under a second', () => {
        const random = seeded(1);
        const verdicts: Verdict[] = ['correct', 'correct', 'almost', 'wrong'];
        const reviews = Array.from({ length: 20_000 }, () =>
            review(
                enEs(`s${Math.floor(random() * 2000)}`),
                verdicts[Math.floor(random() * 4)]!,
                Math.floor(NOW - random() * 365 * DAY),
            ),
        );
        const start = performance.now();
        expect(replayCards(reviews, NOW).size).toBe(2000);
        expect(performance.now() - start).toBeLessThan(500);
    });
});

import { describe, expect, test } from 'bun:test';
import type { Review } from '@lp/contracts';
import { computeCoverage, conceptMastery, summarize } from '../src';
import {
    concept,
    DAY,
    enEs,
    entry,
    exercise,
    exerciseRef,
    knowledge,
    NOW,
    review,
    sense,
    topic,
} from './fixtures';

describe('conceptMastery', () => {
    const masteryAfter = (...reviews: Review[]) =>
        conceptMastery(
            knowledge({
                concepts: [concept('c')],
                entries: [entry('call')],
                senses: [sense('s', 'call', ['llamada'], { conceptIds: ['c'] })],
                exercises: [exercise('e', { conceptIds: ['c'] })],
                reviews,
            }),
        ).get('c');
    const at = (days: number) => NOW + days * DAY;

    test('is absent without evidence', () => {
        expect(masteryAfter()).toBeUndefined();
    });

    test('rises with successes from senses and exercises, staying within 0..1', () => {
        const one = masteryAfter(review(enEs('s'), 'correct', at(0)))!;
        const two = masteryAfter(
            review(enEs('s'), 'correct', at(0)),
            review(exerciseRef('e'), 'correct', at(1)),
        )!;
        const many = masteryAfter(
            ...Array.from({ length: 50 }, (_, i) => review(enEs('s'), 'correct', at(i))),
        )!;
        expect(two).toBeGreaterThan(one);
        expect(many).toBeGreaterThan(0.95);
        expect(many).toBeLessThanOrEqual(1);
    });

    test('falls after a failure unless it was overridden', () => {
        const success = review(enEs('s'), 'correct', at(0));
        const failure = review(enEs('s'), 'wrong', at(1));
        expect(masteryAfter(success, failure)!).toBeLessThan(masteryAfter(success)!);
        expect(masteryAfter(success, { ...failure, isOverridden: true })!).toBeGreaterThan(
            masteryAfter(success)!,
        );
    });

    test('weighs the order of events, not the order of rows', () => {
        const success = review(enEs('s'), 'correct', at(0));
        const failure = review(enEs('s'), 'wrong', at(1));
        expect(masteryAfter(failure, success)).toBe(masteryAfter(success, failure));
    });
});

describe('computeCoverage', () => {
    const words = (count: number, conceptId: string, over = {}) => ({
        entries: Array.from({ length: count }, (_, i) => entry(`${conceptId}${i}`)),
        senses: Array.from({ length: count }, (_, i) =>
            sense(`${conceptId}-${i}`, `${conceptId}${i}`, ['x'], {
                conceptIds: [conceptId],
                ...over,
            }),
        ),
    });

    test('caps each concept at its target, so a surplus does not hide a gap', () => {
        const coverage = computeCoverage(
            'topic',
            'words',
            knowledge({
                topics: [topic('topic')],
                concepts: [concept('full'), concept('empty')],
                ...words(5, 'full'),
            }),
        );
        expect(coverage.levels.map((level) => level.difficulty)).toEqual([
            'easy',
            'medium',
            'hard',
        ]);
        expect(coverage.levels[0]).toEqual({
            difficulty: 'easy',
            ratio: 0.5,
            isCovered: false,
            isApplicable: true,
            missingConceptIds: ['empty'],
        });
        expect(coverage.recommended).toBe('easy');
    });

    test('is covered at 0.9 and recommends the next uncovered level', () => {
        const coverage = computeCoverage(
            'topic',
            'words',
            knowledge({
                concepts: [
                    concept('a', { targetWords: 10 }),
                    concept('b', { difficulty: 'hard' }),
                    concept('foreign', { topicId: 'other', difficulty: 'medium' }),
                ],
                ...words(9, 'a'),
            }),
        );
        expect(coverage.levels[0]).toMatchObject({
            ratio: 0.9,
            isCovered: true,
            missingConceptIds: ['a'],
        });
        expect(coverage.levels[1]).toMatchObject({ ratio: 1, isCovered: true });
        expect(coverage.recommended).toBe('hard');
    });

    test('a level with nothing to learn counts as covered but says that it does not apply', () => {
        const coverage = computeCoverage(
            'topic',
            'words',
            knowledge({
                concepts: [
                    concept('a'),
                    concept('grammar', { difficulty: 'medium', targetWords: 0 }),
                ],
                ...words(2, 'a'),
            }),
        );
        expect(coverage.levels.map(({ isApplicable }) => isApplicable)).toEqual([
            true,
            false,
            false,
        ]);
        expect(coverage.levels.every(({ isCovered }) => isCovered)).toBe(true);
        expect(coverage.recommended).toBeNull();
    });

    test('counts exercises for lessons and only variations for variations', () => {
        const k = knowledge({
            concepts: [concept('c')],
            exercises: [
                exercise('1', { conceptIds: ['c'] }),
                exercise('2', { conceptIds: ['c'], isVariation: true }),
                exercise('3', { conceptIds: ['c'], deletedAt: 1 }),
            ],
        });
        expect(computeCoverage('topic', 'lesson', k)).toMatchObject({ recommended: null });
        expect(computeCoverage('topic', 'variations', k).levels[0]?.ratio).toBe(0.5);
    });

    test('ignores deleted concepts, senses and orphaned senses', () => {
        const k = knowledge({
            concepts: [concept('c'), concept('old', { deletedAt: 1 })],
            entries: [entry('c0', { deletedAt: 1 }), entry('c1')],
            senses: [
                sense('orphan', 'c0', ['x'], { conceptIds: ['c'] }),
                sense('deleted', 'c1', ['x'], { conceptIds: ['c'], deletedAt: 1 }),
            ],
        });
        expect(computeCoverage('topic', 'words', k).levels[0]).toMatchObject({
            ratio: 0,
            missingConceptIds: ['c'],
        });
    });

    test('a topic without concepts is not covered at all', () => {
        const coverage = computeCoverage('topic', 'words', knowledge({}));
        expect(coverage.levels.every((level) => level.ratio === 0 && !level.isCovered)).toBe(true);
        expect(coverage.levels.every((level) => level.isApplicable)).toBe(true);
        expect(coverage.recommended).toBe('easy');
    });
});

describe('summarize', () => {
    test('is empty without data', () => {
        expect(summarize(knowledge({}), NOW)).toEqual({
            due: 0,
            fresh: 0,
            learned: 0,
            accuracy: null,
        });
    });

    test('counts due, new and learned items and the share of right answers', () => {
        const steady = [40, 35, 20].map((days) =>
            review(enEs('steady'), 'correct', NOW - days * DAY),
        );
        const k = knowledge({
            entries: [entry('a'), entry('b')],
            senses: [sense('steady', 'a', ['x']), sense('failed', 'b', ['y'])],
            exercises: [exercise('new')],
            reviews: [
                ...steady,
                review(enEs('failed'), 'wrong', NOW - DAY),
                review(enEs('deleted-item'), 'wrong', NOW - DAY, { isOverridden: true }),
            ],
        });
        // `fresh`: the new exercise and the Spanish-to-English side unlocked by `steady`.
        expect(summarize(k, NOW)).toEqual({ due: 1, fresh: 2, learned: 1, accuracy: 0.8 });
    });
});

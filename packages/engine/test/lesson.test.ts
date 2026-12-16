import { describe, expect, test } from 'bun:test';
import type { LessonMode, Review } from '@lp/contracts';
import { buildLesson, itemKey, type Knowledge, type LessonOptions } from '../src';
import {
    concept,
    DAY,
    edge,
    enEs,
    entry,
    esEn,
    exercise,
    exerciseRef,
    knowledge,
    NOW,
    review,
    seeded,
    sense,
    topic,
} from './fixtures';

const lesson = (k: Knowledge, over: Partial<LessonOptions> = {}) =>
    buildLesson(
        { mode: 'smart', topicId: null, size: 10, now: NOW, random: seeded(7), ...over },
        k,
    );
const ids = (k: Knowledge, over: Partial<LessonOptions> = {}) =>
    lesson(k, over).map((ref) => ref.itemId);

/** One sense per word, each with its own entry. */
const vocabulary = (words: string[], rows: Partial<Knowledge> = {}) =>
    knowledge({
        entries: words.map((word) => entry(word)),
        senses: words.map((word) => sense(word, word, [`${word}-es`])),
        ...rows,
    });
const practised = (id: string, daysAgo: number, verdict: Review['verdict'] = 'correct') =>
    review(enEs(id), verdict, NOW - daysAgo * DAY);

const modes: LessonMode[] = ['smart', 'topic', 'random', 'mistakes'];

describe('every mode', () => {
    const k = knowledge({
        topics: [topic('t')],
        entries: ['a', 'b', 'c', 'gone'].map((word) =>
            entry(word, word === 'gone' ? { deletedAt: 1 } : {}),
        ),
        senses: [
            ...['a', 'b', 'c', 'gone'].map((word) => sense(word, word, ['x'], { topicIds: ['t'] })),
            sense('deleted', 'a', ['x'], { topicIds: ['t'], deletedAt: 1 }),
        ],
        exercises: [
            exercise('ex', { topicIds: ['t'] }),
            exercise('deleted-ex', { topicIds: ['t'], deletedAt: 1 }),
        ],
        reviews: ['a', 'b', 'gone', 'deleted'].map((id) => practised(id, 2, 'wrong')),
    });

    test.each(modes)('%s is deterministic, without duplicates or deleted items', (mode) => {
        const refs = lesson(k, { mode, topicId: 't' });
        expect(refs).toEqual(lesson(k, { mode, topicId: 't' }));
        expect(refs.length).toBeGreaterThan(0);
        expect(new Set(refs.map(itemKey)).size).toBe(refs.length);
        expect(
            refs.filter((ref) => ['gone', 'deleted', 'deleted-ex'].includes(ref.itemId)),
        ).toEqual([]);
    });

    test.each(modes)('%s respects the size and is empty without items', (mode) => {
        expect(lesson(k, { mode, topicId: 't', size: 2 })).toHaveLength(2);
        expect(lesson(knowledge({}), { mode, topicId: 't' })).toEqual([]);
    });
});

describe('directions', () => {
    test('a new sense starts from English', () => {
        expect(lesson(vocabulary(['a']))).toEqual([enEs('a')]);
    });

    test('Spanish to English unlocks after a correct answer, not after a failure', () => {
        const withReview = (verdict: Review['verdict'], over = {}) =>
            lesson(vocabulary(['a'], { reviews: [{ ...practised('a', 1, verdict), ...over }] }));
        expect(withReview('wrong')).toEqual([enEs('a')]);
        expect(withReview('correct')).toContainEqual(esEn('a'));
        expect(withReview('wrong', { isOverridden: true })).toContainEqual(esEn('a'));
    });

    test('prefers other new items over both directions of one sense', () => {
        const k = vocabulary(['a', 'b'], { reviews: [practised('a', 30)] });
        expect(lesson(k, { size: 2 })).toEqual([enEs('a'), enEs('b')]);
    });
});

describe('smart', () => {
    test('puts overdue items first, the most forgotten one leading', () => {
        const k = vocabulary(['new', 'late', 'later'], {
            reviews: [practised('late', 10), practised('later', 60)],
        });
        expect(ids(k, { size: 2 })).toEqual(['later', 'late']);
    });

    test('prefers items of a weak concept over unrelated new ones', () => {
        const k = knowledge({
            concepts: [concept('weak')],
            exercises: [
                ...['x', 'y', 'z', 'w'].map((id) => exercise(id)),
                exercise('failed', { conceptIds: ['weak'] }),
                exercise('related', { conceptIds: ['weak'], difficulty: 'hard' }),
            ],
            reviews: [review(exerciseRef('failed'), 'wrong', NOW - 30 * DAY)],
        });
        expect(ids(k, { size: 2 }).sort()).toEqual(['failed', 'related']);
    });

    test.each([
        [
            'an edge between entries',
            { edges: [edge(['entry', 'entry-near'], ['entry', 'entry-failed'])] },
        ],
        ['an edge between senses', { edges: [edge(['sense', 'failed'], ['sense', 'near'])] }],
    ])('brings the neighbour of a recent failure through %s', (_name, rows) => {
        const k = vocabulary(['x', 'y', 'z', 'near', 'failed'], {
            ...rows,
            reviews: [practised('failed', 1, 'wrong')],
        });
        expect(ids(k, { size: 2 }).sort()).toEqual(['failed', 'near']);
    });

    test('ignores deleted edges', () => {
        const k = (deletedAt: number | null) =>
            vocabulary(['x', 'y', 'z', 'near', 'failed'], {
                edges: [edge(['sense', 'failed'], ['sense', 'near'], { deletedAt })],
                reviews: [practised('failed', 1, 'wrong')],
            });
        const picks = (deletedAt: number | null) =>
            new Set(
                Array.from({ length: 20 }, (_, seed) =>
                    ids(k(deletedAt), { size: 2, random: seeded(seed) }),
                ).flat(),
            );
        expect(picks(null).size).toBe(2);
        expect(picks(1).size).toBe(5);
    });

    test('an old failure no longer brings its neighbours', () => {
        const picksAfter = (daysAgo: number) => {
            const k = vocabulary(['x', 'y', 'near', 'failed'], {
                edges: [edge(['sense', 'failed'], ['sense', 'near'])],
                reviews: [practised('failed', daysAgo, 'wrong')],
            });
            const lessons = Array.from({ length: 20 }, (_, seed) =>
                ids(k, { size: 2, random: seeded(seed) }),
            );
            return new Set(lessons.flat());
        };
        expect(picksAfter(1)).toEqual(new Set(['failed', 'near']));
        expect(picksAfter(60)).toEqual(new Set(['failed', 'near', 'x', 'y']));
    });

    test('brings an item sharing the topic of a recent failure', () => {
        const k = vocabulary(['x', 'y', 'z']);
        k.exercises = [
            exercise('failed', { topicIds: ['t'] }),
            exercise('near', { topicIds: ['t'], difficulty: 'hard' }),
        ];
        k.reviews = [review(exerciseRef('failed'), 'wrong', NOW - DAY)];
        expect(ids(k, { size: 2 }).sort()).toEqual(['failed', 'near']);
    });

    test('leaves room for new items when many are related to a failure', () => {
        const related = Array.from({ length: 10 }, (_, i) => `related${i}`);
        const k = knowledge({
            concepts: [concept('weak')],
            exercises: [
                ...['failed', ...related].map((id) => exercise(id, { conceptIds: ['weak'] })),
                exercise('unrelated'),
            ],
            reviews: [review(exerciseRef('failed'), 'wrong', NOW - DAY)],
        });
        expect(ids(k, { size: 6 })).toContain('unrelated');
    });

    test('introduces easier new items first', () => {
        const k = knowledge({
            exercises: [
                exercise('h', { difficulty: 'hard' }),
                exercise('m', { difficulty: 'medium' }),
                exercise('e'),
            ],
        });
        expect(ids(k, { size: 2 })).toEqual(['e', 'm']);
    });

    test('falls back to the least retrievable items when nothing is due or new', () => {
        const refs = ['a', 'b', 'c'].map(exerciseRef);
        const k = knowledge({
            exercises: ['a', 'b', 'c'].map((id) => exercise(id)),
            reviews: refs.map((ref, i) => review(ref, 'correct', NOW - i * DAY)),
        });
        expect(ids(k, { size: 2 })).toEqual(['c', 'b']);
    });

    test('separates items of the same entry or concept', () => {
        const groups = ['p', 'p', 'p', 'q', 'q', 'r'];
        const exercises = groups.map((group, i) =>
            exercise(`${group}${i}`, { conceptIds: [group] }),
        );
        for (let seed = 0; seed < 50; seed++) {
            const order = ids(knowledge({ exercises }), { random: seeded(seed) }).map(
                (id) => id[0],
            );
            expect(order).toHaveLength(6);
            expect(order.some((group, i) => group === order[i + 1])).toBe(false);
        }
    });
});

describe('topic', () => {
    const k = vocabulary(['direct', 'outside']);
    k.concepts = [concept('c', { topicId: 't' })];
    k.senses[0]!.topicIds = ['t'];
    k.exercises = [exercise('by-concept', { conceptIds: ['c'] })];

    test('keeps items linked to the topic directly or through a concept', () => {
        expect(ids(k, { mode: 'topic', topicId: 't' }).sort()).toEqual(['by-concept', 'direct']);
    });

    test('is empty for an unknown or missing topic', () => {
        expect(ids(k, { mode: 'topic', topicId: 'none' })).toEqual([]);
        expect(ids(k, { mode: 'topic', topicId: null })).toEqual([]);
    });
});

describe('mistakes', () => {
    test('lists items whose latest answer is wrong, most recent first', () => {
        const k = vocabulary(['old', 'recent', 'fixed', 'disputed', 'unseen'], {
            reviews: [
                practised('recent', 1, 'wrong'),
                practised('old', 5, 'wrong'),
                practised('fixed', 4, 'wrong'),
                practised('fixed', 3, 'correct'),
                { ...practised('disputed', 2, 'wrong'), isOverridden: true },
            ],
        });
        expect(ids(k, { mode: 'mistakes' })).toEqual(['recent', 'old']);
    });

    test('only a later lesson fixes a mistake, not the retry inside its own lesson', () => {
        const inLesson = (
            id: string,
            daysAgo: number,
            verdict: Review['verdict'],
            lessonId: string,
        ) => ({ ...practised(id, daysAgo, verdict), lessonId });
        const k = vocabulary(['retried', 'later'], {
            reviews: [
                inLesson('retried', 2, 'wrong', 'l1'),
                inLesson('retried', 1.9, 'almost', 'l1'),
                inLesson('later', 3, 'wrong', 'l1'),
                inLesson('later', 1, 'correct', 'l2'),
            ],
        });
        expect(ids(k, { mode: 'mistakes' })).toEqual(['retried']);
    });
});

describe('random', () => {
    test('gives every item a similar chance', () => {
        const k = vocabulary(['a', 'b', 'c', 'd'], { reviews: [practised('a', 90, 'wrong')] });
        const random = seeded(3);
        const counts = new Map<string, number>();
        for (let i = 0; i < 4000; i++) {
            const [id] = ids(k, { mode: 'random', size: 1, random });
            counts.set(id!, (counts.get(id!) ?? 0) + 1);
        }
        expect(counts.size).toBe(4);
        for (const count of counts.values()) expect(Math.abs(count - 1000)).toBeLessThan(150);
    });
});

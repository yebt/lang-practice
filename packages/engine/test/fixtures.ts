import {
    emptyChanges,
    type Concept,
    type Edge,
    type Entry,
    type Exercise,
    type ItemRef,
    type Review,
    type Sense,
    type Topic,
} from '@lp/contracts';
import type { Knowledge } from '../src';

export const DAY = 86_400_000;
export const NOW = Date.UTC(2026, 0, 31);

const sync = { createdAt: 0, updatedAt: 0, deletedAt: null };

export const knowledge = (rows: Partial<Knowledge>): Knowledge => ({ ...emptyChanges(), ...rows });

export const topic = (id: string): Topic => ({ ...sync, id, slug: id, name: id });

export const concept = (id: string, over: Partial<Concept> = {}): Concept => ({
    ...sync,
    id,
    topicId: 'topic',
    label: id,
    difficulty: 'easy',
    targetWords: 2,
    targetExercises: 2,
    ...over,
});

export const entry = (english: string, over: Partial<Entry> = {}): Entry => ({
    ...sync,
    id: `entry-${english}`,
    english,
    kind: english.includes(' ') ? 'phrase' : 'word',
    ...over,
});

/** Belongs to `entry(english)`. */
export const sense = (
    id: string,
    english: string,
    translations: string[],
    over: Partial<Sense> = {},
): Sense => ({
    ...sync,
    id,
    entryId: `entry-${english}`,
    partOfSpeech: 'noun',
    translations,
    definition: null,
    exampleEn: null,
    exampleEs: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    source: 'manual',
    ...over,
});

export const exercise = (id: string, over: Partial<Exercise> = {}): Exercise => ({
    ...sync,
    id,
    type: 'fill_blank',
    prompt: 'She ___ happy',
    hint: null,
    answers: ['is'],
    options: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    senseIds: [],
    isVariation: false,
    source: 'ai',
    ...over,
});

export const edge = (
    from: [Edge['fromType'], string],
    to: [Edge['toType'], string],
    over: Partial<Edge> = {},
): Edge => ({
    ...sync,
    id: `${from.join(':')}>${to.join(':')}`,
    fromType: from[0],
    fromId: from[1],
    toType: to[0],
    toId: to[1],
    relation: 'confusable',
    ...over,
});

export const enEs = (itemId: string): ItemRef => ({
    itemType: 'sense',
    itemId,
    direction: 'en_es',
});
export const esEn = (itemId: string): ItemRef => ({
    itemType: 'sense',
    itemId,
    direction: 'es_en',
});
export const exerciseRef = (itemId: string): ItemRef => ({
    itemType: 'exercise',
    itemId,
    direction: 'none',
});

let reviewCount = 0;
export const review = (
    ref: ItemRef,
    verdict: Review['verdict'],
    reviewedAt: number,
    over: Partial<Review> = {},
): Review => ({
    ...sync,
    ...ref,
    id: `review-${String(++reviewCount).padStart(6, '0')}`,
    lessonId: null,
    prompt: 'prompt',
    answer: 'answer',
    expected: ['expected'],
    verdict,
    isOverridden: false,
    responseMs: 1000,
    reviewedAt,
    ...over,
});

/** Small reproducible generator (mulberry32). */
export const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

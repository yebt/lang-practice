import type { Entry, Review, Sense, Topic } from '@lp/contracts';

const base = { createdAt: 1, updatedAt: 1, deletedAt: null };

export const topic = (id: string, name: string, slug = name): Topic => ({
    ...base,
    id,
    name,
    slug,
});
export const entry = (id: string, english: string): Entry => ({
    ...base,
    id,
    english,
    kind: 'word',
});
export const sense = (id: string, entryId: string, over: Partial<Sense> = {}): Sense => ({
    ...base,
    id,
    entryId,
    partOfSpeech: 'noun',
    translations: ['llamada'],
    definition: null,
    exampleEn: null,
    exampleEs: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    source: 'manual',
    ...over,
});
export const review = (id: string, itemId: string, over: Partial<Review> = {}): Review => ({
    ...base,
    id,
    itemType: 'sense',
    itemId,
    direction: 'en_es',
    lessonId: 'l1',
    prompt: 'call',
    answer: 'x',
    expected: ['llamada'],
    verdict: 'correct',
    isOverridden: false,
    responseMs: 10,
    reviewedAt: 1,
    ...over,
});

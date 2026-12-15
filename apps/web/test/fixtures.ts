import type {
    AiAction,
    Entry,
    ModelOption,
    ModelSettings,
    Review,
    Sense,
    Topic,
} from '@lp/contracts';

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

export const modelOption = (id: string): ModelOption => ({
    id,
    name: `Model ${id}`,
    inputPrice: 1,
    outputPrice: 2,
    contextLength: 1000,
});
/** Chat models `a` (general) and `b`, embedding model `e`. */
export const modelSettings = (
    actionModels: Partial<Record<AiAction, string>> = {},
): ModelSettings => ({
    chatOptions: [modelOption('a'), modelOption('b')],
    embeddingOptions: [modelOption('e')],
    defaultModel: 'a',
    actionModels: {
        enrich: null,
        topics: null,
        words: null,
        lesson: null,
        variations: null,
        explain: null,
        ...actionModels,
    },
    embeddingModel: 'e',
});

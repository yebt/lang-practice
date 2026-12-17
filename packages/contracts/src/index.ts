import { z } from 'zod';

const id = z.string().min(1).max(64);
const text = z.string().trim().min(1).max(500);
const longText = z.string().max(4000);
const epochMs = z.number().int().nonnegative();

/** Fields every synced row carries. `updatedAt` decides last-write-wins; deletes are tombstones. */
const syncFields = { id, createdAt: epochMs, updatedAt: epochMs, deletedAt: epochMs.nullable() };

export const difficultySchema = z.enum(['easy', 'medium', 'hard']);
export const DIFFICULTIES = difficultySchema.options;
export const partOfSpeechSchema = z.enum([
    'noun',
    'verb',
    'adjective',
    'adverb',
    'pronoun',
    'preposition',
    'conjunction',
    'determiner',
    'interjection',
    'phrasal_verb',
    'idiom',
    'phrase',
    'other',
]);
export const sourceSchema = z.enum(['manual', 'ai']);

export const topicSchema = z.object({
    ...syncFields,
    /** Normalized name; the exact-match key when resolving a requested topic. */
    slug: text,
    name: text,
});

/** A teachable point of a topic's syllabus. Coverage is measured against its targets. */
export const conceptSchema = z.object({
    ...syncFields,
    topicId: id,
    label: text,
    difficulty: difficultySchema,
    targetWords: z.number().int().min(0).max(20),
    targetExercises: z.number().int().min(0).max(20),
});

export const entrySchema = z.object({
    ...syncFields,
    english: text,
    kind: z.enum(['word', 'phrase']),
});

/** One use of an entry (`call` noun, `call` verb). This is what gets practised, not the entry. */
export const senseSchema = z.object({
    ...syncFields,
    entryId: id,
    partOfSpeech: partOfSpeechSchema,
    /** Accepted Spanish translations, preferred one first. */
    translations: z.array(text).min(1).max(20),
    /** Short Spanish gloss; separates senses that share a part of speech. */
    definition: longText.nullable(),
    exampleEn: longText.nullable(),
    exampleEs: longText.nullable(),
    difficulty: difficultySchema,
    topicIds: z.array(id),
    conceptIds: z.array(id),
    source: sourceSchema,
});

export const nodeTypeSchema = z.enum(['topic', 'concept', 'entry', 'sense', 'exercise']);
export const edgeSchema = z.object({
    ...syncFields,
    fromType: nodeTypeSchema,
    fromId: id,
    toType: nodeTypeSchema,
    toId: id,
    relation: z.enum(['synonym', 'antonym', 'confusable', 'prerequisite', 'variation_of']),
});

export const exerciseSchema = z.object({
    ...syncFields,
    type: z.enum(['translate_to_en', 'translate_to_es', 'fill_blank', 'multiple_choice']),
    /** Spanish instruction or sentence. `fill_blank` marks the gap with `___`. */
    prompt: text,
    hint: longText.nullable(),
    /** Every accepted answer, preferred one first. */
    answers: z.array(text).min(1).max(20),
    /** Only for `multiple_choice`; contains the preferred answer. */
    options: z.array(text).max(8).nullable(),
    difficulty: difficultySchema,
    topicIds: z.array(id),
    conceptIds: z.array(id),
    senseIds: z.array(id),
    isVariation: z.boolean(),
    source: sourceSchema,
});

export const directionSchema = z.enum(['en_es', 'es_en', 'none']);
export const itemRefSchema = z.object({
    itemType: z.enum(['sense', 'exercise']),
    itemId: id,
    /** `none` for exercises. */
    direction: directionSchema,
});

export const lessonModeSchema = z.enum(['smart', 'topic', 'random', 'mistakes']);
export const lessonSchema = z.object({
    ...syncFields,
    title: text,
    mode: lessonModeSchema,
    topicId: id.nullable(),
    items: z.array(itemRefSchema).min(1).max(100),
    completedAt: epochMs.nullable(),
});

export const verdictSchema = z.enum(['correct', 'almost', 'wrong']);
/** One answer. Scheduling state is never stored: it is replayed from these rows. */
export const reviewSchema = z.object({
    ...syncFields,
    ...itemRefSchema.shape,
    lessonId: id.nullable(),
    /** Snapshot, so history and explanations survive edits to the item. */
    prompt: text,
    answer: z.string().max(1000),
    expected: z.array(text).min(1),
    verdict: verdictSchema,
    /** The learner disputed a `wrong` verdict and it counts as correct. */
    isOverridden: z.boolean(),
    responseMs: z.number().int().nonnegative(),
    reviewedAt: epochMs,
});

/** `id` equals the review's id: one explanation per answer. */
export const explanationSchema = z.object({
    ...syncFields,
    reviewId: id,
    summary: longText,
    rule: longText,
    examples: z.array(z.object({ en: longText, es: longText })).max(5),
    /** The model considers the answer valid despite the local verdict. */
    isAnswerAcceptable: z.boolean(),
});

export const changesSchema = z.object({
    topics: z.array(topicSchema),
    concepts: z.array(conceptSchema),
    entries: z.array(entrySchema),
    senses: z.array(senseSchema),
    edges: z.array(edgeSchema),
    exercises: z.array(exerciseSchema),
    lessons: z.array(lessonSchema),
    reviews: z.array(reviewSchema),
    explanations: z.array(explanationSchema),
});
export const TABLES = Object.keys(changesSchema.shape) as TableName[];
export const emptyChanges = (): Changes => ({
    topics: [],
    concepts: [],
    entries: [],
    senses: [],
    edges: [],
    exercises: [],
    lessons: [],
    reviews: [],
    explanations: [],
});

/** POST /api/sync */
export const syncRequestSchema = z.object({
    /** Null on first contact. A mismatch makes the server answer from cursor 0. */
    serverId: z.string().nullable(),
    cursor: z.number().int().nonnegative(),
    changes: changesSchema,
});
export const syncResponseSchema = z.object({
    serverId: z.string(),
    cursor: z.number().int().nonnegative(),
    changes: changesSchema,
    hasMore: z.boolean(),
});

/** GET /api/status */
export const statusSchema = z.object({
    isAiEnabled: z.boolean(),
    model: z.string().nullable(),
});

/** POST /api/ai/enrich: returns drafts, stores nothing. */
export const enrichRequestSchema = z.object({
    english: text,
    /** The learner's own translation, if any; must survive in a returned sense. */
    spanish: text.nullable(),
});
export const senseDraftSchema = senseSchema.pick({
    partOfSpeech: true,
    translations: true,
    definition: true,
    exampleEn: true,
    exampleEs: true,
    difficulty: true,
});
export const enrichResponseSchema = z.object({
    english: text,
    kind: entrySchema.shape.kind,
    senses: z.array(senseDraftSchema).min(1),
});

export const generationKindSchema = z.enum(['words', 'lesson', 'variations']);
export const levelCoverageSchema = z.object({
    difficulty: difficultySchema,
    /** 0..1 */
    ratio: z.number().min(0).max(1),
    isCovered: z.boolean(),
    /** False when the syllabus has nothing to learn here, which also counts as covered. */
    isApplicable: z.boolean(),
    missingConceptIds: z.array(id),
});
export const coverageSchema = z.object({
    kind: generationKindSchema,
    levels: z.array(levelCoverageSchema).length(3),
    /** First uncovered level; null when all are covered. */
    recommended: difficultySchema.nullable(),
});

/** POST /api/ai/topics/resolve: finds the topic, or creates it with its syllabus. */
export const resolveTopicRequestSchema = z.object({
    query: text,
    kind: generationKindSchema,
});
export const resolveTopicResponseSchema = z.object({
    topic: topicSchema,
    match: z.enum(['exact', 'semantic', 'created']),
    coverage: coverageSchema,
    /** Rows created on the server; the client merges them as already synced. */
    changes: changesSchema,
});

/** POST /api/ai/generate */
export const generateRequestSchema = z.object({
    topicId: id,
    kind: generationKindSchema,
    difficulty: difficultySchema,
    count: z.number().int().min(1).max(20),
    /** What the learner would like the content to be about; a preference, never a command. */
    instructions: z.string().trim().min(1).max(500).optional(),
});
export const generateResponseSchema = z.object({
    /** Includes a ready-to-start lesson for `lesson` and `variations`. */
    changes: changesSchema,
    lessonId: id.nullable(),
    skippedDuplicates: z.number().int().nonnegative(),
});

/** POST /api/ai/explain: takes the review itself, so it never depends on a prior sync. */
export const explainRequestSchema = z.object({ review: reviewSchema });
export const explainResponseSchema = z.object({ explanation: explanationSchema });

/** GET /api/graph/:type/:id?depth=1..3 */
export const graphResponseSchema = z.object({
    nodes: z.array(z.object({ type: nodeTypeSchema, id, label: z.string(), depth: z.number() })),
    edges: z.array(
        z.object({
            fromType: nodeTypeSchema,
            fromId: id,
            toType: nodeTypeSchema,
            toId: id,
            relation: z.string(),
        }),
    ),
});

/** Each AI action can use its own model. */
export const aiActionSchema = z.enum([
    'enrich',
    'topics',
    'words',
    'lesson',
    'variations',
    'explain',
]);
export const AI_ACTIONS = aiActionSchema.options;

export const errorCodeSchema = z.enum([
    'validation',
    'not_found',
    'ai_disabled',
    'ai_rejected',
    'ai_rate_limited',
    'ai_unavailable',
    'ai_invalid_output',
    'internal',
]);
export const errorResponseSchema = z.object({
    error: z.object({ code: errorCodeSchema, message: z.string() }),
});

/**
 * Content orders: the server prepares content in the background, outside sync. What a task stores
 * is ordinary rows, so clients receive it through /api/sync.
 */
export const contentAmountSchema = z.enum([
    /** One batch of about ten items per task. */
    'batch',
    /** Batches until the level is covered, up to a limit per task. */
    'cover',
]);
export const contentTaskKindSchema = z.enum(['syllabus', ...generationKindSchema.options]);
export const contentTaskStateSchema = z.enum([
    'queued',
    'running',
    'done',
    /** Nothing to do, such as a level the syllabus does not have; `note` says why. */
    'skipped',
    'failed',
    'cancelled',
]);
export const contentOrderStateSchema = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

/** POST /api/queue/orders. Sending the same `id` again returns the stored order. */
export const contentOrderRequestSchema = z.object({
    id,
    /** An existing topic, or the name of a new one. */
    topic: z.union([z.object({ id }), z.object({ name: text })]),
    kinds: z.array(generationKindSchema).min(1).max(3),
    difficulties: z.array(difficultySchema).min(1).max(3),
    amount: contentAmountSchema.default('batch'),
    instructions: z.string().trim().max(500).nullable().default(null),
});

const errorBodySchema = errorResponseSchema.shape.error;

export const contentTaskSchema = z.object({
    id,
    kind: contentTaskKindSchema,
    /** Null for the syllabus. */
    difficulty: difficultySchema.nullable(),
    state: contentTaskStateSchema,
    /** Failed runs so far; transient failures retry by themselves a few times. */
    attempts: z.number().int().nonnegative(),
    /** When a queued task retries after a transient failure; null when it is not waiting. */
    retryAt: epochMs.nullable(),
    error: errorBodySchema.nullable(),
    note: z.string().nullable(),
    /** Words or exercises stored so far. */
    items: z.number().int().nonnegative(),
    lessonIds: z.array(id),
    startedAt: epochMs.nullable(),
    finishedAt: epochMs.nullable(),
    /** Usual duration of one round with the current model, from measured calls; null without data. */
    estimatedMs: z.number().int().nonnegative().nullable(),
});
export const contentOrderSchema = z.object({
    id,
    /** `id` is null until the syllabus task creates or finds the topic. */
    topic: z.object({ id: id.nullable(), name: text }),
    kinds: z.array(generationKindSchema),
    difficulties: z.array(difficultySchema),
    amount: contentAmountSchema,
    instructions: z.string().nullable(),
    state: contentOrderStateSchema,
    /** Tasks that ended as done or skipped, out of all of them. */
    progress: z.object({
        finished: z.number().int().nonnegative(),
        total: z.number().int().nonnegative(),
    }),
    /** The error of the first failed task. */
    error: errorBodySchema.nullable(),
    createdAt: epochMs,
    cancelledAt: epochMs.nullable(),
    tasks: z.array(contentTaskSchema),
});
/** GET /api/queue/orders, newest first. */
export const contentOrdersResponseSchema = z.object({ orders: z.array(contentOrderSchema) });

/** Measured durations of the calls to one model for one action. */
export const aiTimingSchema = z.object({
    model: z.string(),
    action: aiActionSchema,
    isFree: z.boolean(),
    count: z.number().int().nonnegative(),
    /** Null until a call was measured. */
    medianMs: z.number().int().nonnegative().nullable(),
    p90Ms: z.number().int().nonnegative().nullable(),
});
/** GET /api/queue/timings */
export const aiTimingsResponseSchema = z.object({
    /** One per action, with the model the settings choose for it now. */
    current: z.array(aiTimingSchema),
    /** Every measured model and action. */
    measured: z.array(aiTimingSchema),
});

const modelId = z.string().trim().min(1).max(200);
export const modelOptionSchema = z.object({
    id: modelId,
    name: text,
    /** USD per million tokens; null when OpenRouter does not publish a fixed price. */
    inputPrice: z.number().nonnegative().nullable(),
    outputPrice: z.number().nonnegative().nullable(),
    contextLength: z.number().int().nonnegative().nullable(),
});

/** PUT /api/settings/models: replaces the whole selection. Every chosen id must be an option. */
export const modelSettingsSchema = z.object({
    /** Models the learner added to choose from. */
    chatOptions: z.array(modelOptionSchema).min(1).max(50),
    embeddingOptions: z.array(modelOptionSchema).min(1).max(20),
    defaultModel: modelId,
    /** Null follows `defaultModel`. */
    actionModels: z.record(aiActionSchema, modelId.nullable()),
    embeddingModel: modelId,
});

/** GET /api/settings, and the response of every write below it. Never carries the key. */
export const settingsSchema = z.object({
    apiKey: z.object({
        /** A key saved in the app wins over the one in the environment. */
        source: z.enum(['app', 'environment']).nullable(),
        lastFour: z.string().max(4).nullable(),
    }),
    models: modelSettingsSchema,
});

/** PUT /api/settings/api-key: checked with OpenRouter before it is stored. DELETE removes it. */
export const saveApiKeyRequestSchema = z.object({
    apiKey: z
        .string()
        .trim()
        .min(10)
        .max(500)
        .regex(/^[\x21-\x7e]+$/),
});

/** GET /api/settings/models/search?kind=chat&q=haiku */
export const modelSearchRequestSchema = z.object({
    kind: z.enum(['chat', 'embedding']),
    q: z.string().trim().max(100).default(''),
});
export const modelSearchResponseSchema = z.object({
    /** Best matches first. `chat` lists only models able to answer with structured outputs. */
    models: z.array(modelOptionSchema).max(30),
});

/**
 * Content written outside the app, usually by a chat model following the template the app gives,
 * and brought in by the learner as text or as a file. Read on the device, never sent as it is.
 * Chat models are loose with details, so names may come in Spanish and optional fields be absent.
 */
export const IMPORT_FORMAT = 'cuaderno-ingles';
export const IMPORT_VERSION = 1;

const plainKey = (value: string): string =>
    value
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');

const DIFFICULTY_ALIASES = new Map<string, Difficulty>([
    ...(['facil', 'basico', 'basica', 'principiante', 'a1', 'a2'] as const).map(
        (name) => [name, 'easy'] as const,
    ),
    ...(['medio', 'media', 'intermedio', 'intermedia', 'b1', 'b2'] as const).map(
        (name) => [name, 'medium'] as const,
    ),
    ...(['dificil', 'avanzado', 'avanzada', 'c1', 'c2'] as const).map(
        (name) => [name, 'hard'] as const,
    ),
]);
const PART_OF_SPEECH_ALIASES = new Map<string, PartOfSpeech>([
    ['sustantivo', 'noun'],
    ['nombre', 'noun'],
    ['n', 'noun'],
    ['s', 'noun'],
    ['verbo', 'verb'],
    ['v', 'verb'],
    ['adjetivo', 'adjective'],
    ['adj', 'adjective'],
    ['adverbio', 'adverb'],
    ['adv', 'adverb'],
    ['pronombre', 'pronoun'],
    ['pron', 'pronoun'],
    ['preposicion', 'preposition'],
    ['prep', 'preposition'],
    ['conjuncion', 'conjunction'],
    ['conj', 'conjunction'],
    ['determinante', 'determiner'],
    ['articulo', 'determiner'],
    ['article', 'determiner'],
    ['det', 'determiner'],
    ['interjeccion', 'interjection'],
    ['interj', 'interjection'],
    ['verbo_compuesto', 'phrasal_verb'],
    ['verbo_frasal', 'phrasal_verb'],
    ['modismo', 'idiom'],
    ['frase', 'phrase'],
    ['expresion', 'phrase'],
    ['otro', 'other'],
]);

/** The known part of speech a name stands for, in English or Spanish; null for any other text. */
export function readPartOfSpeech(name: string): PartOfSpeech | null {
    const key = plainKey(name);
    const known = partOfSpeechSchema.safeParse(key);
    return known.success ? known.data : (PART_OF_SPEECH_ALIASES.get(key) ?? null);
}

const importDifficulty = z.preprocess((value) => {
    if (typeof value !== 'string') return value ?? 'easy';
    const key = plainKey(value);
    return DIFFICULTY_ALIASES.get(key) ?? key;
}, difficultySchema);
/** A grammatical category the app does not know is kept as `other` instead of losing the word. */
const importPartOfSpeech = z.preprocess(
    (value) => (typeof value === 'string' && readPartOfSpeech(value)) || 'other',
    partOfSpeechSchema,
);
const importText = z.string().trim().min(1).max(500);
const importNote = z.preprocess((value) => value ?? null, z.string().max(4000).nullable());
/** A single text where a list was expected is taken as a list of one. */
const importList = z.preprocess(
    (value) => (typeof value === 'string' ? [value] : (value ?? [])),
    z.array(z.string().max(500)).max(50),
);

export const importConceptSchema = z.object({
    label: z.string().trim().min(1).max(120),
    difficulty: importDifficulty,
});
export const importSenseSchema = z.object({
    partOfSpeech: importPartOfSpeech,
    /** Spanish, preferred one first. */
    translations: importList,
    definition: importNote,
    exampleEn: importNote,
    exampleEs: importNote,
    difficulty: importDifficulty,
});
export const importWordSchema = z.object({
    english: importText,
    /** Labels of the topic's concepts that the word teaches. */
    concepts: importList,
    senses: z.array(importSenseSchema).min(1).max(10),
});
export const importExerciseSchema = z.object({
    type: z.preprocess(
        (value) => (typeof value === 'string' ? plainKey(value) : value),
        exerciseSchema.shape.type,
    ),
    prompt: importText,
    hint: importNote,
    answers: importList,
    options: z.preprocess((value) => value ?? null, z.array(z.string().max(500)).nullable()),
    concepts: importList,
    isVariation: z.preprocess((value) => value ?? false, z.boolean()),
});
export const importLessonSchema = z.object({
    title: z.preprocess((value) => value ?? null, z.string().trim().max(200).nullable()),
    /** Of every exercise in it. */
    difficulty: importDifficulty,
    exercises: z.array(importExerciseSchema).min(1),
});
export const importTopicSchema = z.object({
    name: z.string().trim().min(1).max(120),
    concepts: z.array(importConceptSchema).default([]),
    words: z.array(importWordSchema).default([]),
    lessons: z.array(importLessonSchema).default([]),
});
export const importFileSchema = z.object({
    format: z.literal(IMPORT_FORMAT).default(IMPORT_FORMAT),
    version: z.literal(IMPORT_VERSION).default(IMPORT_VERSION),
    topics: z.array(importTopicSchema),
});

export type Difficulty = z.infer<typeof difficultySchema>;
export type PartOfSpeech = z.infer<typeof partOfSpeechSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type Concept = z.infer<typeof conceptSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type Sense = z.infer<typeof senseSchema>;
export type SenseDraft = z.infer<typeof senseDraftSchema>;
export type NodeType = z.infer<typeof nodeTypeSchema>;
export type Edge = z.infer<typeof edgeSchema>;
export type Exercise = z.infer<typeof exerciseSchema>;
export type Direction = z.infer<typeof directionSchema>;
export type ItemRef = z.infer<typeof itemRefSchema>;
export type LessonMode = z.infer<typeof lessonModeSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
export type Verdict = z.infer<typeof verdictSchema>;
export type Review = z.infer<typeof reviewSchema>;
export type Explanation = z.infer<typeof explanationSchema>;
export type Changes = z.infer<typeof changesSchema>;
export type TableName = keyof Changes;
export type SyncRequest = z.infer<typeof syncRequestSchema>;
export type SyncResponse = z.infer<typeof syncResponseSchema>;
export type Status = z.infer<typeof statusSchema>;
export type EnrichRequest = z.infer<typeof enrichRequestSchema>;
export type EnrichResponse = z.infer<typeof enrichResponseSchema>;
export type GenerationKind = z.infer<typeof generationKindSchema>;
export type LevelCoverage = z.infer<typeof levelCoverageSchema>;
export type Coverage = z.infer<typeof coverageSchema>;
export type ResolveTopicRequest = z.infer<typeof resolveTopicRequestSchema>;
export type ResolveTopicResponse = z.infer<typeof resolveTopicResponseSchema>;
export type GenerateRequest = z.infer<typeof generateRequestSchema>;
export type GenerateResponse = z.infer<typeof generateResponseSchema>;
export type ExplainRequest = z.infer<typeof explainRequestSchema>;
export type ExplainResponse = z.infer<typeof explainResponseSchema>;
export type GraphResponse = z.infer<typeof graphResponseSchema>;
export type AiAction = z.infer<typeof aiActionSchema>;
export type ModelOption = z.infer<typeof modelOptionSchema>;
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type SaveApiKeyRequest = z.infer<typeof saveApiKeyRequestSchema>;
export type ModelSearchRequest = z.infer<typeof modelSearchRequestSchema>;
export type ModelSearchResponse = z.infer<typeof modelSearchResponseSchema>;
export type ImportConcept = z.infer<typeof importConceptSchema>;
export type ImportWord = z.infer<typeof importWordSchema>;
export type ImportExercise = z.infer<typeof importExerciseSchema>;
export type ImportLesson = z.infer<typeof importLessonSchema>;
export type ImportTopic = z.infer<typeof importTopicSchema>;
export type ImportFile = z.infer<typeof importFileSchema>;
export type ErrorCode = z.infer<typeof errorCodeSchema>;
export type ContentAmount = z.infer<typeof contentAmountSchema>;
export type ContentTaskKind = z.infer<typeof contentTaskKindSchema>;
export type ContentTaskState = z.infer<typeof contentTaskStateSchema>;
export type ContentOrderState = z.infer<typeof contentOrderStateSchema>;
export type ContentOrderRequest = z.infer<typeof contentOrderRequestSchema>;
export type ContentTask = z.infer<typeof contentTaskSchema>;
export type ContentOrder = z.infer<typeof contentOrderSchema>;
export type ContentOrdersResponse = z.infer<typeof contentOrdersResponseSchema>;
export type AiTiming = z.infer<typeof aiTimingSchema>;
export type AiTimingsResponse = z.infer<typeof aiTimingsResponseSchema>;

/** Works in insecure contexts (phone over LAN http), where `crypto.randomUUID` is missing. */
export function newId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return [8, 12, 16, 20].reduceRight((s, i) => `${s.slice(0, i)}-${s.slice(i)}`, hex);
}

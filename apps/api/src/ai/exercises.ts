import {
    emptyChanges,
    exerciseSchema,
    newId,
    type Changes,
    type Concept,
    type Difficulty,
    type Exercise,
    type GenerateRequest,
    type Lesson,
    type Sense,
    type Topic,
} from '@lp/contracts';
import {
    checkExercise,
    cleanList,
    conceptMastery,
    textKey,
    type ExerciseContent,
} from '@lp/engine';
import { z } from 'zod';
import { type Batch, isEnough, runBatches, splitBatches } from './batches';
import { OutputRejected } from './completion';
import { rowFields, type AiContext } from './context';
import {
    Aliases,
    areCovered,
    focusConcepts,
    requireTopic,
    stillIn,
    type GenerationJob,
    type GenerationOutcome,
} from './generation';
import { RowLinks } from './links';
import { LESSON_PROMPT, VARIATIONS_PROMPT } from './prompts';
import {
    cosineSimilarity,
    embedQuietly,
    EXERCISE_DUPLICATE_SIMILARITY,
    nearestQuietly,
} from './similarity';

const MASTERED = 0.8;
const MAX_MASTERED = 20;
const MAX_VOCABULARY = 40;
const MAX_SOURCES = 20;
const MAX_EXISTING = 60;
const NEAREST_EXERCISES = 5;
/** From this size on, a lesson with a single type of exercise is sent back. */
const MIN_COUNT_TO_MIX = 4;

const LEVEL_NAMES: Record<Difficulty, string> = {
    easy: 'fácil',
    medium: 'intermedio',
    hard: 'difícil',
};

const outputSchema = z.object({
    exercises: z.array(
        z.object({
            type: exerciseSchema.shape.type,
            prompt: z.string(),
            hint: z.string().nullable(),
            answers: z.array(z.string()),
            options: z.array(z.string()).nullable(),
            concepts: z.array(z.string()),
            senses: z.array(z.string()),
            variationOf: z.string().nullable(),
        }),
    ),
});
type RawExercise = z.infer<typeof outputSchema>['exercises'][number];

/** Aliases only mean something inside their batch, so drafts carry ids. */
interface Draft {
    content: ExerciseContent;
    conceptIds: string[];
    senseIds: string[];
    sourceId: string | undefined;
}

/** `lesson` teaches what the syllabus still misses; `variations` recombine what is mastered. */
export async function generateExercises(job: GenerationJob): Promise<GenerationOutcome> {
    const { ctx, userId, request, signal, rejected } = job;
    const isVariation = request.kind === 'variations';
    const before = ctx.store.snapshot(userId);
    const topic = requireTopic(before, request.topicId);
    const { anchors, mastered } = isVariation
        ? variationConcepts(request, before)
        : { anchors: focusConcepts(request, before), mastered: [] };

    const senses = new Aliases('s', pickVocabulary(request, before));
    const entries = new Map(before.entries.map((entry) => [entry.id, entry.english]));

    async function write(batch: Batch): Promise<Draft[]> {
        const concepts = new Aliases('c', [...batch.concepts, ...mastered]);
        const sources = new Aliases('x', isVariation ? pickSources(concepts.rows, before) : []);
        const listed = concepts.describe(({ label }) => ({ label }));
        const written = await ctx.complete({
            name: 'exercises',
            schema: outputSchema,
            system: isVariation ? VARIATIONS_PROMPT : LESSON_PROMPT,
            data: {
                topic: topic.name,
                difficulty: request.difficulty,
                count: batch.asked,
                ...(isVariation
                    ? {
                          topicConcepts: listed.slice(0, batch.concepts.length),
                          masteredConcepts: listed.slice(batch.concepts.length),
                          sources: sources.describe(({ prompt, answers }) => ({
                              prompt,
                              answer: answers[0]!,
                          })),
                      }
                    : { concepts: listed }),
                vocabulary: senses.describe((sense) => ({
                    english: entries.get(sense.entryId)!,
                    spanish: sense.translations.slice(0, 3),
                })),
                existing: cleanList([
                    ...rejected,
                    ...existingExercises(
                        before,
                        topic.id,
                        new Set(sources.rows.map(({ id }) => id)),
                    ),
                ]),
                ...(request.instructions && { preference: request.instructions }),
            },
            signal,
            batch: batch.name,
            check: (output, isFinal) =>
                checkExercises(output.exercises, batch, request, ctx.random, isFinal),
        });
        return written.map(({ raw, content }) => ({
            content,
            conceptIds: concepts.resolve(raw.concepts),
            senseIds: senses.resolve(raw.senses),
            sourceId: sources.resolve([raw.variationOf ?? ''])[0],
        }));
    }
    const drafts = await runBatches(splitBatches(request.count, anchors), signal, write);
    const vectors = await embedQuietly(
        ctx,
        drafts.map((draft) => describeExercise(draft.content)),
    );

    // From here to `apply` there must be no await: the plan depends on this snapshot.
    const k = ctx.store.snapshot(userId);
    requireTopic(k, topic.id);
    const { fresh, repeated } = dropDuplicates(ctx, userId, drafts, vectors, k);
    const kept = fresh.slice(0, request.count);
    const now = ctx.now();
    const changes = emptyChanges();
    const links = new RowLinks<Exercise>(now);
    for (const { draft, stored } of repeated) {
        // A plain exercise would not count as a variation, so linking it would achieve nothing.
        if (!stored || (isVariation && !stored.isVariation)) continue;
        const conceptIds = stillIn(k.concepts, draft.conceptIds);
        links.add(stored, topicsOf(topic, conceptIds, k), conceptIds);
    }
    for (const draft of kept) {
        const conceptIds = stillIn(k.concepts, draft.conceptIds);
        const exercise: Exercise = {
            ...rowFields(newId(), now),
            ...draft.content,
            difficulty: request.difficulty,
            topicIds: topicsOf(topic, conceptIds, k),
            conceptIds,
            senseIds: stillIn(k.senses, draft.senseIds),
            isVariation,
            source: 'ai',
        };
        changes.exercises.push(exercise);
        const [sourceId] = stillIn(k.exercises, draft.sourceId ? [draft.sourceId] : []);
        if (!sourceId) continue;
        changes.edges.push({
            ...rowFields(newId(), now),
            fromType: 'exercise',
            fromId: exercise.id,
            toType: 'exercise',
            toId: sourceId,
            relation: 'variation_of',
        });
    }
    changes.exercises.push(...links.rows);
    const duplicates = repeated.map(({ draft }) => describeExercise(draft.content));
    if (changes.exercises.length === 0) return { changes: null, isComplete: false, duplicates };

    ctx.store.apply(userId, changes);
    const isComplete = kept.length > 0 || areCovered(anchors, request, ctx.store.snapshot(userId));
    return { changes, isComplete, duplicates };
}

/** Lesson with the generated exercises, new ones first. */
export function buildGeneratedLesson(
    topic: Topic,
    request: GenerateRequest,
    exercises: Exercise[],
    now: number,
): Lesson {
    const level = LEVEL_NAMES[request.difficulty];
    const suffix = request.kind === 'variations' ? `variaciones, ${level}` : level;
    return {
        ...rowFields(newId(), now),
        title: `${topic.name.slice(0, 400)} (${suffix})`,
        mode: 'topic',
        topicId: topic.id,
        items: exercises
            .toSorted((a, b) => b.createdAt - a.createdAt)
            .slice(0, request.count)
            .map(({ id }) => ({ itemType: 'exercise', itemId: id, direction: 'none' })),
        completedAt: null,
    };
}

/**
 * Every variation needs an anchor in the requested topic, or it would not count for it: its
 * mastered concepts when there are any, otherwise the ones of the requested level.
 */
function variationConcepts(
    request: GenerateRequest,
    k: Changes,
): { anchors: Concept[]; mastered: Concept[] } {
    const mastery = conceptMastery(k);
    const mastered = k.concepts
        .filter((concept) => (mastery.get(concept.id) ?? 0) >= MASTERED)
        .sort((a, b) => mastery.get(b.id)! - mastery.get(a.id)!);
    const focus = focusConcepts(request, k);
    const masteredIds = new Set(mastered.map((concept) => concept.id));
    const anchors =
        [
            focus.filter((concept) => masteredIds.has(concept.id)),
            mastered.filter(
                (concept) =>
                    concept.topicId === request.topicId &&
                    concept.difficulty === request.difficulty,
            ),
        ].find((concepts) => concepts.length > 0) ?? focus;
    const anchorIds = new Set(anchors.map((concept) => concept.id));
    return {
        anchors,
        mastered: mastered.filter((concept) => !anchorIds.has(concept.id)).slice(0, MAX_MASTERED),
    };
}

/** Lessons prefer words of the topic; variations, words of that level answered well before. */
function pickVocabulary({ topicId, kind, difficulty }: GenerateRequest, k: Changes): Sense[] {
    const entryIds = new Set(k.entries.map((entry) => entry.id));
    const senses = k.senses.filter((sense) => entryIds.has(sense.entryId));
    const ofLevel = senses.filter((sense) => sense.difficulty === difficulty);
    if (kind === 'variations') {
        const answeredWell = new Set(
            k.reviews
                .filter((review) => review.verdict !== 'wrong' || review.isOverridden)
                .map((review) => review.itemId),
        );
        const known = ofLevel.filter((sense) => answeredWell.has(sense.id));
        return (known.length > 0 ? known : ofLevel).slice(0, MAX_VOCABULARY);
    }
    const ofTopic = senses.filter((sense) => sense.topicIds.includes(topicId));
    return [...new Set([...ofTopic, ...ofLevel])].slice(0, MAX_VOCABULARY);
}

function pickSources(concepts: Concept[], k: Changes): Exercise[] {
    const ids = new Set(concepts.map((concept) => concept.id));
    return k.exercises
        .filter((exercise) => exercise.conceptIds.some((id) => ids.has(id)))
        .slice(0, MAX_SOURCES);
}

function existingExercises(k: Changes, topicId: string, listed: Set<string>): string[] {
    return k.exercises
        .filter((exercise) => exercise.topicIds.includes(topicId) && !listed.has(exercise.id))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, MAX_EXISTING)
        .map(describeExercise);
}

/** Same text the core indexes for an exercise, so vectors are comparable. */
const describeExercise = ({ prompt, answers }: Pick<Exercise, 'prompt' | 'answers'>): string =>
    `${prompt}: ${answers[0]}`;

function checkExercises(
    written: RawExercise[],
    batch: Batch,
    request: GenerateRequest,
    random: () => number,
    isFinal: boolean,
): { raw: RawExercise; content: ExerciseContent }[] {
    const drafts = written.flatMap((raw) => {
        const content = checkExercise(raw, random);
        return content ? [{ raw, content }] : [];
    });
    const issues: string[] = [];
    if (drafts.length === 0 || !isEnough(drafts.length, batch)) {
        issues.push(
            `Only ${drafts.length} of ${written.length} exercises follow the rules: one ___ in fill_blank, 3 or 4 different options with a single correct one, prompts without the answer, and the right language on each side.`,
        );
    }
    const types = new Set(drafts.map((draft) => draft.content.type));
    // Counted on the whole lesson: two batches of the same single type would not be mixed.
    if (request.count >= MIN_COUNT_TO_MIX && types.size === 1) {
        issues.push('Mix the four exercise types.');
    }
    if (issues.length > 0 && (!isFinal || drafts.length === 0)) throw new OutputRejected(issues);
    return drafts;
}

/** A prompt alone is not an identity: "Elige la forma correcta" has many different answers. */
const identities = ({ prompt, answers }: Pick<Exercise, 'prompt' | 'answers'>): string[] =>
    answers.map((answer) => `${textKey(prompt)}|${textKey(answer)}`);

function dropDuplicates(
    ctx: AiContext,
    userId: string,
    drafts: Draft[],
    vectors: Float32Array[] | null,
    k: Changes,
): { fresh: Draft[]; repeated: { draft: Draft; stored: Exercise | null }[] } {
    const storedByKey = new Map(
        k.exercises.flatMap((exercise) => identities(exercise).map((key) => [key, exercise])),
    );
    const storedById = new Map(k.exercises.map((exercise) => [exercise.id, exercise]));
    const seen = new Set<string>();
    const accepted: { type: Exercise['type']; vector: Float32Array }[] = [];
    const fresh: Draft[] = [];
    const repeated: { draft: Draft; stored: Exercise | null }[] = [];

    drafts.forEach((draft, index) => {
        // The same sentence in another type practises something else, so near ones must match.
        const { type } = draft.content;
        const keys = identities(draft.content);
        const vector = vectors?.[index];
        const key = keys.find((candidate) => storedByKey.has(candidate));
        const near =
            vector &&
            nearestQuietly(ctx, userId, 'exercise', vector, NEAREST_EXERCISES).find(
                ({ id, similarity }) =>
                    storedById.get(id)?.type === type &&
                    similarity >= EXERCISE_DUPLICATE_SIMILARITY,
            );
        const stored = (key && storedByKey.get(key)) || (near && storedById.get(near.id)) || null;
        const isRepeatedHere =
            keys.some((candidate) => seen.has(candidate)) ||
            accepted.some(
                (other) =>
                    vector !== undefined &&
                    other.type === type &&
                    cosineSimilarity(other.vector, vector) >= EXERCISE_DUPLICATE_SIMILARITY,
            );
        if (stored || isRepeatedHere) {
            repeated.push({ draft, stored });
            return;
        }
        for (const candidate of keys) seen.add(candidate);
        if (vector) accepted.push({ type, vector });
        fresh.push(draft);
    });
    return { fresh, repeated };
}

/** A variation that combines topics counts for all of them. */
function topicsOf(topic: Topic, conceptIds: string[], k: Changes): string[] {
    const live = new Set(k.topics.map((row) => row.id));
    const ofConcepts = k.concepts
        .filter((concept) => conceptIds.includes(concept.id) && live.has(concept.topicId))
        .map((concept) => concept.topicId);
    return [...new Set([topic.id, ...ofConcepts])];
}

import {
    DIFFICULTIES,
    difficultySchema,
    emptyChanges,
    newId,
    type Changes,
    type Concept,
    type Edge,
    type ResolveTopicRequest,
    type ResolveTopicResponse,
    type Topic,
} from '@lp/contracts';
import { computeCoverage, slugify } from '@lp/engine';
import { z } from 'zod';
import { OutputRejected } from './completion';
import { rowFields, type AiContext } from './context';
import { AiError } from './errors';
import { SYLLABUS_PROMPT } from './prompts';
import { embedQuietly, nearestQuietly, TOPIC_MATCH_SIMILARITY } from './similarity';
import { createSingleFlight } from './single-flight';
import { textKey, uniqueBy } from './text';

const MAX_TARGET = 20;
const MAX_CONCEPTS = 15;
const MAX_LABEL = 120;

const outputSchema = z.object({
    name: z.string(),
    focus: z.enum(['grammar', 'vocabulary', 'mixed']),
    concepts: z.array(
        z.object({
            alias: z.string(),
            label: z.string(),
            difficulty: difficultySchema,
            targetWords: z.number(),
            targetExercises: z.number(),
            prerequisites: z.array(z.string()),
        }),
    ),
});
type Syllabus = z.infer<typeof outputSchema>;
type Resolution = Omit<ResolveTopicResponse, 'coverage'>;

export function createTopicResolver(ctx: AiContext) {
    const share = createSingleFlight<Resolution>();

    // Takes no request signal: the execution may be shared with requests that are still open.
    async function resolve(userId: string, query: string, slug: string): Promise<Resolution> {
        const found = await find(userId, query, slug);
        const snapshot = ctx.store.snapshot(userId);
        if (found && hasConcepts(snapshot, found.topic.id)) {
            return { ...found, changes: emptyChanges() };
        }

        const syllabus = await ctx.complete({
            name: 'syllabus',
            schema: outputSchema,
            system: SYLLABUS_PROMPT,
            data: { requestedTopic: found?.topic.name ?? query },
            check: checkSyllabus,
        });

        // The model took seconds: another request or a sync may have created the topic meanwhile.
        // From here to `apply` there must be no await.
        const fresh = ctx.store.snapshot(userId);
        const existing =
            fresh.topics.find((topic) => topic.id === found?.topic.id) ??
            findExact(fresh.topics, slug) ??
            findExact(fresh.topics, slugify(syllabus.name));
        if (existing && hasConcepts(fresh, existing.id)) {
            return {
                topic: existing,
                match: found?.match ?? 'semantic',
                changes: emptyChanges(),
            };
        }
        const now = ctx.now();
        const topic = existing ?? { ...rowFields(newId(), now), slug, name: syllabus.name };
        const changes: Changes = {
            ...emptyChanges(),
            topics: existing ? [] : [topic],
            ...buildSyllabus(topic.id, syllabus, now),
        };
        ctx.store.apply(userId, changes);
        const match = existing ? (found?.match ?? 'semantic') : 'created';
        return { topic, match, changes };
    }

    async function find(
        userId: string,
        query: string,
        slug: string,
    ): Promise<{ topic: Topic; match: 'exact' | 'semantic' } | null> {
        const exact = findExact(ctx.store.snapshot(userId).topics, slug);
        if (exact) return { topic: exact, match: 'exact' };
        const [vector] = (await embedQuietly(ctx, [query])) ?? [];
        if (!vector) return null;
        const [nearest] = nearestQuietly(ctx, userId, 'topic', vector, 1);
        if (!nearest || nearest.similarity < TOPIC_MATCH_SIMILARITY) return null;
        const topic = ctx.store.snapshot(userId).topics.find((row) => row.id === nearest.id);
        return topic ? { topic, match: 'semantic' } : null;
    }

    return async (
        userId: string,
        { query, kind }: ResolveTopicRequest,
    ): Promise<ResolveTopicResponse> => {
        const slug = slugify(query);
        if (!slug) throw new AiError('validation', 400, 'Escribe un tema con letras o números.');
        const resolution = await share(JSON.stringify([userId, slug]), () =>
            resolve(userId, query, slug),
        );
        const coverage = computeCoverage(resolution.topic.id, kind, ctx.store.snapshot(userId));
        return { ...resolution, coverage };
    };
}

const findExact = (topics: Topic[], slug: string): Topic | undefined =>
    topics.find((topic) => topic.slug === slug) ??
    topics.find((topic) => slugify(topic.name) === slug);

const hasConcepts = (k: Changes, topicId: string): boolean =>
    k.concepts.some((concept) => concept.topicId === topicId);

const clampTarget = (target: number): number =>
    Math.min(MAX_TARGET, Math.max(0, Math.round(target)));

function checkSyllabus(output: Syllabus, isFinal: boolean): Syllabus {
    const name = output.name.trim().slice(0, MAX_LABEL);
    const concepts = uniqueBy(
        output.concepts
            .map((concept) => ({
                ...concept,
                label: concept.label.trim().slice(0, MAX_LABEL),
                targetWords: clampTarget(concept.targetWords),
                targetExercises: clampTarget(concept.targetExercises),
            }))
            .filter((c) => c.label !== '' && c.targetWords + c.targetExercises > 0),
        (concept) => textKey(concept.label),
    )
        .slice(0, MAX_CONCEPTS)
        .sort((a, b) => DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty));
    if (!slugify(name) || concepts.length === 0) {
        throw new OutputRejected(['The syllabus needs a name and at least one concept.']);
    }
    const issue = focusIssue(output.focus, concepts);
    if (issue && !isFinal) throw new OutputRejected([issue]);
    return { ...output, name, concepts };
}

/** Coverage is only meaningful when the targets fit what the topic really teaches. */
function focusIssue(focus: Syllabus['focus'], concepts: Syllabus['concepts']): string | null {
    const words = concepts.reduce((sum, c) => sum + c.targetWords, 0);
    const exercises = concepts.reduce((sum, c) => sum + c.targetExercises, 0);
    if (focus === 'grammar' && words >= exercises) {
        return 'A grammar topic needs more targetExercises than targetWords in total.';
    }
    if (focus === 'vocabulary' && exercises >= words) {
        return 'A vocabulary topic needs more targetWords than targetExercises in total.';
    }
    return null;
}

function buildSyllabus(
    topicId: string,
    syllabus: Syllabus,
    now: number,
): { concepts: Concept[]; edges: Edge[] } {
    const concepts: Concept[] = [];
    const edges: Edge[] = [];
    const idByAlias = new Map<string, string>();
    for (const item of syllabus.concepts) {
        const concept: Concept = {
            ...rowFields(newId(), now),
            topicId,
            label: item.label,
            difficulty: item.difficulty,
            targetWords: item.targetWords,
            targetExercises: item.targetExercises,
        };
        concepts.push(concept);
        // Only earlier concepts are known at this point, which also keeps the graph acyclic.
        for (const alias of new Set(item.prerequisites)) {
            const toId = idByAlias.get(alias);
            if (!toId) continue;
            edges.push({
                ...rowFields(newId(), now),
                fromType: 'concept',
                fromId: concept.id,
                toType: 'concept',
                toId,
                relation: 'prerequisite',
            });
        }
        idByAlias.set(item.alias, concept.id);
    }
    return { concepts, edges };
}

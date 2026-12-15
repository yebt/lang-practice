import {
    emptyChanges,
    TABLES,
    type Changes,
    type GenerateRequest,
    type GenerateResponse,
} from '@lp/contracts';
import { invalidOutput } from './completion';
import type { AiContext } from './context';
import { AiError } from './errors';
import { buildGeneratedLesson, generateExercises } from './exercises';
import { requireTopic } from './generation';
import { generateWords } from './words';

const MAX_ATTEMPTS = 2;

export async function generate(
    ctx: AiContext,
    userId: string,
    request: GenerateRequest,
    signal: AbortSignal,
): Promise<GenerateResponse> {
    const run = request.kind === 'words' ? generateWords : generateExercises;
    let changes: Changes | null = null;
    let skippedDuplicates = 0;
    let rejected: string[] = [];
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        try {
            const outcome = await run({ ctx, userId, request, signal, rejected });
            skippedDuplicates += outcome.duplicates.length;
            if (outcome.changes) changes = merge(changes, outcome.changes);
            if (outcome.isComplete) break;
            rejected = outcome.duplicates;
        } catch (error) {
            // The first attempt already stored links: that is a result, not a failure.
            if (!changes || !(error instanceof AiError)) throw error;
            break;
        }
    }
    if (!changes) {
        throw invalidOutput(
            'La IA solo propuso contenido que ya tienes. Prueba con otra dificultad o con otro tema.',
        );
    }
    if (request.kind === 'words') return { changes, lessonId: null, skippedDuplicates };

    const topic = requireTopic(ctx.store.snapshot(userId), request.topicId);
    const lesson = buildGeneratedLesson(topic, request, changes.exercises, ctx.now());
    ctx.store.apply(userId, { ...emptyChanges(), lessons: [lesson] });
    return { changes: { ...changes, lessons: [lesson] }, lessonId: lesson.id, skippedDuplicates };
}

/** A row linked in both attempts keeps its latest version. */
function merge(first: Changes | null, second: Changes): Changes {
    if (!first) return second;
    const merged = TABLES.map((table) => {
        const rows = new Map([...first[table], ...second[table]].map((row) => [row.id, row]));
        return [table, [...rows.values()]];
    });
    return Object.fromEntries(merged) as Changes;
}

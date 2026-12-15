import type { GenerateRequest, GenerateResponse } from '@lp/contracts';
import { invalidOutput } from './completion';
import type { AiContext } from './context';
import { generateExercises } from './exercises';
import { generateWords } from './words';

const MAX_ATTEMPTS = 2;

export async function generate(
    ctx: AiContext,
    userId: string,
    request: GenerateRequest,
    signal: AbortSignal,
): Promise<GenerateResponse> {
    const run = request.kind === 'words' ? generateWords : generateExercises;
    let skippedDuplicates = 0;
    let rejected: string[] = [];
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const outcome = await run({ ctx, userId, request, signal, rejected });
        skippedDuplicates += outcome.duplicates.length;
        if (outcome.changes) {
            return { changes: outcome.changes, lessonId: outcome.lessonId, skippedDuplicates };
        }
        rejected = outcome.duplicates;
    }
    throw invalidOutput(
        'La IA solo propuso contenido que ya tienes. Prueba con otra dificultad o con otro tema.',
    );
}

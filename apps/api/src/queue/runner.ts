import type { Difficulty, GenerateRequest, GenerationKind } from '@lp/contracts';
import { computeCoverage } from '@lp/engine';
import { AiError } from '../ai/errors';
import { generate } from '../ai/generate';
import type { AiServices } from '../ai/services';
import type { KnowledgeStore } from '../ports';
import type { TaskJob, TaskOutcome, TaskRunner } from './worker';

/** Items asked for in one round. */
export const BATCH_SIZE = 10;
/** Rounds of a task that covers its level, so one order cannot spend without end. */
export const MAX_ROUNDS = 4;

const LEVEL_NAMES: Record<Difficulty, string> = {
    easy: 'fácil',
    medium: 'intermedio',
    hard: 'difícil',
};
const KIND_NAMES: Record<GenerationKind, string> = {
    words: 'palabras',
    lesson: 'lecciones',
    variations: 'variaciones',
};

export interface RunnerDeps {
    servicesFor: (userId: string) => AiServices;
    knowledge: KnowledgeStore;
}

/** Runs a task with the same use cases as the direct endpoints: the queue adds no prompts. */
export function createRunner({ servicesFor, knowledge }: RunnerDeps): TaskRunner {
    return async (job) => {
        const services = servicesFor(job.userId);
        if (job.task.kind === 'syllabus') {
            const { topic } = await services.resolveTopic(job.userId, {
                query: job.order.topicName,
                kind: 'words',
            });
            return { state: 'done', topicId: topic.id, topicName: topic.name };
        }
        return runContent(job, job.task.kind, services, knowledge);
    };
}

async function runContent(
    job: TaskJob,
    kind: GenerationKind,
    services: AiServices,
    knowledge: KnowledgeStore,
): Promise<TaskOutcome> {
    const { userId, order, task, signal } = job;
    const topicId = order.topicId;
    const difficulty = task.difficulty;
    if (!topicId || !difficulty) {
        throw new AiError('not_found', 404, 'El tema del pedido no existe o fue eliminado.');
    }
    const level = () =>
        computeCoverage(topicId, kind, knowledge.snapshot(userId)).levels.find(
            (found) => found.difficulty === difficulty,
        )!;
    if (!level().isApplicable) {
        return {
            state: 'skipped',
            note: `El temario no tiene puntos de nivel ${LEVEL_NAMES[difficulty]} para ${KIND_NAMES[kind]}.`,
        };
    }
    const isCovering = order.amount === 'cover';
    if (isCovering && level().isCovered) {
        return { state: 'skipped', note: 'Este nivel ya estaba cubierto.' };
    }

    const request: GenerateRequest = {
        topicId,
        kind,
        difficulty,
        count: BATCH_SIZE,
        ...(order.instructions && { instructions: order.instructions }),
    };
    const ctx = services.contextFor(kind);
    let items = task.items;
    const lessonIds = [...task.lessonIds];
    for (let round = 0; round < (isCovering ? MAX_ROUNDS : 1); round++) {
        if (round > 0 && (level().isCovered || job.isCancelled())) break;
        const { changes, lessonId } = await generate(ctx, userId, request, signal);
        items += kind === 'words' ? changes.senses.length : changes.exercises.length;
        if (lessonId) lessonIds.push(lessonId);
        job.progress(items, lessonIds);
    }
    return { state: 'done' };
}

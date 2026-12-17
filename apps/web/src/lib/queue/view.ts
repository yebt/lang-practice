import type {
    ContentOrder,
    ContentTask,
    ContentTaskKind,
    Difficulty,
    GenerationKind,
    LevelCoverage,
    Topic,
} from '@lp/contracts';
import { slugify } from '@lp/engine';
import { DIFFICULTY_NAMES, list, plural } from '../labels';
import { isPendingOrder } from './polling';
import { formatWait } from './waits';

/** The kinds as the learner reads them in a list of what is being prepared. */
const TASK_NAMES: Record<ContentTaskKind, string> = {
    syllabus: 'Plan del tema',
    words: 'Palabras',
    lesson: 'Lecciones',
    variations: 'Variaciones',
};

export const taskLabel = ({ kind, difficulty }: Pick<ContentTask, 'kind' | 'difficulty'>) =>
    difficulty ? `${TASK_NAMES[kind]} · ${DIFFICULTY_NAMES[difficulty]}` : TASK_NAMES[kind];

/** `device`: still on this device, waiting for a connection. */
export type TaskMark =
    'device' | 'queued' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled';

const lessons = (count: number) => plural(count, 'lección nueva', 'lecciones nuevas');

function gained(task: ContentTask): string {
    if (task.kind === 'syllabus') return 'Plan listo';
    if (task.kind === 'words' && task.items > 0) {
        return plural(task.items, 'palabra nueva', 'palabras nuevas');
    }
    if (task.lessonIds.length > 0) return lessons(task.lessonIds.length);
    return 'Nada nuevo: ya lo tenías';
}

/** The mark for the margin and the words beside it. A running task adds its own clock. */
export function taskLine(task: ContentTask, now: number): { mark: TaskMark; text: string } {
    switch (task.state) {
        case 'queued':
            return {
                mark: 'queued',
                text:
                    task.retryAt === null
                        ? 'En cola'
                        : `Falló un momento; lo intentará de nuevo en ${formatWait(Math.max(0, task.retryAt - now))}`,
            };
        case 'running':
            return { mark: 'running', text: 'Preparando' };
        case 'done':
            return { mark: 'done', text: gained(task) };
        case 'failed':
            return { mark: 'failed', text: task.error?.message ?? 'No se pudo preparar.' };
        case 'skipped':
            return { mark: 'skipped', text: task.note ?? 'El plan no tiene puntos de este nivel.' };
        case 'cancelled':
            return { mark: 'cancelled', text: 'Cancelado' };
    }
}

/** One line for the notice when an order ends. */
export function doneMessage(order: ContentOrder): string {
    const name = order.topic.name;
    if (order.state === 'failed') return `No se pudo preparar todo lo de ${name}.`;
    const done = order.tasks.filter((task) => task.state === 'done');
    const words = done
        .filter((task) => task.kind === 'words')
        .reduce((sum, task) => sum + task.items, 0);
    const lessonCount = done.reduce((sum, task) => sum + task.lessonIds.length, 0);
    const parts = [
        ...(words > 0 ? [plural(words, 'palabra', 'palabras')] : []),
        ...(lessonCount > 0 ? [plural(lessonCount, 'lección', 'lecciones')] : []),
    ];
    if (parts.length === 0) return `Listo: el pedido de ${name} terminó sin nada nuevo.`;
    const isOne = words + lessonCount === 1;
    return `Listo: ${name} tiene ${list.format(parts)} ${isOne ? 'nueva' : 'nuevas'}.`;
}

/** Orders that need a look: on the device, in progress, or ended and not seen yet. */
export function attentionCount(
    orders: ContentOrder[],
    onDevice: number,
    seen: ReadonlySet<string>,
): number {
    const count = orders.filter(
        (order) =>
            isPendingOrder(order) ||
            ((order.state === 'done' || order.state === 'failed') && !seen.has(order.id)),
    ).length;
    return count + onDevice;
}

/** «Preparando palabras y 2 lecciones…», for the topic view. */
export function activeSummary(orders: ContentOrder[]): string | null {
    const pending = orders
        .flatMap((order) => order.tasks)
        .filter((task) => task.state === 'queued' || task.state === 'running');
    if (pending.length === 0) return null;
    const count = (kind: ContentTaskKind) => pending.filter((task) => task.kind === kind).length;
    const parts = [
        ...(count('syllabus') ? ['el plan del tema'] : []),
        ...(count('words') ? ['palabras'] : []),
        ...(count('lesson') ? [plural(count('lesson'), 'lección', 'lecciones')] : []),
        ...(count('variations') ? ['variaciones'] : []),
    ];
    return `Preparando ${list.format(parts)}…`;
}

/** The recap above the send button. */
export function orderSummary({
    kinds,
    difficulties,
    needsSyllabus,
}: {
    kinds: readonly GenerationKind[];
    difficulties: readonly Difficulty[];
    needsSyllabus: boolean;
}): string {
    const levels = difficulties.length;
    const things = kinds.map((kind) =>
        kind === 'lesson'
            ? plural(levels, 'lección', 'lecciones')
            : kind === 'words'
              ? 'palabras'
              : 'variaciones',
    );
    const tasks = kinds.length * levels + (needsSyllabus ? 1 : 0);
    const detail = `${plural(tasks, 'tarea', 'tareas')}${needsSyllabus ? ', con el plan del tema' : ''}`;
    return `Vas a pedir ${list.format(things)} en ${plural(levels, 'nivel', 'niveles')} (${detail}).`;
}

/** One level's note in Prepare, across the kinds chosen. */
export function prepareLevelNote(levels: LevelCoverage[], needsSyllabus: boolean): string {
    if (needsSyllabus) return 'Se prepara primero el plan.';
    const applicable = levels.filter((level) => level.isApplicable);
    if (applicable.length === 0) return 'Sin puntos en el plan';
    const missing = Math.max(
        0,
        ...applicable
            .filter((level) => !level.isCovered)
            .map((level) => level.missingConceptIds.length),
    );
    if (missing === 0) return 'Cubierto';
    return missing === 1 ? 'Falta 1 punto' : `Faltan ${missing} puntos`;
}

/** Plural endings stripped, so «comida» meets «Comidas». */
const stem = (slug: string) =>
    slug
        .split('-')
        .map((word) => word.replace(/(es|s)$/, ''))
        .join('-');

/** The same topic, or one close enough to ask before making another. */
export function findSimilarTopic(
    name: string,
    topics: Topic[],
): { topic: Topic; isExact: boolean } | null {
    const slug = slugify(name);
    if (!slug) return null;
    const slugOf = (topic: Topic) => slugify(topic.name);
    const exact = topics.find((topic) => topic.slug === slug || slugOf(topic) === slug);
    if (exact) return { topic: exact, isExact: true };
    const close = topics.find((topic) => stem(slugOf(topic)) === stem(slug));
    return close ? { topic: close, isExact: false } : null;
}

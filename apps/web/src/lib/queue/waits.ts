import type {
    AiAction,
    AiTiming,
    ContentAmount,
    ContentTask,
    ContentTaskKind,
    Difficulty,
    GenerationKind,
} from '@lp/contracts';

/** In whole minutes: a precise figure would promise more than a median can. */
export function formatWait(ms: number): string {
    if (ms < 60_000) return 'menos de 1 min';
    const minutes = Math.round(ms / 60_000);
    return minutes === 1 ? 'cerca de 1 min' : `unos ${minutes} min`;
}

/** The tasks the server will make, as `planTasks` does there. */
export function plannedKinds({
    kinds,
    difficulties,
    needsSyllabus,
}: {
    kinds: readonly GenerationKind[];
    difficulties: readonly Difficulty[];
    needsSyllabus: boolean;
}): ContentTaskKind[] {
    const content = kinds.flatMap((kind) => difficulties.map(() => kind));
    return needsSyllabus ? ['syllabus', ...content] : content;
}

export type OrderWait =
    | { type: 'measured'; ms: number; model: string | null; isAtLeast: boolean }
    | { type: 'free' }
    | { type: 'unknown' };

const actionOf = (kind: ContentTaskKind): AiAction => (kind === 'syllabus' ? 'topics' : kind);

/** From the measured times of the models in use now. */
export function estimateOrder(
    kinds: ContentTaskKind[],
    amount: ContentAmount,
    current: AiTiming[],
): OrderWait {
    const timings = kinds.map((kind) => current.find((row) => row.action === actionOf(kind)));
    const unmeasured = timings.filter((row) => row?.medianMs == null);
    if (unmeasured.length > 0) {
        return unmeasured.some((row) => row?.isFree) ? { type: 'free' } : { type: 'unknown' };
    }
    const measured = timings as AiTiming[];
    const models = new Set(measured.map((row) => row.model));
    return {
        type: 'measured',
        ms: measured.reduce((sum, row) => sum + row.medianMs!, 0),
        model: models.size === 1 ? [...models][0]! : null,
        // Covering a level may take several rounds.
        isAtLeast: amount === 'cover',
    };
}

export function waitMessage(wait: OrderWait): string | null {
    if (wait.type === 'free') return 'Modelo gratuito: puede tardar varios minutos.';
    if (wait.type === 'unknown') return null;
    const model = wait.model ? ` con ${wait.model}` : '';
    return `Suele tardar ${formatWait(wait.ms)}${wait.isAtLeast ? ' o más' : ''}${model}.`;
}

/** Twice the usual time: slower than that is worth saying, though nothing needs doing. */
export const isSlow = (elapsedMs: number, estimatedMs: number | null): boolean =>
    estimatedMs !== null && estimatedMs > 0 && elapsedMs > 2 * estimatedMs;

export const runningText = ({ estimatedMs }: Pick<ContentTask, 'estimatedMs'>): string =>
    estimatedMs ? `Preparando · ${formatWait(estimatedMs)}` : 'Preparando';

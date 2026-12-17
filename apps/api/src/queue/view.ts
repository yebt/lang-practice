import type { ContentOrder, ContentOrderState, ContentTask, ContentTaskKind } from '@lp/contracts';
import type { StoredOrder, StoredTask } from './store';

/** Usual duration of a task of this kind for the user's current model; null without data. */
export type Estimate = (userId: string, kind: ContentTaskKind) => number | null;

export function toContentOrder(
    order: StoredOrder,
    tasks: StoredTask[],
    estimate: Estimate,
): ContentOrder {
    const failed = tasks.find((task) => task.state === 'failed');
    return {
        id: order.id,
        topic: { id: order.topicId, name: order.topicName },
        kinds: order.kinds,
        difficulties: order.difficulties,
        amount: order.amount,
        instructions: order.instructions,
        state: stateOf(order, tasks),
        progress: {
            finished: tasks.filter((task) => task.state === 'done' || task.state === 'skipped')
                .length,
            total: tasks.length,
        },
        error: failed?.error ?? null,
        createdAt: order.createdAt,
        cancelledAt: order.cancelledAt,
        tasks: tasks.map((task) => toContentTask(order.userId, task, estimate)),
    };
}

function toContentTask(userId: string, task: StoredTask, estimate: Estimate): ContentTask {
    const isPending = task.state === 'queued' || task.state === 'running';
    return {
        id: task.id,
        kind: task.kind,
        difficulty: task.difficulty,
        state: task.state,
        attempts: task.attempts,
        retryAt: task.retryAt,
        error: task.error,
        note: task.note,
        items: task.items,
        lessonIds: task.lessonIds,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        estimatedMs: isPending ? estimate(userId, task.kind) : null,
    };
}

/** Running wins, then work that can still go on, then what needs the learner. */
function stateOf(order: StoredOrder, tasks: StoredTask[]): ContentOrderState {
    const has = (state: StoredTask['state']) => tasks.some((task) => task.state === state);
    const isBlocked = tasks.some((task) => task.state === 'failed' && task.blocksOrder);
    if (has('running')) return 'running';
    if (has('queued') && !isBlocked) return 'queued';
    if (has('failed')) return 'failed';
    if (order.cancelledAt !== null) return 'cancelled';
    return 'done';
}

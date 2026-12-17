import type { ContentOrder, ContentTask } from '@lp/contracts';

/** Often enough to see a task finish soon after it does, without loading the server. */
export const ACTIVE_POLL_MS = 4_000;
/** With nothing in progress, orders can only come from another device. */
const IDLE_POLL_MS = [15_000, 30_000, 60_000, 2 * 60_000, 5 * 60_000];

export function nextPollDelay({
    isVisible,
    hasActive,
    idleRounds,
}: {
    isVisible: boolean;
    hasActive: boolean;
    idleRounds: number;
}): number | null {
    if (!isVisible) return null;
    if (hasActive) return ACTIVE_POLL_MS;
    return IDLE_POLL_MS[Math.min(idleRounds, IDLE_POLL_MS.length - 1)]!;
}

export const isPendingOrder = (order: ContentOrder): boolean =>
    order.state === 'queued' || order.state === 'running';

const isEnded = (order: ContentOrder): boolean =>
    order.state === 'done' || order.state === 'failed';

/** What finished between two reads. Orders the first read did not have are not news. */
export function finishedSince(
    before: ContentOrder[],
    after: ContentOrder[],
): { tasks: ContentTask[]; orders: ContentOrder[] } {
    const known = new Map(before.map((order) => [order.id, order]));
    const tasks: ContentTask[] = [];
    const orders: ContentOrder[] = [];
    for (const order of after) {
        const previous = known.get(order.id);
        if (!previous) continue;
        const was = new Map(previous.tasks.map((task) => [task.id, task.state]));
        for (const task of order.tasks) {
            const state = was.get(task.id);
            if (task.state === 'done' && state !== undefined && state !== 'done') tasks.push(task);
        }
        if (isEnded(order) && !isEnded(previous)) orders.push(order);
    }
    return { tasks, orders };
}

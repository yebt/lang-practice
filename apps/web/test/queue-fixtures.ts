import type { AiTiming, ContentOrder, ContentTask } from '@lp/contracts';

export const task = (over: Partial<ContentTask> = {}): ContentTask => ({
    id: 'task-1',
    kind: 'lesson',
    difficulty: 'easy',
    state: 'queued',
    attempts: 0,
    retryAt: null,
    error: null,
    note: null,
    items: 0,
    lessonIds: [],
    startedAt: null,
    finishedAt: null,
    estimatedMs: null,
    ...over,
});

export const order = (over: Partial<ContentOrder> = {}): ContentOrder => ({
    id: 'order-1',
    topic: { id: 'topic-1', name: 'Comida' },
    kinds: ['lesson'],
    difficulties: ['easy'],
    amount: 'batch',
    instructions: null,
    state: 'queued',
    progress: { finished: 0, total: 1 },
    error: null,
    createdAt: 1,
    cancelledAt: null,
    tasks: [task()],
    ...over,
});

export const timing = (over: Partial<AiTiming> = {}): AiTiming => ({
    model: 'acme/model',
    action: 'lesson',
    isFree: false,
    count: 3,
    medianMs: 60_000,
    p90Ms: 90_000,
    ...over,
});

import {
    contentOrderRequestSchema,
    type AiTimingsResponse,
    type ContentOrderRequest,
    type Topic,
} from '@lp/contracts';
import { slugify } from '@lp/engine';
import { type Context, Hono } from 'hono';
import { AiError } from '../ai/errors';
import type { KnowledgeStore } from '../ports';
import type { AppEnv } from '../user';
import { parseInput, readJson } from '../validate';
import { planTasks } from './plan';
import type { QueueStore, StoredOrder } from './store';
import { type Estimate, toContentOrder } from './view';
import type { Worker } from './worker';

export interface QueueRouteDeps {
    store: QueueStore;
    worker: Pick<Worker, 'kick'>;
    knowledge: KnowledgeStore;
    estimate: Estimate;
    timings: (userId: string) => AiTimingsResponse;
    now: () => number;
}

const notFound = () => new AiError('not_found', 404, 'El pedido no existe.');

/** Mounted at /api/queue. */
export function queueRoutes(deps: QueueRouteDeps): Hono<AppEnv> {
    const { store, worker, knowledge, estimate, now } = deps;
    const app = new Hono<AppEnv>();

    const view = (userId: string, order: StoredOrder) =>
        toContentOrder(order, store.tasks(userId, order.id), estimate);
    const requireOrder = (c: Context<AppEnv>): StoredOrder => {
        const order = store.order(c.get('userId'), c.req.param('id') ?? '');
        if (!order) throw notFound();
        return order;
    };
    const fresh = (c: Context<AppEnv>, order: StoredOrder) =>
        c.json(view(order.userId, store.order(order.userId, order.id)!));

    app.post('/orders', async (c) => {
        const userId = c.get('userId');
        const request = parseInput(contentOrderRequestSchema, await readJson(c));
        const existing = store.order(userId, request.id);
        if (existing) return c.json(view(userId, existing), 200);

        const topic = locateTopic(knowledge, userId, request.topic);
        const { order, isNew } = store.create(
            {
                userId,
                id: request.id,
                topicId: topic.id,
                topicName: topic.name,
                kinds: request.kinds,
                difficulties: request.difficulties,
                amount: request.amount,
                instructions: request.instructions || null,
                createdAt: now(),
                cancelledAt: null,
            },
            planTasks(request, !topic.hasSyllabus),
        );
        worker.kick();
        return c.json(view(userId, order), isNew ? 201 : 200);
    });

    app.get('/orders', (c) => {
        const userId = c.get('userId');
        return c.json({ orders: store.orders(userId).map((order) => view(userId, order)) });
    });

    app.get('/orders/:id', (c) => c.json(view(c.get('userId'), requireOrder(c))));

    app.post('/orders/:id/retry', (c) => {
        const order = requireOrder(c);
        store.retry(order.userId, order.id);
        worker.kick();
        return fresh(c, order);
    });

    app.post('/orders/:id/tasks/:taskId/retry', (c) => {
        const order = requireOrder(c);
        const taskId = c.req.param('taskId');
        const task = store.tasks(order.userId, order.id).find((found) => found.id === taskId);
        if (!task) throw new AiError('not_found', 404, 'La tarea no existe.');
        store.retry(order.userId, order.id, task.id);
        worker.kick();
        return fresh(c, order);
    });

    app.post('/orders/:id/cancel', (c) => {
        const order = requireOrder(c);
        store.cancel(order.userId, order.id, now());
        return fresh(c, order);
    });

    app.delete('/orders/:id', (c) => {
        const order = requireOrder(c);
        if (store.hasPending(order.userId, order.id)) {
            throw new AiError(
                'validation',
                409,
                'El pedido aún tiene tareas pendientes: cancélalo antes de borrarlo.',
            );
        }
        store.remove(order.userId, order.id);
        return c.body(null, 204);
    });

    app.get('/timings', (c) => c.json(deps.timings(c.get('userId'))));

    return app;
}

/**
 * The topic of a new order. A name that matches a topic exactly uses it; otherwise the syllabus
 * task resolves it, as the topic search does.
 */
function locateTopic(
    knowledge: KnowledgeStore,
    userId: string,
    requested: ContentOrderRequest['topic'],
): { id: string | null; name: string; hasSyllabus: boolean } {
    const snapshot = knowledge.snapshot(userId);
    const hasSyllabus = (topic: Topic) =>
        snapshot.concepts.some((concept) => concept.topicId === topic.id);
    if ('id' in requested) {
        const topic = snapshot.topics.find((row) => row.id === requested.id);
        if (!topic) throw new AiError('not_found', 404, 'El tema no existe o fue eliminado.');
        return { id: topic.id, name: topic.name, hasSyllabus: hasSyllabus(topic) };
    }
    const slug = slugify(requested.name);
    if (!slug) throw new AiError('validation', 400, 'Escribe un tema con letras o números.');
    const topic =
        snapshot.topics.find((row) => row.slug === slug) ??
        snapshot.topics.find((row) => slugify(row.name) === slug);
    if (!topic) return { id: null, name: requested.name, hasSyllabus: false };
    return { id: topic.id, name: topic.name, hasSyllabus: hasSyllabus(topic) };
}

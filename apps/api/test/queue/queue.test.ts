import { describe, expect, test } from 'bun:test';
import { contentOrderSchema, contentOrdersResponseSchema, type Changes } from '@lp/contracts';
import { Hono } from 'hono';
import { AiError } from '../../src/ai/errors';
import { openDatabase } from '../../src/db/database';
import { RowStore } from '../../src/db/row-store';
import { handleError } from '../../src/errors';
import { createQueue, type TaskJob, type TaskOutcome } from '../../src/queue';
import { SqliteVectorIndex } from '../../src/vectors/vector-index';
import { changes, concept, topic } from '../core/helpers';

type Script = (job: TaskJob) => Promise<TaskOutcome> | TaskOutcome;

const unavailable = () => new AiError('ai_unavailable', 503, 'La IA no está disponible.');
const invalid = () => new AiError('ai_invalid_output', 502, 'Respuesta no válida.');
const disabled = () => new AiError('ai_disabled', 503, 'La IA está desactivada.');

const withSyllabus: Partial<Changes> = {
    topics: [topic('t1', { name: 'Familia', slug: 'familia' })],
    concepts: [concept('k1', 't1')],
};

function setup(options: { script?: Script; seed?: Partial<Changes>; db?: any } = {}) {
    const db = options.db ?? openDatabase(':memory:');
    const knowledge = new RowStore(db, { vectors: new SqliteVectorIndex(db) });
    if (options.seed) knowledge.apply('local', changes(options.seed));
    const clock = { now: 1_000 };
    const calls: string[] = [];
    const queue = createQueue({
        db,
        knowledge,
        now: () => clock.now,
        retryDelaysMs: [10, 20, 40],
        estimate: (_userId, kind) => (kind === 'lesson' ? 30_000 : null),
        run: async (job) => {
            calls.push(`${job.task.kind}:${job.task.difficulty}`);
            if (options.script) return options.script(job);
            if (job.task.kind === 'syllabus') return { state: 'done', topicId: 'tnew' };
            job.progress(10, job.task.kind === 'words' ? [] : [`lesson-${job.task.id}`]);
            return { state: 'done' };
        },
    });
    const app = new Hono<{ Variables: { userId: string } }>();
    app.onError(handleError);
    app.use('*', async (c, next) => {
        c.set('userId', 'local');
        await next();
    });
    app.route('/api/queue', queue.routes);
    const request = async (method: string, path: string, body?: unknown) => {
        const response = await app.request(`/api/queue${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const list = async () =>
        contentOrdersResponseSchema.parse((await request('GET', '/orders')).body);
    const order = async (path: string) =>
        contentOrderSchema.parse((await request('GET', `/orders${path}`)).body);
    const settle = async () => {
        queue.worker.start();
        await queue.worker.idle();
    };
    return { db, queue, knowledge, clock, calls, request, list, order, settle };
}

const create = (over: Record<string, unknown> = {}) => ({
    id: 'o1',
    topic: { id: 't1' },
    kinds: ['words'],
    difficulties: ['easy'],
    ...over,
});
const states = (order: any) => order.tasks.map((task: any) => `${task.kind}:${task.state}`);

describe('POST /orders', () => {
    test('plans a syllabus for a new topic, then each kind and level', async () => {
        const t = setup();
        const { status, body } = await t.request(
            'POST',
            '/orders',
            create({ topic: { name: 'Cocina' }, kinds: ['lesson', 'words'] }),
        );
        expect(status).toBe(201);
        const order = contentOrderSchema.parse(body);
        expect(order).toMatchObject({
            id: 'o1',
            topic: { id: null, name: 'Cocina' },
            amount: 'batch',
            instructions: null,
            state: 'queued',
            progress: { finished: 0, total: 3 },
            createdAt: 1_000,
        });
        expect(states(order)).toEqual(['syllabus:queued', 'words:queued', 'lesson:queued']);
        expect(order.tasks[2]!.estimatedMs).toBe(30_000);
    });

    test('sending the same id again returns the stored order without a duplicate', async () => {
        const t = setup({ seed: withSyllabus });
        const first = await t.request('POST', '/orders', create());
        const again = await t.request('POST', '/orders', create({ kinds: ['lesson'] }));
        expect(again.status).toBe(200);
        expect(again.body).toEqual(first.body);
        expect((await t.list()).orders).toHaveLength(1);
    });

    test('an existing topic with a syllabus needs none; a name of one is found', async () => {
        const t = setup({ seed: withSyllabus });
        const byId = await t.request('POST', '/orders', create());
        expect(states(byId.body)).toEqual(['words:queued']);
        const byName = await t.request(
            'POST',
            '/orders',
            create({ id: 'o2', topic: { name: 'familia' } }),
        );
        expect(byName.body.topic).toEqual({ id: 't1', name: 'Familia' });
        expect(states(byName.body)).toEqual(['words:queued']);
    });

    test('an unknown topic is refused and an invalid body explains its fields', async () => {
        const t = setup();
        const unknown = await t.request('POST', '/orders', create({ topic: { id: 'nope' } }));
        expect(unknown).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
        const invalidBody = await t.request('POST', '/orders', create({ kinds: [] }));
        expect(invalidBody).toMatchObject({ status: 400, body: { error: { code: 'validation' } } });
        expect((await t.list()).orders).toHaveLength(0);
    });
});

describe('worker', () => {
    test('runs every task in order and keeps what each stored', async () => {
        const t = setup();
        await t.request(
            'POST',
            '/orders',
            create({ topic: { name: 'Cocina' }, kinds: ['words', 'lesson'] }),
        );
        await t.settle();
        expect(t.calls).toEqual(['syllabus:null', 'words:easy', 'lesson:easy']);
        const order = (await t.order('/o1')) as any;
        expect(order).toMatchObject({
            state: 'done',
            topic: { id: 'tnew' },
            progress: { finished: 3, total: 3 },
        });
        expect(order.tasks[2]).toMatchObject({ items: 10, finishedAt: 1_000, estimatedMs: null });
        expect(order.tasks[2].lessonIds).toHaveLength(1);
    });

    test('a level the syllabus lacks is skipped with its reason', async () => {
        const t = setup({
            seed: withSyllabus,
            script: () => ({ state: 'skipped', note: 'El temario no tiene nivel difícil.' }),
        });
        await t.request('POST', '/orders', create({ difficulties: ['hard'] }));
        await t.settle();
        const order = (await t.order('/o1')) as any;
        expect(order.state).toBe('done');
        expect(order.tasks[0]).toMatchObject({
            state: 'skipped',
            note: 'El temario no tiene nivel difícil.',
        });
    });

    test('a transient failure retries by itself with growing waits, then gives up', async () => {
        const t = setup({ seed: withSyllabus, script: () => Promise.reject(unavailable()) });
        await t.request('POST', '/orders', create());
        await t.settle();
        let task = ((await t.order('/o1')) as any).tasks[0];
        expect(task).toMatchObject({ state: 'queued', attempts: 1, retryAt: 1_010 });

        await t.settle();
        expect(t.calls).toHaveLength(1);
        for (const wait of [10, 20, 40]) {
            t.clock.now += wait;
            await t.settle();
        }
        expect(t.calls).toHaveLength(4);
        task = ((await t.order('/o1')) as any).tasks[0];
        expect(task).toMatchObject({
            state: 'failed',
            attempts: 4,
            retryAt: null,
            error: { code: 'ai_unavailable' },
        });
    });

    test('another failure waits for a retry; the other tasks go on', async () => {
        let isBroken = true;
        const t = setup({
            seed: withSyllabus,
            script: (job) => {
                if (job.task.difficulty === 'easy' && isBroken) throw invalid();
                return { state: 'done' };
            },
        });
        await t.request('POST', '/orders', create({ difficulties: ['easy', 'medium'] }));
        await t.settle();
        let order = (await t.order('/o1')) as any;
        expect(states(order)).toEqual(['words:failed', 'words:done']);
        expect(order).toMatchObject({
            state: 'failed',
            error: { code: 'ai_invalid_output', message: 'Respuesta no válida.' },
        });

        isBroken = false;
        const taskId = order.tasks[0].id;
        const retried = await t.request('POST', `/orders/o1/tasks/${taskId}/retry`);
        expect(states(retried.body)).toEqual(['words:queued', 'words:done']);
        await t.settle();
        order = await t.order('/o1');
        expect(order).toMatchObject({ state: 'done', error: null });
        expect(order.tasks[0].attempts).toBe(0);
    });

    test('a failed syllabus holds the rest until the order is retried', async () => {
        let isBroken = true;
        const t = setup({
            script: (job) => {
                if (isBroken) throw invalid();
                return job.task.kind === 'syllabus'
                    ? { state: 'done', topicId: 'tnew' }
                    : { state: 'done' };
            },
        });
        await t.request('POST', '/orders', create({ topic: { name: 'Cocina' } }));
        await t.settle();
        expect(states(await t.order('/o1'))).toEqual(['syllabus:failed', 'words:queued']);
        expect(t.calls).toEqual(['syllabus:null']);

        isBroken = false;
        await t.request('POST', '/orders/o1/retry');
        await t.settle();
        expect(states(await t.order('/o1'))).toEqual(['syllabus:done', 'words:done']);
    });

    test('without AI the order waits with its reason and resumes when the settings change', async () => {
        let isEnabled = false;
        const t = setup({
            seed: withSyllabus,
            script: () => {
                if (!isEnabled) throw disabled();
                return { state: 'done' };
            },
        });
        await t.request('POST', '/orders', create({ difficulties: ['easy', 'medium'] }));
        await t.settle();
        expect(t.calls).toHaveLength(1);
        const order = (await t.order('/o1')) as any;
        expect(order).toMatchObject({ state: 'failed', error: { code: 'ai_disabled' } });
        expect(states(order)).toEqual(['words:failed', 'words:queued']);

        isEnabled = true;
        t.queue.settingsChanged();
        await t.queue.worker.idle();
        expect(states(await t.order('/o1'))).toEqual(['words:done', 'words:done']);
    });

    test('a task left running by a stopped server runs again after a restart', async () => {
        const db = openDatabase(':memory:');
        const first = setup({ db, seed: withSyllabus });
        await first.request('POST', '/orders', create());
        const [task] = first.queue.store.tasks('local', 'o1');
        first.queue.store.markRunning(task!.id, 1_000);

        const second = setup({ db });
        second.queue.worker.start();
        await second.queue.worker.idle();
        expect(second.calls).toEqual(['words:easy']);
        expect(states(await second.order('/o1'))).toEqual(['words:done']);
        expect((await second.list()).orders).toHaveLength(1);
    });
});

test('stopping the server puts the running task back in the queue', async () => {
    const t = setup({
        seed: withSyllabus,
        script: ({ signal }) =>
            new Promise((_, reject) =>
                signal.addEventListener('abort', () => reject(unavailable())),
            ),
    });
    await t.request('POST', '/orders', create());
    t.queue.worker.start();
    await Bun.sleep(0);
    await t.queue.worker.stop();
    expect((await t.order('/o1')).tasks[0]).toMatchObject({ state: 'queued', attempts: 0 });
});

describe('cancel and delete', () => {
    test('cancelling stops the queued tasks; the running one finishes', async () => {
        const gate = Promise.withResolvers<void>();
        const started = Promise.withResolvers<void>();
        const t = setup({
            seed: withSyllabus,
            script: async () => {
                started.resolve();
                await gate.promise;
                return { state: 'done' };
            },
        });
        await t.request('POST', '/orders', create({ difficulties: ['easy', 'medium', 'hard'] }));
        t.queue.worker.start();
        await started.promise;
        const cancelled = await t.request('POST', '/orders/o1/cancel');
        expect(states(cancelled.body)).toEqual([
            'words:running',
            'words:cancelled',
            'words:cancelled',
        ]);
        expect(cancelled.body.cancelledAt).toBe(1_000);
        gate.resolve();
        await t.queue.worker.idle();
        const order = (await t.order('/o1')) as any;
        expect(states(order)).toEqual(['words:done', 'words:cancelled', 'words:cancelled']);
        expect(order.state).toBe('cancelled');
        expect(t.calls).toHaveLength(1);
    });

    test('only finished orders can be deleted', async () => {
        const t = setup({ seed: withSyllabus });
        await t.request('POST', '/orders', create());
        const early = await t.request('DELETE', '/orders/o1');
        expect(early).toMatchObject({ status: 409, body: { error: { code: 'validation' } } });
        await t.settle();
        expect((await t.request('DELETE', '/orders/o1')).status).toBe(204);
        expect((await t.list()).orders).toHaveLength(0);
        expect((await t.request('GET', '/orders/o1')).status).toBe(404);
    });
});

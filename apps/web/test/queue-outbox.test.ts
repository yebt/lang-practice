import { expect, test } from 'bun:test';
import type { ContentOrderRequest } from '@lp/contracts';
import { failureOf, flushOutbox, singleFlight, type OutboxEntry } from '../src/lib/queue/outbox';

const request = (id: string): ContentOrderRequest => ({
    id,
    topic: { name: 'Comida' },
    kinds: ['lesson'],
    difficulties: ['easy'],
    amount: 'batch',
    instructions: null,
});
const entry = (id: string, createdAt: number, error: string | null = null): OutboxEntry => ({
    id,
    request: request(id),
    topicName: 'Comida',
    createdAt,
    error,
});

function recorder(fail: Record<string, unknown> = {}) {
    const log: string[] = [];
    return {
        log,
        deps: {
            send: async (body: ContentOrderRequest) => {
                log.push(`send ${body.id}`);
                if (fail[body.id]) throw fail[body.id];
            },
            remove: async (id: string) => void log.push(`remove ${id}`),
            reject: async (id: string, message: string) => void log.push(`reject ${id} ${message}`),
        },
    };
}

test('sends the oldest first and removes each one only after the server accepted it', async () => {
    const { log, deps } = recorder();
    const result = await flushOutbox([entry('b', 2), entry('a', 1)], deps);
    expect(log).toEqual(['send a', 'remove a', 'send b', 'remove b']);
    expect(result).toEqual({ sent: ['a', 'b'], isStopped: false });
});

test('a lost connection keeps the order and stops, so the rest wait for the next try', async () => {
    const unreachable = { code: 'unreachable', message: 'No hay conexión con el servidor.' };
    const { log, deps } = recorder({ a: unreachable });
    const result = await flushOutbox([entry('a', 1), entry('b', 2)], deps);
    expect(log).toEqual(['send a']);
    expect(result).toEqual({ sent: [], isStopped: true });
});

test('an order the server refuses is kept with the reason and the rest still go', async () => {
    const refused = { code: 'not_found', message: 'El tema no existe o fue eliminado.' };
    const { log, deps } = recorder({ a: refused });
    await flushOutbox([entry('a', 1), entry('b', 2)], deps);
    expect(log).toEqual([
        'send a',
        'reject a El tema no existe o fue eliminado.',
        'send b',
        'remove b',
    ]);
});

test('a refused order is not sent again by itself', async () => {
    const { log, deps } = recorder();
    await flushOutbox([entry('a', 1, 'El tema no existe.')], deps);
    expect(log).toEqual([]);
});

test('only validation and missing topics are final; anything else is tried again later', () => {
    expect(failureOf({ code: 'validation', message: 'x' })).toEqual({
        isFinal: true,
        message: 'x',
    });
    expect(failureOf({ code: 'not_found', message: 'y' })).toEqual({ isFinal: true, message: 'y' });
    for (const code of ['unreachable', 'internal', 'ai_unavailable']) {
        expect(failureOf({ code, message: 'z' }).isFinal).toBe(false);
    }
    expect(failureOf(new Error('boom')).isFinal).toBe(false);
});

test('overlapping flushes share one run, so an order is sent once', async () => {
    let runs = 0;
    let release = () => {};
    const flush = singleFlight(async () => {
        runs++;
        await new Promise<void>((resolve) => (release = resolve));
    });
    const first = flush();
    const second = flush();
    release();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
    const third = flush();
    release();
    await third;
    expect(runs).toBe(2);
});

import { afterEach, describe, expect, test } from 'bun:test';
import type { Embedder } from '../../src/ports';
import { createIndexer, type Indexer } from '../../src/vectors/indexer';
import { changes, createStore, entry, exercise, sense, topic } from './helpers';

let indexer: Indexer | undefined;
afterEach(() => indexer?.stop());

function setup(options: { model?: string; fail?: () => boolean; batchSize?: number } = {}) {
    const context = createStore();
    const calls: string[][] = [];
    const embedder = {
        model: options.model ?? 'm',
        embed: async (texts: string[]) => {
            calls.push(texts);
            await Bun.sleep(1);
            if (options.fail?.()) throw new Error('down');
            return texts.map((t) => new Float32Array([t.length, 1]));
        },
    };
    const start = () =>
        (indexer = createIndexer({
            vectors: context.vectors,
            embedder: () => embedder,
            delayMs: 0,
            retryMs: 5,
            batchSize: options.batchSize ?? 64,
            log: () => {},
        }));
    return { ...context, calls, embedder, start };
}

test('backfills topics, senses and exercises with their own text', async () => {
    const { store, calls, start } = setup();
    store.apply(
        'a',
        changes({
            topics: [topic('t1', { name: 'Travel' })],
            entries: [entry('e1', { english: 'call' })],
            senses: [
                sense('s1', 'e1', { partOfSpeech: 'verb', translations: ['llamar', 'citar'] }),
            ],
            exercises: [exercise('x1', { prompt: 'I ___ you', answers: ['call', 'ring'] })],
        }),
    );
    start().schedule();
    await indexer!.idle();
    expect(calls.flat().sort()).toEqual([
        'I ___ you: call',
        'Travel',
        'call (verb): llamar, citar',
    ]);
});

test('embeds again only when the text changed, also through the entry', async () => {
    const { store, calls, start } = setup();
    const rows = { entries: [entry('e1', { english: 'call' })], senses: [sense('s1', 'e1')] };
    store.apply('a', changes(rows));
    start().schedule();
    await indexer!.idle();
    calls.length = 0;

    store.apply(
        'a',
        changes({ senses: [sense('s1', 'e1', { updatedAt: 2, difficulty: 'hard' })] }),
    );
    indexer!.schedule();
    await indexer!.idle();
    expect(calls).toEqual([]);

    store.apply('a', changes({ entries: [entry('e1', { english: 'ring', updatedAt: 2 })] }));
    indexer!.schedule();
    await indexer!.idle();
    expect(calls).toEqual([['ring (noun): es-s1']]);
});

test('works in batches with a single flight', async () => {
    const { store, calls, vectors, start } = setup({ batchSize: 2 });
    store.apply('a', changes({ topics: ['1', '2', '3', '4', '5'].map((id) => topic(id)) }));
    start();
    for (let i = 0; i < 5; i++) indexer!.schedule();
    await indexer!.idle();
    expect(calls.map((c) => c.length)).toEqual([2, 2, 1]);
    expect(vectors.pending()).toEqual([]);
});

test('catches rows written while it is embedding', async () => {
    const { store, vectors, start } = setup();
    store.apply('a', changes({ topics: [topic('1')] }));
    start().schedule();
    await Bun.sleep(0);
    store.apply(
        'a',
        changes({ topics: [topic('1', { name: 'Renamed', updatedAt: 2 }), topic('2')] }),
    );
    indexer!.schedule();
    await indexer!.idle();
    expect(vectors.pending()).toEqual([]);
});

test('drops senses whose entry was deleted', async () => {
    const { store, vectors, start } = setup();
    store.apply('a', changes({ entries: [entry('e1')], senses: [sense('s1', 'e1')] }));
    start().schedule();
    await indexer!.idle();
    expect(vectors.nearest('a', 'sense', new Float32Array([1, 0]), 5)).toHaveLength(1);
    store.apply('a', changes({ entries: [entry('e1', { updatedAt: 2, deletedAt: 2 })] }));
    indexer!.schedule();
    await indexer!.idle();
    expect(vectors.nearest('a', 'sense', new Float32Array([1, 0]), 5)).toEqual([]);
});

test('retries after a failure and recovers', async () => {
    let failures = 2;
    const { store, vectors, calls, start } = setup({ fail: () => failures-- > 0 });
    store.apply('a', changes({ topics: [topic('1')] }));
    start().schedule();
    await indexer!.idle();
    expect(vectors.pending()).toHaveLength(1);
    indexer!.schedule();
    await Bun.sleep(1);
    expect(calls).toHaveLength(1); // scheduling does not skip the backoff
    while (vectors.pending().length > 0) await Bun.sleep(2);
    expect(calls).toHaveLength(3);
});

test('a short or mixed answer from the embedder stores nothing', async () => {
    const { store, vectors } = setup();
    store.apply('a', changes({ topics: [topic('1'), topic('2')] }));
    for (const answer of [
        [[1, 0]],
        [
            [1, 0],
            [1, 0, 0],
        ],
    ]) {
        indexer = createIndexer({
            vectors,
            embedder: () => ({
                model: 'm',
                embed: async () => answer.map((v) => new Float32Array(v)),
            }),
            delayMs: 0,
            log: () => {},
        });
        indexer.schedule();
        await indexer.idle();
        indexer.stop();
        expect(vectors.pending()).toHaveLength(2);
    }
});

test('a new model invalidates stored vectors at startup', async () => {
    const { store, vectors, start } = setup();
    store.apply('a', changes({ topics: [topic('1')] }));
    start().schedule();
    await indexer!.idle();
    indexer!.stop();
    const seen: string[] = [];
    indexer = createIndexer({
        vectors,
        embedder: () => ({
            model: 'other',
            embed: async (texts) => {
                seen.push(...texts);
                return texts.map(() => new Float32Array([1, 2, 3]));
            },
        }),
        delayMs: 0,
    });
    expect(vectors.nearest('a', 'topic', new Float32Array([1, 0]), 5)).toEqual([]);
    indexer.schedule();
    await indexer.idle();
    expect(seen).toEqual(['Topic 1']);
    expect(vectors.nearest('a', 'topic', new Float32Array([1, 2, 3]), 5)).toHaveLength(1);
});

test('a new dimension embeds again the rows that were up to date', async () => {
    const { store, vectors, start } = setup();
    store.apply('a', changes({ topics: [topic('1')] }));
    start().schedule();
    await indexer!.idle();
    indexer!.stop();
    store.apply('a', changes({ topics: [topic('2')] }));
    indexer = createIndexer({
        vectors,
        embedder: () => ({
            model: 'm',
            embed: async (texts) => texts.map(() => new Float32Array([1, 2, 3])),
        }),
        delayMs: 0,
    });
    indexer.schedule();
    await indexer.idle();
    expect(vectors.pending()).toEqual([]);
    expect(vectors.nearest('a', 'topic', new Float32Array([1, 2, 3]), 5)).toHaveLength(2);
});

test('without an embedder it does nothing', async () => {
    const { store, vectors } = setup();
    store.apply('a', changes({ topics: [topic('1')] }));
    indexer = createIndexer({ vectors, embedder: () => null });
    indexer.schedule();
    await indexer.idle();
    expect(vectors.pending()).toHaveLength(1);
});

describe('reconfigure', () => {
    /** An embedder whose answers wait until the test releases them. */
    function gated(model: string, vector: number[]) {
        const gates: { resolve: () => void; reject: (error: Error) => void }[] = [];
        const embedder: Embedder = {
            model,
            embed: (texts) =>
                new Promise((resolve, reject) => {
                    gates.push({
                        resolve: () => resolve(texts.map(() => new Float32Array(vector))),
                        reject,
                    });
                }),
        };
        return { embedder, gates };
    }
    const instant = (model: string, vector: number[]): Embedder => ({
        model,
        embed: async (texts) => texts.map(() => new Float32Array(vector)),
    });
    const until = async (isDone: () => boolean) => {
        for (let i = 0; i < 200 && !isDone(); i++) await Bun.sleep(1);
        expect(isDone()).toBe(true);
    };

    function live(initial: Embedder | null, rows = 1) {
        const context = createStore();
        const ids = Array.from({ length: rows }, (_, i) => topic(`t${i}`));
        context.store.apply('a', changes({ topics: ids }));
        let current = initial;
        const logged: unknown[] = [];
        indexer = createIndexer({
            vectors: context.vectors,
            embedder: () => current,
            batchSize: 1,
            delayMs: 0,
            retryMs: 60_000,
            log: (_message, error) => logged.push(error),
        });
        const use = (next: Embedder | null) => {
            current = next;
            indexer!.reconfigure();
        };
        const found = (vector: number[]) =>
            context.vectors.nearest('a', 'topic', new Float32Array(vector), 10);
        return { ...context, logged, use, found };
    }

    test('starts when a key appears', async () => {
        const t = live(null);
        indexer!.schedule();
        await indexer!.idle();
        t.use(instant('m', [1, 0]));
        await indexer!.idle();
        expect(t.vectors.pending()).toEqual([]);
    });

    test('stops when the key is removed, keeping what is stored', async () => {
        const slow = gated('m', [1, 0]);
        const t = live(slow.embedder, 3);
        indexer!.schedule();
        await until(() => slow.gates.length === 1);
        slow.gates[0]!.resolve();
        await until(() => slow.gates.length === 2);
        t.use(null);
        slow.gates[1]!.resolve();
        await indexer!.idle();
        expect(slow.gates).toHaveLength(2);
        expect(t.found([1, 0])).toHaveLength(1);
        t.store.apply('a', changes({ topics: [topic('new')] }));
        indexer!.schedule();
        await indexer!.idle();
        expect(slow.gates).toHaveLength(2);
    });

    test('removing the key cancels a scheduled run', async () => {
        const slow = gated('m', [1, 0]);
        const t = live(slow.embedder);
        indexer!.schedule();
        t.use(null);
        await indexer!.idle();
        await Bun.sleep(5);
        expect(slow.gates).toHaveLength(0);
    });

    test('a new model discards the old vectors at once and rebuilds', async () => {
        const t = live(instant('old', [1, 0]), 2);
        indexer!.schedule();
        await indexer!.idle();
        expect(t.found([1, 0])).toHaveLength(2);
        t.use(instant('new', [0, 1]));
        expect(t.found([1, 0])).toEqual([]);
        expect(t.vectors.isFrom('old')).toBe(false);
        await indexer!.idle();
        expect(t.vectors.isFrom('new')).toBe(true);
        expect(t.found([0, 1]).map((row) => row.similarity)).toEqual([1, 1]);
    });

    test('a batch in flight is never stored under the new model', async () => {
        // Same dimension: nothing but the model tells these vectors apart.
        const old = gated('old', [1, 0]);
        const t = live(old.embedder, 2);
        indexer!.schedule();
        await until(() => old.gates.length === 1);
        const next = gated('new', [0, 1]);
        t.use(next.embedder);
        old.gates[0]!.resolve();
        await until(() => next.gates.length === 1);
        expect(t.vectors.isFrom('new')).toBe(true);
        expect(t.found([1, 0])).toEqual([]);
        next.gates[0]!.resolve();
        await until(() => next.gates.length === 2);
        next.gates[1]!.resolve();
        await indexer!.idle();
        expect(old.gates).toHaveLength(1);
        expect(t.vectors.pending()).toEqual([]);
        expect(t.found([0, 1]).map((row) => row.similarity)).toEqual([1, 1]);
    });

    test('a change during a run keeps the batch when the model is the same', async () => {
        const slow = gated('m', [1, 0]);
        const t = live(slow.embedder);
        indexer!.schedule();
        await until(() => slow.gates.length === 1);
        t.use(slow.embedder);
        slow.gates[0]!.resolve();
        await indexer!.idle();
        expect(slow.gates).toHaveLength(1);
        expect(t.vectors.pending()).toEqual([]);
    });

    test('does not wait for a pending backoff', async () => {
        const broken: Embedder = { model: 'm', embed: () => Promise.reject(new Error('401')) };
        const t = live(broken);
        indexer!.schedule();
        await indexer!.idle();
        expect(t.logged).toHaveLength(1);
        t.use(instant('m', [1, 0]));
        await indexer!.idle();
        expect(t.vectors.pending()).toEqual([]);
    });

    test('a failure of the replaced settings causes no backoff', async () => {
        const old = gated('m', [1, 0]);
        const t = live(old.embedder);
        indexer!.schedule();
        await until(() => old.gates.length === 1);
        t.use(instant('m', [1, 0]));
        old.gates[0]!.reject(new Error('401'));
        await indexer!.idle();
        expect(t.vectors.pending()).toEqual([]);
        expect(t.logged).toEqual([]);
    });

    test('does nothing after stopping', async () => {
        const slow = gated('m', [1, 0]);
        const t = live(slow.embedder);
        indexer!.stop();
        t.use(slow.embedder);
        await Bun.sleep(5);
        expect(slow.gates).toHaveLength(0);
    });
});

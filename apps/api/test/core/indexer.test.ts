import { afterEach, expect, test } from 'bun:test';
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
            embedder,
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
            embedder: { model: 'm', embed: async () => answer.map((v) => new Float32Array(v)) },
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
        embedder: {
            model: 'other',
            embed: async (texts) => {
                seen.push(...texts);
                return texts.map(() => new Float32Array([1, 2, 3]));
            },
        },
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
        embedder: {
            model: 'm',
            embed: async (texts) => texts.map(() => new Float32Array([1, 2, 3])),
        },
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
    indexer = createIndexer({ vectors, embedder: null });
    indexer.schedule();
    await indexer.idle();
    expect(vectors.pending()).toHaveLength(1);
});

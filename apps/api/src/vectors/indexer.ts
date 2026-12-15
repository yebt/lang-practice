import type { Embedder } from '../ports';
import type { PendingText, SqliteVectorIndex } from './vector-index';

interface IndexerOptions {
    vectors: SqliteVectorIndex;
    embedder: Embedder | null;
    batchSize?: number;
    /** Lets the pages of one sync arrive before starting. */
    delayMs?: number;
    /** First wait after a failure; doubles up to `MAX_RETRY_MS`. */
    retryMs?: number;
    log?: (message: string, error: unknown) => void;
}

export interface Indexer {
    /** Returns at once; embeds in the background whatever is out of date. */
    schedule(): void;
    /** Resolves when the scheduled run ends, successfully or not. */
    idle(): Promise<void>;
    stop(): void;
}

const MAX_RETRY_MS = 15 * 60_000;

export function createIndexer(options: IndexerOptions): Indexer {
    const { vectors, embedder } = options;
    const { batchSize = 64, delayMs = 500, retryMs = 30_000, log = console.warn } = options;
    if (!embedder) return { schedule() {}, idle: async () => {}, stop() {} };
    vectors.useModel(embedder.model);

    let timer: ReturnType<typeof setTimeout> | null = null;
    let isRunning = false;
    let isDirty = false;
    let isStopped = false;
    let failures = 0;
    let waiting: (() => void)[] = [];

    function start(delay: number) {
        timer = setTimeout(run, delay);
        timer.unref();
    }

    async function run() {
        timer = null;
        isRunning = true;
        isDirty = false;
        try {
            await embedPending();
            failures = 0;
        } catch (error) {
            failures++;
            log('Embedding failed; it will be retried', error);
        }
        isRunning = false;
        if (!isStopped) {
            if (failures > 0) start(Math.min(retryMs * 2 ** (failures - 1), MAX_RETRY_MS));
            else if (isDirty) return start(0);
        }
        for (const resolve of waiting.splice(0)) resolve();
    }

    async function embedPending() {
        vectors.removeOrphans();
        const pending = vectors.pending();
        for (let i = 0; i < pending.length; i += batchSize) {
            const batch = pending.slice(i, i + batchSize);
            const embeddings = await embedder!.embed(batch.map((item) => item.text));
            if (isStopped) return;
            if (vectors.save(embedder!.model, pair(batch, embeddings))) isDirty = true;
        }
    }

    return {
        schedule() {
            isDirty = true;
            if (!isRunning && !timer && !isStopped) start(delayMs);
        },
        idle() {
            const isIdle = isStopped || (!isRunning && (!timer || failures > 0));
            return isIdle ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve));
        },
        stop() {
            isStopped = true;
            if (timer) clearTimeout(timer);
            timer = null;
            for (const resolve of waiting.splice(0)) resolve();
        },
    };
}

function pair(batch: PendingText[], vectors: Float32Array[]) {
    const dimension = vectors[0]?.length;
    if (vectors.length !== batch.length || vectors.some((v) => v.length !== dimension)) {
        throw new Error('The embedder returned an unexpected number or size of vectors');
    }
    return batch.map((item, i) => ({ ...item, vector: vectors[i]! }));
}

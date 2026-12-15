import type { Embedder } from '../ports';
import type { PendingText, SqliteVectorIndex } from './vector-index';

interface IndexerOptions {
    vectors: SqliteVectorIndex;
    /** Read before every batch; null while there is no key. */
    embedder: () => Embedder | null;
    batchSize?: number;
    /** Lets the pages of one sync arrive before starting. */
    delayMs?: number | undefined;
    /** First wait after a failure; doubles up to `MAX_RETRY_MS`. */
    retryMs?: number;
    log?: (message: string, error: unknown) => void;
}

export interface Indexer {
    /** Returns at once; embeds in the background whatever is out of date. */
    schedule(): void;
    /** Call it after `embedder` starts returning something else: applies it without waiting. */
    reconfigure(): void;
    /** Resolves when the scheduled run ends, successfully or not. */
    idle(): Promise<void>;
    stop(): void;
}

const MAX_RETRY_MS = 15 * 60_000;

export function createIndexer(options: IndexerOptions): Indexer {
    const { vectors, embedder } = options;
    const { batchSize = 64, delayMs = 500, retryMs = 30_000, log = console.warn } = options;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let isRunning = false;
    let isDirty = false;
    let isStopped = false;
    let isReconfigured = false;
    let failures = 0;
    let waiting: (() => void)[] = [];

    /** At once, so that nobody compares against vectors of the previous model meanwhile. */
    function useCurrentModel() {
        const current = embedder();
        if (current) vectors.useModel(current.model);
    }

    function start(delay: number) {
        timer = setTimeout(run, delay);
        timer.unref();
    }

    async function run() {
        timer = null;
        isRunning = true;
        isDirty = false;
        isReconfigured = false;
        try {
            await embedPending();
            failures = 0;
        } catch (error) {
            // A failure of replaced settings says nothing about the current ones.
            if (!isReconfigured) {
                failures++;
                log('Embedding failed; it will be retried', error);
            }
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
            const current = embedder();
            if (!current) return;
            const batch = pending.slice(i, i + batchSize);
            const embeddings = await current.embed(batch.map((item) => item.text));
            // `reconfigure` has scheduled another run for whatever this one leaves.
            if (isStopped || embedder()?.model !== current.model) return;
            if (vectors.save(current.model, pair(batch, embeddings))) isDirty = true;
        }
    }

    function schedule() {
        isDirty = true;
        if (!isRunning && !timer && !isStopped) start(delayMs);
    }

    useCurrentModel();
    return {
        schedule,
        reconfigure() {
            if (isStopped) return;
            useCurrentModel();
            isReconfigured = true;
            failures = 0;
            if (timer) clearTimeout(timer);
            timer = null;
            schedule();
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

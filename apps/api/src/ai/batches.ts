import type { Concept } from '@lp/contracts';
import { AiError } from './errors';

/** From this count on, two halves written at the same time save the learner about half the wait. */
const MIN_COUNT_TO_SPLIT = 6;
/** Asked on top of the count, so a few dropped items do not leave the learner short. */
const SPARE_ITEMS = 2;

/** The part of a generation that one request writes. */
export interface Batch {
    /** Items the learner should get from it. */
    count: number;
    /** Items to ask for. */
    asked: number;
    concepts: Concept[];
    /** For the log, such as "1/2"; absent when there is only one. */
    name?: string;
}

/**
 * Each batch gets its own concepts, because neither sees what the other writes. A single concept
 * is not divided: both halves would write about the same thing.
 */
export function splitBatches(count: number, concepts: Concept[]): Batch[] {
    if (count < MIN_COUNT_TO_SPLIT || concepts.length < 2) {
        return [{ count, asked: count + SPARE_ITEMS, concepts }];
    }
    return [Math.ceil(count / 2), Math.floor(count / 2)].map((share, index) => ({
        count: share,
        asked: share + SPARE_ITEMS / 2,
        // Alternating keeps the teaching order in both.
        concepts: concepts.filter((_, position) => position % 2 === index),
        name: `${index + 1}/2`,
    }));
}

/**
 * Runs the batches at once and alternates their items, so that cutting the list takes as much from
 * each. One that fails does not waste what the other wrote, unless the request was cancelled.
 */
export async function runBatches<T>(
    batches: Batch[],
    signal: AbortSignal,
    write: (batch: Batch) => Promise<T[]>,
): Promise<T[]> {
    const results = await Promise.allSettled(batches.map(write));
    const lists = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
    );
    for (const result of results) {
        if (result.status === 'fulfilled') continue;
        const isTolerable = result.reason instanceof AiError && !signal.aborted;
        if (!isTolerable || lists.length === 0) throw result.reason;
    }
    const longest = Math.max(...lists.map((list) => list.length));
    return Array.from({ length: longest }, (_, index) =>
        lists.flatMap((list) => list.slice(index, index + 1)),
    ).flat();
}

/** Below this the reply is worth a repair; above it, invalid items are just dropped. */
export const isEnough = (valid: number, batch: Batch): boolean =>
    valid >= Math.ceil(batch.count / 2);

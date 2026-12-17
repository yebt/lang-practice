import type { ContentOrderRequest } from '@lp/contracts';

/** An order kept on this device until the server accepts it. Lives outside sync. */
export interface OutboxEntry {
    /** The order id, made here, so sending it twice never makes two orders. */
    id: string;
    request: ContentOrderRequest;
    topicName: string;
    createdAt: number;
    /** Why the server refused it; such an order waits for the learner instead of retrying. */
    error: string | null;
}

export interface FlushDeps {
    /** Resolves only when the server answered 200 or 201. */
    send(request: ContentOrderRequest): Promise<unknown>;
    remove(id: string): Promise<void>;
    reject(id: string, message: string): Promise<void>;
}

/** Only a request the server will always refuse is final; everything else may work later. */
export function failureOf(error: unknown): { isFinal: boolean; message: string } {
    const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
    const text = typeof message === 'string' ? message : 'No se pudo enviar el pedido.';
    return { isFinal: code === 'validation' || code === 'not_found', message: text };
}

/**
 * Sends the waiting orders, oldest first. A failure that may pass stops the round, since the
 * connection is probably gone; a refused order keeps its reason and the rest still go.
 */
export async function flushOutbox(
    entries: OutboxEntry[],
    deps: FlushDeps,
): Promise<{ sent: string[]; isStopped: boolean }> {
    const sent: string[] = [];
    const waiting = entries
        .filter((entry) => entry.error === null)
        .toSorted((a, b) => a.createdAt - b.createdAt);
    for (const entry of waiting) {
        try {
            await deps.send(entry.request);
        } catch (error) {
            const failure = failureOf(error);
            if (!failure.isFinal) return { sent, isStopped: true };
            await deps.reject(entry.id, failure.message);
            continue;
        }
        await deps.remove(entry.id);
        sent.push(entry.id);
    }
    return { sent, isStopped: false };
}

/** Calls made while one is running share it. */
export function singleFlight<T>(run: () => Promise<T>): () => Promise<T> {
    let running: Promise<T> | null = null;
    return () => {
        running ??= run().finally(() => {
            running = null;
        });
        return running;
    };
}

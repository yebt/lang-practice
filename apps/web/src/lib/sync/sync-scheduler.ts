export interface Timers {
    set(run: () => void, ms: number): number;
    clear(id: number): void;
}
export interface SyncScheduler {
    /** Never rejects: failures are retried later. */
    now(): Promise<void>;
    /** Debounced, and it respects the backoff while the server is unreachable. */
    afterWrite(): void;
}

const DEBOUNCE_MS = 1_500;
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

const browserTimers: Timers = {
    set: (run, ms) => window.setTimeout(run, ms),
    clear: (id) => window.clearTimeout(id),
};

export function createSyncScheduler(
    sync: () => Promise<void>,
    timers: Timers = browserTimers,
): SyncScheduler {
    let timer: number | null = null;
    let retryMs = 0;
    let running: Promise<void> | null = null;

    function schedule(ms: number) {
        if (timer !== null) timers.clear(timer);
        timer = timers.set(() => void now(), ms);
    }

    /** Shared by overlapping triggers, so one failure counts once for the backoff. */
    function now(): Promise<void> {
        running ??= attempt().finally(() => {
            running = null;
        });
        return running;
    }

    async function attempt() {
        if (timer !== null) timers.clear(timer);
        timer = null;
        try {
            await sync();
            retryMs = 0;
        } catch {
            retryMs = Math.min(MAX_RETRY_MS, retryMs === 0 ? FIRST_RETRY_MS : retryMs * 2);
            schedule(retryMs);
        }
    }

    return {
        now,
        afterWrite() {
            if (retryMs === 0) schedule(DEBOUNCE_MS);
        },
    };
}

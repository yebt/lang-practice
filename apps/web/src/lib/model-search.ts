import type { ModelOption } from '@lp/contracts';
import { browserTimers, type Timers } from './timers';

export type SearchView =
    | { status: 'idle' }
    /** The previous results stay visible while the next ones arrive. */
    | { status: 'loading'; models: ModelOption[] }
    | { status: 'found'; models: ModelOption[] }
    | { status: 'failed'; error: unknown };

const DEBOUNCE_MS = 300;

export function createModelSearch(
    search: (query: string, signal: AbortSignal) => Promise<ModelOption[]>,
    onchange: (view: SearchView) => void,
    timers: Timers = browserTimers,
) {
    let timer: number | null = null;
    let request: AbortController | null = null;
    let models: ModelOption[] = [];

    function stop() {
        if (timer !== null) timers.clear(timer);
        timer = null;
        request?.abort();
        request = null;
    }

    function prepare(text: string): string {
        stop();
        const query = text.trim();
        if (!query) models = [];
        onchange(query ? { status: 'loading', models } : { status: 'idle' });
        return query;
    }

    async function run(query: string) {
        const current = new AbortController();
        request = current;
        try {
            const found = await search(query, current.signal);
            if (current.signal.aborted) return;
            models = found;
            onchange({ status: 'found', models });
        } catch (error) {
            if (current.signal.aborted) return;
            models = [];
            onchange({ status: 'failed', error });
        }
    }

    return {
        type(text: string) {
            const query = prepare(text);
            if (query) timer = timers.set(() => void run(query), DEBOUNCE_MS);
        },
        /** Without waiting: Enter or a retry. */
        now(text: string) {
            const query = prepare(text);
            if (query) void run(query);
        },
        stop,
    };
}

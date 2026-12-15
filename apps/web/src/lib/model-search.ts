import type { ModelOption } from '@lp/contracts';
import { browserTimers, type Timers } from './timers';

export type SearchView =
    | { status: 'idle' }
    /** The previous results stay visible while the next ones arrive. */
    | { status: 'loading'; models: ModelOption[] }
    | { status: 'found'; models: ModelOption[] }
    | { status: 'failed'; error: unknown };

const DEBOUNCE_MS = 300;

/** An empty query is a search too: the server answers it with the newest models. */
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

    function prepare() {
        stop();
        onchange({ status: 'loading', models });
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
            prepare();
            timer = timers.set(() => void run(text.trim()), DEBOUNCE_MS);
        },
        /** Without waiting: opening the box, Enter or a retry. */
        now(text: string) {
            prepare();
            void run(text.trim());
        },
        stop,
    };
}

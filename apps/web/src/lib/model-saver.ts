import type { ModelSettings } from '@lp/contracts';
import type { ModelEdit } from './model-settings';

export interface SaveView {
    /** What the screen shows: the confirmed selection plus the changes on their way. */
    models: ModelSettings;
    status: 'idle' | 'saving' | 'saved' | 'failed';
    error: unknown;
}
export interface ModelSaver {
    edit(edit: ModelEdit): void;
    /** Applies the failed changes again, over whatever is confirmed by then. */
    retry(): void;
    /** The selection was read again. Call it only once settled. */
    reset(models: ModelSettings): void;
    /** Resolves when nothing is being sent; never rejects. */
    settled(): Promise<void>;
}

/**
 * Every request replaces the whole selection, so two at once could arrive in the wrong order.
 * One travels at a time and the changes made meanwhile leave together in the next one.
 */
export function createModelSaver(
    initial: ModelSettings,
    send: (models: ModelSettings) => Promise<ModelSettings>,
    onchange: (view: SaveView) => void,
): ModelSaver {
    let confirmed = initial;
    let sending: ModelEdit[] = [];
    let queued: ModelEdit[] = [];
    let failed: ModelEdit[] = [];
    let failure: unknown = null;
    let running: Promise<void> | null = null;

    const apply = (edits: ModelEdit[], models: ModelSettings) =>
        edits.reduce((result, edit) => edit(result), models);
    const visible = () => apply([...sending, ...queued], confirmed);
    const report = (status: SaveView['status'], error: unknown = null) =>
        onchange({ models: visible(), status, error });

    function enqueue(edits: ModelEdit[]) {
        const before = visible();
        if (apply(edits, before) === before) return;
        failed = [];
        queued.push(...edits);
        report('saving');
        running ??= drain().finally(() => {
            running = null;
        });
    }

    async function drain() {
        while (queued.length > 0) {
            sending = queued;
            queued = [];
            try {
                confirmed = await send(apply(sending, confirmed));
                sending = [];
            } catch (error) {
                failed = [...sending, ...queued];
                sending = [];
                queued = [];
                failure = error;
                report('failed', failure);
                return;
            }
            report(queued.length > 0 ? 'saving' : 'saved');
        }
    }

    return {
        edit: (edit) => enqueue([edit]),
        retry: () => enqueue(failed),
        reset(models) {
            confirmed = models;
            if (failed.length > 0) report('failed', failure);
            else report('idle');
        },
        settled: () => running ?? Promise.resolve(),
    };
}

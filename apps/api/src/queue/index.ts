import type { Database } from 'bun:sqlite';
import type { AiTimingsResponse } from '@lp/contracts';
import type { Hono } from 'hono';
import type { KnowledgeStore } from '../ports';
import type { AppEnv } from '../user';
import { queueRoutes } from './routes';
import { QueueStore } from './store';
import type { Estimate } from './view';
import { createWorker, SETTINGS_ERRORS, type TaskRunner, type Worker } from './worker';

export { createRunner } from './runner';
export { createEstimates } from './estimates';
export type { TaskJob, TaskOutcome, TaskRunner } from './worker';

export interface QueueOptions {
    db: Database;
    knowledge: KnowledgeStore;
    run: TaskRunner;
    estimate?: Estimate;
    timings?: (userId: string) => AiTimingsResponse;
    now?: () => number;
    retryDelaysMs?: number[];
    taskTimeoutMs?: number;
    log?: (line: string) => void;
}

export interface Queue {
    store: QueueStore;
    worker: Worker;
    /** Mounted at /api/queue. */
    routes: Hono<AppEnv>;
    /** Tasks that failed because of the settings get another chance with the new ones. */
    settingsChanged(): void;
}

/** Content orders prepared in the background: they survive restarts and closed apps. */
export function createQueue(options: QueueOptions): Queue {
    const { db, knowledge, run, now = Date.now, log } = options;
    const store = new QueueStore(db);
    const worker = createWorker({
        store,
        run,
        now,
        ...(options.retryDelaysMs && { retryDelaysMs: options.retryDelaysMs }),
        ...(options.taskTimeoutMs && { taskTimeoutMs: options.taskTimeoutMs }),
        ...(log && { log }),
    });
    const routes = queueRoutes({
        store,
        worker,
        knowledge,
        estimate: options.estimate ?? (() => null),
        timings: options.timings ?? (() => ({ current: [], measured: [] })),
        now,
    });
    return {
        store,
        worker,
        routes,
        settingsChanged() {
            if (store.retryFailedBy(SETTINGS_ERRORS) > 0) worker.kick();
        },
    };
}

import type { ErrorCode } from '@lp/contracts';
import { AiError } from '../ai/errors';
import type { QueueStore, StoredOrder, StoredTask } from './store';

/** Waits before each automatic retry of a transient failure; their number is the retry limit. */
export const RETRY_DELAYS_MS = [15_000, 60_000, 240_000];
/** A task chains several calls of up to 90 seconds; past this something is stuck. */
const TASK_TIMEOUT_MS = 15 * 60_000;

/** The network, a rate limit, a timeout or the provider: the same request may work later. */
const TRANSIENT: ErrorCode[] = ['ai_unavailable', 'ai_rate_limited'];
/** About the settings: every later task would fail the same way. */
export const SETTINGS_ERRORS: ErrorCode[] = ['ai_disabled', 'ai_rejected'];

export interface TaskJob {
    userId: string;
    order: StoredOrder;
    task: StoredTask;
    signal: AbortSignal;
    /** Saves the totals stored so far. */
    progress(items: number, lessonIds: string[]): void;
    /** True once the order was cancelled; a long task stops between rounds. */
    isCancelled(): boolean;
}

export type TaskOutcome =
    { state: 'done'; topicId?: string; topicName?: string } | { state: 'skipped'; note: string };

export type TaskRunner = (job: TaskJob) => Promise<TaskOutcome>;

export interface WorkerOptions {
    store: QueueStore;
    run: TaskRunner;
    now?: () => number;
    retryDelaysMs?: number[];
    taskTimeoutMs?: number;
    log?: (line: string) => void;
}

export interface Worker {
    /** Requeues what a stopped server left running and starts working. */
    start(): void;
    /** Looks for work now, once started; call it after anything that adds or frees tasks. */
    kick(): void;
    /** Resolves when nothing is running and nothing is ready to run. */
    idle(): Promise<void>;
    /** Aborts the running task, which goes back to the queue, and stops. */
    stop(): Promise<void>;
}

export const isTransient = (error: unknown): boolean =>
    error instanceof AiError && TRANSIENT.includes(error.code);

/** One task at a time, in-process. All its state is in the store, so a restart loses nothing. */
export function createWorker(options: WorkerOptions): Worker {
    const { store, run, now = Date.now, log = () => {} } = options;
    const delays = options.retryDelaysMs ?? RETRY_DELAYS_MS;
    const timeoutMs = options.taskTimeoutMs ?? TASK_TIMEOUT_MS;
    let active: Promise<void> | null = null;
    let isAgain = false;
    let isStarted = false;
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopping = new AbortController();

    function kick(): void {
        if (!isStarted || isStopped) return;
        if (active) {
            isAgain = true;
            return;
        }
        // After the caller's current step, so a response shows the state it caused.
        active = Promise.resolve()
            .then(drain)
            // Only the store can fail here; the next kick tries again.
            .catch((error) => log(`queue stopped: ${String(error)}`))
            .finally(() => {
                active = null;
                if (isAgain) {
                    isAgain = false;
                    kick();
                }
            });
    }

    async function drain(): Promise<void> {
        clearTimeout(timer);
        while (!isStopped) {
            const next = store.next(now());
            if ('wakeAt' in next) {
                if (next.wakeAt !== null) {
                    timer = setTimeout(kick, Math.max(0, next.wakeAt - now()));
                    // A pending retry alone does not keep the process alive.
                    timer.unref?.();
                }
                return;
            }
            await execute(next.order, next.task);
        }
    }

    async function execute(order: StoredOrder, task: StoredTask): Promise<void> {
        store.markRunning(task.id, now());
        const signal = AbortSignal.any([stopping.signal, AbortSignal.timeout(timeoutMs)]);
        try {
            const outcome = await run({
                userId: order.userId,
                order,
                task,
                signal,
                progress: (items, lessonIds) => store.progress(task.id, items, lessonIds),
                isCancelled: () => store.isCancelled(order.userId, order.id),
            });
            if (outcome.state === 'done' && outcome.topicId) {
                store.setTopic(
                    order.userId,
                    order.id,
                    outcome.topicId,
                    outcome.topicName ?? order.topicName,
                );
            }
            const note = outcome.state === 'skipped' ? outcome.note : null;
            store.finish(task.id, outcome.state, note, now());
        } catch (error) {
            if (isStopped) return store.requeueRunning(task.id);
            failed(task, error);
        }
    }

    function failed(task: StoredTask, error: unknown): void {
        const known = error instanceof AiError;
        if (!known) log(`queue task=${task.id} kind=${task.kind} internal error: ${String(error)}`);
        const body = known
            ? { code: error.code, message: error.message }
            : { code: 'internal' as const, message: 'Error interno del servidor.' };
        const delay = isTransient(error) ? delays[task.attempts] : undefined;
        store.fail(
            task.id,
            body,
            {
                retryAt: delay === undefined ? null : now() + delay,
                blocksOrder: task.kind === 'syllabus' || SETTINGS_ERRORS.includes(body.code),
            },
            now(),
        );
        log(
            `queue task=${task.id} kind=${task.kind} attempt=${task.attempts + 1} error=${body.code}`,
        );
    }

    return {
        start() {
            if (isStarted) return kick();
            isStarted = true;
            const recovered = store.recover();
            if (recovered > 0) log(`queue recovered=${recovered}`);
            kick();
        },
        kick,
        async idle() {
            while (active) await active;
        },
        async stop() {
            isStopped = true;
            clearTimeout(timer);
            stopping.abort();
            await active;
        },
    };
}

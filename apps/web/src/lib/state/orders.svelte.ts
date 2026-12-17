import { liveQuery } from 'dexie';
import {
    contentOrdersResponseSchema,
    type AiTiming,
    type ContentOrder,
    type ContentOrderRequest,
} from '@lp/contracts';
import { api, errorMessage } from '../api';
import { flushOutbox, type OutboxEntry } from '../queue/outbox';
import { finishedSince, isPendingOrder, nextPollDelay } from '../queue/polling';
import { attentionCount, doneMessage, taskLabel, taskLine } from '../queue/view';
import { href } from '../route';
import { db } from '../storage/database';
import { connection } from './connection.svelte';
import { notices } from './notice.svelte';
import { router } from './router.svelte';

/** The last list the server sent, so the queue shows something offline and changes are noticed. */
const ORDERS_KEY = 'lp:orders';
/** Ended orders the learner has already looked at. */
const SEEN_KEY = 'lp:orders-seen';

function readOrders(): ContentOrder[] {
    try {
        const parsed = contentOrdersResponseSchema.safeParse({
            orders: JSON.parse(localStorage.getItem(ORDERS_KEY) ?? '[]'),
        });
        return parsed.success ? parsed.data.orders : [];
    } catch {
        return [];
    }
}

function readSeen(): ReadonlySet<string> {
    try {
        const ids: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
        return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
    } catch {
        return new Set();
    }
}

const upsert = (orders: ContentOrder[], order: ContentOrder) => [
    order,
    ...orders.filter((row) => row.id !== order.id),
];

/**
 * Content orders: the ones on the server, polled while any is in progress, and the ones still on
 * this device. Every new order goes through the device outbox, so the same path works offline.
 */
class OrdersState {
    server = $state.raw<ContentOrder[]>(readOrders());
    local = $state.raw<OutboxEntry[]>([]);
    seen = $state.raw<ReadonlySet<string>>(readSeen());
    /** True until the server answered, and again after a failed read. */
    isStale = $state(true);
    /** The latest change worth reading aloud; each screen shows it in one polite status. */
    announcement = $state('');
    /** Measured waits of the models in use; null until read. */
    timings = $state.raw<AiTiming[] | null>(null);

    attention = $derived(attentionCount(this.server, this.local.length, this.seen));

    private timer = 0;
    private idleRounds = 0;
    private running: Promise<void> | null = null;
    private isAgain = false;

    start() {
        liveQuery(() => db.outbox.toArray()).subscribe({
            next: (rows) => (this.local = rows.toSorted((a, b) => b.createdAt - a.createdAt)),
            error: (error) => console.error(error),
        });
        window.addEventListener('online', () => void this.refresh());
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') void this.refresh();
            else window.clearTimeout(this.timer);
        });
        void this.refresh();
    }

    /** Stored here first; sent right away when there is a connection. */
    async create(request: ContentOrderRequest, topicName: string) {
        const entry: OutboxEntry = {
            id: request.id,
            request: $state.snapshot(request) as ContentOrderRequest,
            topicName,
            createdAt: Date.now(),
            error: null,
        };
        await db.outbox.put(entry);
        void this.refresh();
    }

    /** Serialized: a call made during a round runs one more round after it, never in parallel. */
    refresh = (): Promise<void> => {
        if (this.running) {
            this.isAgain = true;
            return this.running;
        }
        this.running = (async () => {
            do {
                this.isAgain = false;
                await this.round();
            } while (this.isAgain);
        })().finally(() => {
            this.running = null;
        });
        return this.running;
    };

    private async round() {
        window.clearTimeout(this.timer);
        if (!navigator.onLine) {
            // The `online` event starts the next round.
            this.isStale = true;
            return;
        }
        try {
            await this.flush();
            const { orders } = await api.queue.orders();
            await this.apply(orders);
            this.isStale = false;
        } catch {
            this.isStale = true;
        }
        this.schedule();
    }

    private schedule() {
        const hasActive = !this.isStale && this.server.some(isPendingOrder);
        this.idleRounds = hasActive ? 0 : this.idleRounds + 1;
        const delay = nextPollDelay({
            isVisible: document.visibilityState === 'visible',
            hasActive,
            idleRounds: this.idleRounds - 1,
        });
        if (delay !== null) this.timer = window.setTimeout(() => void this.refresh(), delay);
    }

    private async flush() {
        const entries = await db.outbox.toArray();
        if (!entries.some((entry) => entry.error === null)) return;
        // An order for a topic made offline needs the topic on the server first.
        await connection.syncNow().catch(() => {});
        await flushOutbox(entries, {
            send: async (request) => {
                this.server = upsert(this.server, await api.queue.create(request));
            },
            remove: (id) => db.outbox.delete(id),
            reject: async (id, message) => void (await db.outbox.update(id, { error: message })),
        });
    }

    private async apply(orders: ContentOrder[]) {
        const changes = finishedSince(this.server, orders);
        this.server = orders;
        try {
            localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
        } catch {
            // Only a cache.
        }
        if (changes.tasks.length === 0 && changes.orders.length === 0) return;
        // The content arrives through sync; "Ver" must find it.
        await connection.syncNow().catch(() => {});
        const task = changes.tasks.at(-1);
        if (task) this.announcement = `${taskLabel(task)}: ${taskLine(task, Date.now()).text}.`;
        const ended = changes.orders.at(-1);
        // The notice is announced by its own status region.
        if (!ended) return;
        notices.show({
            message: doneMessage(ended),
            action: { label: 'Ver', run: () => this.open(ended) },
        });
    }

    /** Where an ended order's content is; the learner always chooses to go there. */
    open(order: ContentOrder) {
        this.markSeen([order.id]);
        const target =
            order.state === 'done' && order.topic.id
                ? href.topic(order.topic.id)
                : href.orders(order.id);
        router.go(target);
    }

    markSeen(ids: string[]) {
        if (ids.every((id) => this.seen.has(id))) return;
        // Ids of orders the server no longer lists are dropped, so the list stays short.
        const known = new Set(this.server.map((order) => order.id));
        this.seen = new Set([...this.seen, ...ids].filter((id) => known.has(id)));
        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify([...this.seen]));
        } catch {
            // Without it the badge only counts again after a reload.
        }
    }

    /** Ended orders count as seen once their list or their topic is open. */
    markEndedSeen(orders: ContentOrder[]) {
        this.markSeen(
            orders
                .filter((order) => order.state === 'done' || order.state === 'failed')
                .map((order) => order.id),
        );
    }

    /** Returns a message to show beside the button when it fails. */
    async act(run: () => Promise<ContentOrder>): Promise<string | null> {
        try {
            this.server = upsert(this.server, await run());
            void this.refresh();
            return null;
        } catch (error) {
            return errorMessage(error);
        }
    }
    retry = (orderId: string) => this.act(() => api.queue.retry(orderId));
    retryTask = (orderId: string, taskId: string) =>
        this.act(() => api.queue.retryTask(orderId, taskId));
    cancel = (orderId: string) => this.act(() => api.queue.cancel(orderId));

    removeLocal = (id: string) => db.outbox.delete(id);

    async loadTimings() {
        try {
            this.timings = (await api.queue.timings()).current;
        } catch {
            // Without them the form only leaves out the wait.
        }
    }
}

export const orders = new OrdersState();

import type { Database } from 'bun:sqlite';
import {
    newId,
    type ContentAmount,
    type ContentTaskKind,
    type ContentTaskState,
    type Difficulty,
    type ErrorCode,
    type GenerationKind,
} from '@lp/contracts';
import type { PlannedTask } from './plan';

export interface StoredOrder {
    userId: string;
    id: string;
    topicId: string | null;
    topicName: string;
    kinds: GenerationKind[];
    difficulties: Difficulty[];
    amount: ContentAmount;
    instructions: string | null;
    createdAt: number;
    cancelledAt: number | null;
}

export interface StoredTask {
    id: string;
    userId: string;
    orderId: string;
    position: number;
    kind: ContentTaskKind;
    difficulty: Difficulty | null;
    state: ContentTaskState;
    attempts: number;
    retryAt: number | null;
    error: { code: ErrorCode; message: string } | null;
    /** A failure that stops the rest of its order: nothing after it could work. */
    blocksOrder: boolean;
    note: string | null;
    items: number;
    lessonIds: string[];
    startedAt: number | null;
    finishedAt: number | null;
}

export type Next = { order: StoredOrder; task: StoredTask } | { wakeAt: number | null };

interface OrderRow {
    user_id: string;
    id: string;
    topic_id: string | null;
    topic_name: string;
    kinds: string;
    difficulties: string;
    amount: ContentAmount;
    instructions: string | null;
    created_at: number;
    cancelled_at: number | null;
}

interface TaskRow {
    id: string;
    user_id: string;
    order_id: string;
    position: number;
    kind: ContentTaskKind;
    difficulty: Difficulty | null;
    state: ContentTaskState;
    attempts: number;
    retry_at: number | null;
    error_code: ErrorCode | null;
    error_message: string | null;
    blocks_order: number;
    note: string | null;
    items: number;
    lesson_ids: string;
    started_at: number | null;
    finished_at: number | null;
}

const PENDING = "('queued', 'running')";

/** Content orders and their tasks. Every write is one statement or one transaction. */
export class QueueStore {
    constructor(private readonly db: Database) {}

    /** Inserts the order unless one with its id exists; returns the stored one either way. */
    create(order: StoredOrder, tasks: PlannedTask[]): { order: StoredOrder; isNew: boolean } {
        return this.db
            .transaction(() => {
                const existing = this.order(order.userId, order.id);
                if (existing) return { order: existing, isNew: false };
                this.db
                    .query(
                        `insert into content_orders (user_id, id, topic_id, topic_name, kinds,
                        difficulties, amount, instructions, created_at, cancelled_at)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?, null)`,
                    )
                    .run(
                        order.userId,
                        order.id,
                        order.topicId,
                        order.topicName,
                        JSON.stringify(order.kinds),
                        JSON.stringify(order.difficulties),
                        order.amount,
                        order.instructions,
                        order.createdAt,
                    );
                const insert = this.db.query(
                    `insert into content_tasks (id, user_id, order_id, position, kind, difficulty, state)
                 values (?, ?, ?, ?, ?, ?, 'queued')`,
                );
                tasks.forEach((task, position) =>
                    insert.run(
                        newId(),
                        order.userId,
                        order.id,
                        position,
                        task.kind,
                        task.difficulty,
                    ),
                );
                return { order, isNew: true };
            })
            .immediate();
    }

    order(userId: string, id: string): StoredOrder | null {
        const row = this.db
            .query<OrderRow, [string, string]>(
                'select * from content_orders where user_id = ? and id = ?',
            )
            .get(userId, id);
        return row ? toOrder(row) : null;
    }

    /** Newest first. */
    orders(userId: string): StoredOrder[] {
        return this.db
            .query<OrderRow, [string]>(
                'select * from content_orders where user_id = ? order by created_at desc, id',
            )
            .all(userId)
            .map(toOrder);
    }

    tasks(userId: string, orderId: string): StoredTask[] {
        return this.db
            .query<TaskRow, [string, string]>(
                'select * from content_tasks where user_id = ? and order_id = ? order by position',
            )
            .all(userId, orderId)
            .map(toTask);
    }

    /**
     * The first pending task of each order, oldest order first. An order waits while its first
     * pending task waits for a retry, so later tasks still find what earlier ones stored.
     */
    next(now: number): Next {
        const candidates = this.db
            .query<TaskRow, []>(
                `select t.* from content_tasks t
                 join content_orders o on o.user_id = t.user_id and o.id = t.order_id
                 where t.state = 'queued'
                   and not exists (
                       select 1 from content_tasks f
                       where f.user_id = t.user_id and f.order_id = t.order_id
                         and f.state = 'failed' and f.blocks_order = 1
                   )
                   and t.position = (
                       select min(p.position) from content_tasks p
                       where p.user_id = t.user_id and p.order_id = t.order_id
                         and p.state = 'queued'
                   )
                 order by o.created_at, o.id`,
            )
            .all()
            .map(toTask);
        const ready = candidates.find((task) => (task.retryAt ?? 0) <= now);
        if (ready) return { task: ready, order: this.order(ready.userId, ready.orderId)! };
        const waits = candidates.map((task) => task.retryAt!);
        return { wakeAt: waits.length > 0 ? Math.min(...waits) : null };
    }

    /** After a restart nothing is running: what was is queued again. */
    recover(): number {
        return this.db
            .query(
                "update content_tasks set state = 'queued', started_at = null where state = 'running'",
            )
            .run().changes;
    }

    markRunning(taskId: string, now: number): void {
        this.db
            .query(
                "update content_tasks set state = 'running', started_at = ?, retry_at = null where id = ?",
            )
            .run(now, taskId);
    }

    /** Totals so far, saved as they happen so a later failure does not hide them. */
    progress(taskId: string, items: number, lessonIds: string[]): void {
        this.db
            .query('update content_tasks set items = ?, lesson_ids = ? where id = ?')
            .run(items, JSON.stringify(lessonIds), taskId);
    }

    finish(taskId: string, state: 'done' | 'skipped', note: string | null, now: number): void {
        this.db
            .query(
                `update content_tasks set state = ?, note = ?, finished_at = ?,
                    error_code = null, error_message = null, blocks_order = 0
                 where id = ?`,
            )
            .run(state, note, now, taskId);
    }

    /** With `retryAt` the task waits in the queue; without it, it fails until retried. */
    fail(
        taskId: string,
        error: { code: ErrorCode; message: string },
        options: { retryAt: number | null; blocksOrder: boolean },
        now: number,
    ): void {
        const state = options.retryAt === null ? 'failed' : 'queued';
        this.db
            .query(
                `update content_tasks set state = ?, attempts = attempts + 1, retry_at = ?,
                    error_code = ?, error_message = ?, blocks_order = ?,
                    finished_at = ?, started_at = case when ? = 'queued' then null else started_at end
                 where id = ?`,
            )
            .run(
                state,
                options.retryAt,
                error.code,
                error.message,
                Number(options.blocksOrder && state === 'failed'),
                state === 'failed' ? now : null,
                state,
                taskId,
            );
    }

    /** Back to the queue, without a pause, unless it was found while running. */
    requeueRunning(taskId: string): void {
        this.db
            .query(
                "update content_tasks set state = 'queued', started_at = null where id = ? and state = 'running'",
            )
            .run(taskId);
    }

    setTopic(userId: string, orderId: string, topicId: string, name: string): void {
        this.db
            .query(
                'update content_orders set topic_id = ?, topic_name = ? where user_id = ? and id = ?',
            )
            .run(topicId, name, userId, orderId);
    }

    /** Queued tasks are cancelled; a running one finishes and keeps what it stores. */
    cancel(userId: string, orderId: string, now: number): void {
        this.db.transaction(() => {
            this.db
                .query(
                    `update content_orders set cancelled_at = coalesce(cancelled_at, ?)
                     where user_id = ? and id = ?`,
                )
                .run(now, userId, orderId);
            this.db
                .query(
                    `update content_tasks set state = 'cancelled', retry_at = null, finished_at = ?
                     where user_id = ? and order_id = ? and state in ('queued', 'failed')`,
                )
                .run(now, userId, orderId);
        })();
    }

    isCancelled(userId: string, orderId: string): boolean {
        return this.order(userId, orderId)?.cancelledAt != null;
    }

    /** Failed tasks of the order, or only `taskId`, go back to the queue with a fresh count. */
    retry(userId: string, orderId: string, taskId?: string): number {
        return this.db
            .query(
                `update content_tasks set state = 'queued', attempts = 0, retry_at = null,
                    error_code = null, error_message = null, blocks_order = 0,
                    started_at = null, finished_at = null
                 where user_id = ? and order_id = ? and state = 'failed'
                   and (? is null or id = ?)`,
            )
            .run(userId, orderId, taskId ?? null, taskId ?? null).changes;
    }

    /** Failed because of the settings (no key, a rejected key): worth trying once they change. */
    retryFailedBy(codes: ErrorCode[]): number {
        const list = codes.map(() => '?').join(', ');
        return this.db
            .query(
                `update content_tasks set state = 'queued', attempts = 0, retry_at = null,
                    error_code = null, error_message = null, blocks_order = 0,
                    started_at = null, finished_at = null
                 where state = 'failed' and error_code in (${list})`,
            )
            .run(...codes).changes;
    }

    hasPending(userId: string, orderId: string): boolean {
        const row = this.db
            .query<{ found: number }, [string, string]>(
                `select 1 as found from content_tasks
                 where user_id = ? and order_id = ? and state in ${PENDING} limit 1`,
            )
            .get(userId, orderId);
        return row !== null;
    }

    remove(userId: string, orderId: string): void {
        this.db.transaction(() => {
            this.db
                .query('delete from content_tasks where user_id = ? and order_id = ?')
                .run(userId, orderId);
            this.db
                .query('delete from content_orders where user_id = ? and id = ?')
                .run(userId, orderId);
        })();
    }
}

const toOrder = (row: OrderRow): StoredOrder => ({
    userId: row.user_id,
    id: row.id,
    topicId: row.topic_id,
    topicName: row.topic_name,
    kinds: JSON.parse(row.kinds),
    difficulties: JSON.parse(row.difficulties),
    amount: row.amount,
    instructions: row.instructions,
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at,
});

const toTask = (row: TaskRow): StoredTask => ({
    id: row.id,
    userId: row.user_id,
    orderId: row.order_id,
    position: row.position,
    kind: row.kind,
    difficulty: row.difficulty,
    state: row.state,
    attempts: row.attempts,
    retryAt: row.retry_at,
    error: row.error_code ? { code: row.error_code, message: row.error_message ?? '' } : null,
    blocksOrder: row.blocks_order === 1,
    note: row.note,
    items: row.items,
    lessonIds: JSON.parse(row.lesson_ids),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
});

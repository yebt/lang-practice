import type { Database } from 'bun:sqlite';
import { type Changes, emptyChanges, type TableName, TABLES } from '@lp/contracts';
import { linksOf } from '../graph/links';
import type { EmbeddableType, KnowledgeStore } from '../ports';

type Row = Changes[TableName][number];

interface RowStoreOptions {
    vectors: { remove(userId: string, type: EmbeddableType, id: string): void };
    /** Runs after the commit, only if a row that takes part in embeddings was written. */
    onTextChange?: () => void;
}

/** Tables whose rows have a vector of their own. */
const VECTOR_TYPES: Partial<Record<TableName, EmbeddableType>> = {
    topics: 'topic',
    senses: 'sense',
    exercises: 'exercise',
};

export class RowStore implements KnowledgeStore {
    constructor(
        private readonly db: Database,
        private readonly options: RowStoreOptions,
    ) {}

    snapshot(userId: string): Changes {
        const rows = this.db
            .query<StoredBody, [string]>(
                `select table_name, body from rows
                 where user_id = ? and deleted_at is null order by rev`,
            )
            .all(userId);
        return toChanges(rows);
    }

    /** Last write wins by `updatedAt`, all or nothing. */
    apply(userId: string, changes: Changes): void {
        let hasTextChanges = false;
        this.db
            .transaction(() => {
                let rev = this.lastRev(userId);
                for (const table of TABLES) {
                    for (const row of changes[table]) {
                        const stored = this.updatedAt(userId, table, row.id);
                        if (stored === row.updatedAt) continue;
                        rev++;
                        if (stored !== null && stored > row.updatedAt) {
                            // Re-emits the winner to the client that just lost.
                            this.bump(userId, table, row.id, rev);
                            continue;
                        }
                        this.write(userId, table, row, rev);
                        hasTextChanges ||= table === 'entries' || table in VECTOR_TYPES;
                    }
                }
            })
            .immediate();
        if (hasTextChanges) this.options.onTextChange?.();
    }

    /** Rows with `rev > cursor` in revision order; a row that moves is seen again later. */
    changesSince(userId: string, cursor: number, limit: number) {
        const rows = this.db
            .query<StoredBody & { rev: number }, [string, number, number]>(
                `select table_name, body, rev from rows
                 where user_id = ? and rev > ? order by rev limit ?`,
            )
            .all(userId, cursor, limit + 1);
        const page = rows.slice(0, limit);
        return {
            changes: toChanges(page),
            cursor: page.at(-1)?.rev ?? cursor,
            hasMore: rows.length > limit,
        };
    }

    private lastRev(userId: string): number {
        return this.db
            .query<{ rev: number }, [string]>(
                'select coalesce(max(rev), 0) as rev from rows where user_id = ?',
            )
            .get(userId)!.rev;
    }

    private updatedAt(userId: string, table: TableName, id: string): number | null {
        const row = this.db
            .query<{ updated_at: number }, [string, string, string]>(
                'select updated_at from rows where table_name = ? and user_id = ? and id = ?',
            )
            .get(table, userId, id);
        return row?.updated_at ?? null;
    }

    private bump(userId: string, table: TableName, id: string, rev: number): void {
        this.db
            .query('update rows set rev = ? where table_name = ? and user_id = ? and id = ?')
            .run(rev, table, userId, id);
    }

    private write(userId: string, table: TableName, row: Row, rev: number): void {
        this.db
            .query(
                `insert or replace into rows
                 (user_id, table_name, id, rev, updated_at, deleted_at, body)
                 values (?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(userId, table, row.id, rev, row.updatedAt, row.deletedAt, JSON.stringify(row));
        this.relink(userId, table, row);
        const vectorType = VECTOR_TYPES[table];
        if (vectorType && row.deletedAt !== null) {
            this.options.vectors.remove(userId, vectorType, row.id);
        }
    }

    private relink(userId: string, table: TableName, row: Row): void {
        this.db
            .query('delete from links where user_id = ? and owner_type = ? and owner_id = ?')
            .run(userId, table, row.id);
        if (row.deletedAt !== null) return;
        const insert = this.db.query('insert into links values (?, ?, ?, ?, ?, ?, ?, ?)');
        for (const { from, to, relation } of linksOf(table, row as never)) {
            insert.run(userId, table, row.id, ...from, ...to, relation);
        }
    }
}

interface StoredBody {
    table_name: TableName;
    body: string;
}

function toChanges(rows: StoredBody[]): Changes {
    const changes = emptyChanges();
    for (const { table_name, body } of rows) changes[table_name].push(JSON.parse(body) as never);
    return changes;
}

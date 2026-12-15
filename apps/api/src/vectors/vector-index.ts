import type { Database } from 'bun:sqlite';
import { getMeta, setMeta } from '../db/database';
import type { EmbeddableType, VectorIndex } from '../ports';

export interface PendingText {
    userId: string;
    type: EmbeddableType;
    id: string;
    text: string;
}

/** sqlite-vec refuses larger queries. */
const MAX_K = 4096;

/**
 * `embedded` remembers which text each vector was computed from, so pending work is a plain
 * comparison with the current rows and survives restarts.
 */
export class SqliteVectorIndex implements VectorIndex {
    constructor(private readonly db: Database) {}

    isFrom(model: string): boolean {
        return getMeta(this.db, 'embedding_model') === model;
    }

    nearest(userId: string, type: EmbeddableType, vector: Float32Array, limit: number) {
        const k = Math.min(Math.floor(limit), MAX_K);
        if (k < 1 || vector.length !== this.dimension()) return [];
        // User and type are partition keys: they are applied before counting the k neighbours.
        return this.db
            .query<{ id: string; similarity: number }, [Float32Array, number, string, string]>(
                // Materialized because sqlite-vec rejects a null check inside its own query. The
                // distance is null when a vector is all zeros.
                `with v as materialized (
                    select rowid, distance from vectors
                    where embedding match ? and k = ? and user_id = ? and type = ?
                 )
                 select e.id, 1 - v.distance as similarity
                 from v join embedded e on e.vector_id = v.rowid
                 where v.distance is not null
                 order by v.distance`,
            )
            .all(vector, k, userId, type);
    }

    /** Live rows whose current text has no vector. */
    pending(): PendingText[] {
        return this.db
            .query<PendingText, []>(
                `select c.user_id as userId, c.type, c.id, c.text
                 from embeddable c left join embedded e using (user_id, type, id)
                 where e.text is not c.text`,
            )
            .all();
    }

    /** Vectors of another model are not comparable, so they are discarded. */
    useModel(model: string): void {
        if (this.isFrom(model)) return;
        this.db.transaction(() => {
            this.clear();
            setMeta(this.db, 'embedding_model', model);
        })();
    }

    /**
     * Skips items whose text changed meanwhile. Returns whether the index had to be rebuilt, which
     * makes every other row pending again.
     */
    save(model: string, items: (PendingText & { vector: Float32Array })[]): boolean {
        const dimension = items[0]?.vector.length;
        if (!dimension) return false;
        return this.db
            .transaction(() => {
                this.useModel(model);
                const isRebuilt = this.dimension() !== dimension;
                if (isRebuilt) this.create(dimension);
                for (const item of items) {
                    if (this.currentText(item) === item.text) this.put(item);
                }
                return isRebuilt;
            })
            .immediate();
    }

    remove(userId: string, type: EmbeddableType, id: string): void {
        const row = this.db
            .query<{ vector_id: number }, [string, string, string]>(
                `delete from embedded where user_id = ? and type = ? and id = ?
                 returning vector_id`,
            )
            .get(userId, type, id);
        if (row) this.db.query('delete from vectors where rowid = ?').run(row.vector_id);
    }

    /** Covers what `remove` cannot see, such as senses whose entry was deleted. */
    removeOrphans(): void {
        const orphans = this.db
            .query<Omit<PendingText, 'text'>, []>(
                `select user_id as userId, type, id from embedded
                 except select user_id, type, id from embeddable`,
            )
            .all();
        if (orphans.length === 0) return;
        this.db.transaction(() => {
            for (const { userId, type, id } of orphans) this.remove(userId, type, id);
        })();
    }

    private put({ userId, type, id, text, vector }: PendingText & { vector: Float32Array }): void {
        this.remove(userId, type, id);
        const { vector_id } = this.db
            .query<{ vector_id: number }, [string, string, string, string]>(
                `insert into embedded (user_id, type, id, text) values (?, ?, ?, ?)
                 returning vector_id`,
            )
            .get(userId, type, id, text)!;
        this.db
            .query('insert into vectors (rowid, user_id, type, embedding) values (?, ?, ?, ?)')
            .run(vector_id, userId, type, vector);
    }

    private currentText({ userId, type, id }: PendingText): string | null {
        const row = this.db
            .query<{ text: string }, [string, string, string]>(
                'select text from embeddable where user_id = ? and type = ? and id = ?',
            )
            .get(userId, type, id);
        return row?.text ?? null;
    }

    private dimension(): number | null {
        const value = getMeta(this.db, 'embedding_dimension');
        return value === null ? null : Number(value);
    }

    private clear(): void {
        this.db.run('drop table if exists vectors');
        this.db.run('delete from embedded');
        this.db.run("delete from meta where key = 'embedding_dimension'");
    }

    private create(dimension: number): void {
        this.clear();
        this.db.run(`create virtual table vectors using vec0(
            user_id text partition key,
            type text partition key,
            embedding float[${dimension}] distance_metric=cosine
        )`);
        setMeta(this.db, 'embedding_dimension', String(dimension));
    }
}

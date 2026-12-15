import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as sqliteVec from 'sqlite-vec';
import { migrate } from './migrations';

export function openDatabase(path: string): Database {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    const db = new Database(path, { create: true, strict: true });
    db.run('pragma journal_mode = wal');
    db.run('pragma synchronous = normal');
    db.run('pragma busy_timeout = 5000');
    sqliteVec.load(db);
    migrate(db);
    return db;
}

export function getMeta(db: Database, key: string): string | null {
    const row = db
        .query<{ value: string }, [string]>('select value from meta where key = ?')
        .get(key);
    return row?.value ?? null;
}

export function setMeta(db: Database, key: string, value: string): void {
    db.query('insert or replace into meta (key, value) values (?, ?)').run(key, value);
}

/** Identifies this database file; clients resend everything when it changes. */
export function serverIdOf(db: Database): string {
    return getMeta(db, 'server_id')!;
}

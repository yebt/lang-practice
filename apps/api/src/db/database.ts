import { Database } from 'bun:sqlite';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import * as sqliteVec from 'sqlite-vec';
import { migrate } from './migrations';

export function openDatabase(path: string): Database {
    if (path !== ':memory:') {
        mkdirSync(dirname(path), { recursive: true });
        restrictToOwner(path);
    }
    const db = new Database(path, { create: true, strict: true });
    db.run('pragma journal_mode = wal');
    db.run('pragma synchronous = normal');
    db.run('pragma busy_timeout = 5000');
    sqliteVec.load(db);
    migrate(db);
    return db;
}

/**
 * The database holds the API key. SQLite gives its -wal and -shm files the mode of the main file,
 * so creating that one first leaves no moment in which others can read them.
 */
function restrictToOwner(path: string): void {
    closeSync(openSync(path, 'a', 0o600));
    for (const file of [path, `${path}-wal`, `${path}-shm`]) {
        if (existsSync(file)) chmodSync(file, 0o600);
    }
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

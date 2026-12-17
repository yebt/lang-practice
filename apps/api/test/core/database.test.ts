import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { chmodSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, serverIdOf } from '../../src/db/database';
import { migrate } from '../../src/db/migrations';
import { RowStore } from '../../src/db/row-store';
import { SqliteVectorIndex } from '../../src/vectors/vector-index';
import { changes, topic, withTempDir } from './helpers';

test('creates missing directories, enables WAL and survives reopening', () => {
    withTempDir((dir) => {
        const path = join(dir, 'nested/deep/app.db');
        const first = openDatabase(path);
        expect(first.query('pragma journal_mode').get()).toEqual({ journal_mode: 'wal' });
        const serverId = serverIdOf(first);
        new RowStore(first, { vectors: new SqliteVectorIndex(first) }).apply(
            'u',
            changes({ topics: [topic('t1')] }),
        );
        first.close();

        const second = openDatabase(path);
        const store = new RowStore(second, { vectors: new SqliteVectorIndex(second) });
        expect(serverIdOf(second)).toBe(serverId);
        expect(store.snapshot('u').topics).toEqual([topic('t1')]);
        second.close();
    });
});

test('two databases have different ids', () => {
    expect(serverIdOf(openDatabase(':memory:'))).not.toBe(serverIdOf(openDatabase(':memory:')));
});

test('applies only the missing migrations to an existing file', () => {
    const db = new Database(':memory:');
    const first = (d: Database) => void d.run('create table a (x)');
    const second = (d: Database) => void d.run('create table b (x)');
    migrate(db, [first]);
    db.run('insert into a values (1)');
    migrate(db, [first, second]);
    migrate(db, [first, second]);
    expect(db.query('select x from a').all()).toEqual([{ x: 1 }]);
    expect(db.query('pragma user_version').get()).toEqual({ user_version: 2 });
});

test('a failing migration leaves the file as it was', () => {
    const db = new Database(':memory:');
    const broken = (d: Database) => {
        d.run('create table a (x)');
        throw new Error('boom');
    };
    expect(() => migrate(db, [broken])).toThrow('boom');
    expect(db.query('pragma user_version').get()).toEqual({ user_version: 0 });
    expect(db.query("select name from sqlite_master where name = 'a'").get()).toBeNull();
});

test('refuses a file written by a newer version', () => {
    const db = new Database(':memory:');
    db.run('pragma user_version = 99');
    expect(() => migrate(db)).toThrow('newer');
});

test('an existing database gets the newer tables and keeps its data', () => {
    withTempDir((dir) => {
        const path = join(dir, 'app.db');
        const old = openDatabase(path);
        const serverId = serverIdOf(old);
        new RowStore(old, { vectors: new SqliteVectorIndex(old) }).apply(
            'u',
            changes({ topics: [topic('t1')] }),
        );
        // Back to the first released version.
        for (const table of ['settings', 'content_orders', 'content_tasks', 'ai_timings']) {
            old.run(`drop table ${table}`);
        }
        old.run('pragma user_version = 1');
        old.close();

        const db = openDatabase(path);
        expect(db.query('select * from settings').all()).toEqual([]);
        expect(db.query('select * from content_orders').all()).toEqual([]);
        expect(serverIdOf(db)).toBe(serverId);
        const store = new RowStore(db, { vectors: new SqliteVectorIndex(db) });
        expect(store.snapshot('u').topics).toEqual([topic('t1')]);
        db.close();
    });
});

test('only the owner can read the database files, new or existing', () => {
    withTempDir((dir) => {
        const path = join(dir, 'app.db');
        const files = ['', '-wal', '-shm'].map((suffix) => path + suffix);
        const modes = () => files.map((file) => statSync(file).mode & 0o777);
        const first = openDatabase(path);
        first.run("insert into meta values ('a', 'b')");
        expect(modes()).toEqual([0o600, 0o600, 0o600]);

        for (const file of files) chmodSync(file, 0o644);
        const second = openDatabase(path);
        expect(modes()).toEqual([0o600, 0o600, 0o600]);
        second.close();
        first.close();
    });
});

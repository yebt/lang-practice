import type { Database } from 'bun:sqlite';
import { newId } from '@lp/contracts';

type Migration = (db: Database) => void;

/** Append only: a released migration never changes. */
const MIGRATIONS: Migration[] = [createSchema, createSettings];

export function migrate(db: Database, migrations: Migration[] = MIGRATIONS): void {
    const version = db.query<{ user_version: number }, []>('pragma user_version').get()!;
    const from = version.user_version;
    if (from > migrations.length) {
        throw new Error(`The database (version ${from}) was written by a newer version of the app`);
    }
    if (from === migrations.length) return;
    db.transaction(() => {
        for (const migration of migrations.slice(from)) migration(db);
        db.run(`pragma user_version = ${migrations.length}`);
    }).immediate();
}

/**
 * All synced tables share `rows`: sync needs one revision order across them, and the contract
 * already validates the body. What must be queried is derived: `links` for the graph and
 * `embeddable` for the vectors.
 */
function createSchema(db: Database): void {
    db.run('create table meta (key text primary key, value text not null) without rowid');
    db.query("insert into meta (key, value) values ('server_id', ?)").run(newId());

    db.run(`create table rows (
        user_id text not null,
        table_name text not null,
        id text not null,
        rev integer not null,
        updated_at integer not null,
        deleted_at integer,
        body text not null,
        primary key (table_name, user_id, id)
    )`);
    db.run('create unique index rows_by_rev on rows (user_id, rev)');

    db.run(`create table links (
        user_id text not null,
        owner_type text not null,
        owner_id text not null,
        from_type text not null,
        from_id text not null,
        to_type text not null,
        to_id text not null,
        relation text not null
    )`);
    db.run('create index links_by_owner on links (user_id, owner_type, owner_id)');
    db.run('create index links_by_from on links (user_id, from_type, from_id)');
    db.run('create index links_by_to on links (user_id, to_type, to_id)');

    db.run(`create view embeddable (user_id, type, id, text) as
        select user_id, 'topic', id, body ->> '$.name'
        from rows where table_name = 'topics' and deleted_at is null
        union all
        select s.user_id, 'sense', s.id,
            (e.body ->> '$.english') || ' (' || (s.body ->> '$.partOfSpeech') || '): ' ||
            (select group_concat(value, ', ') from json_each(s.body, '$.translations'))
        from rows s
        join rows e on e.table_name = 'entries' and e.user_id = s.user_id
            and e.id = s.body ->> '$.entryId' and e.deleted_at is null
        where s.table_name = 'senses' and s.deleted_at is null
        union all
        select user_id, 'exercise', id, (body ->> '$.prompt') || ': ' || (body ->> '$.answers[0]')
        from rows where table_name = 'exercises' and deleted_at is null`);

    // The vec0 table is created with the first embedding, which decides its dimension.
    db.run(`create table embedded (
        vector_id integer primary key,
        user_id text not null,
        type text not null,
        id text not null,
        text text not null,
        unique (user_id, type, id)
    )`);
}

/** Apart from `rows`, so the key can never travel through sync. */
function createSettings(db: Database): void {
    db.run(`create table settings (
        user_id text primary key,
        api_key text,
        models text
    ) without rowid`);
}

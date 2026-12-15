import { createAi } from './ai';
import { createApp } from './app';
import type { Config } from './config';
import { openDatabase } from './db/database';
import { RowStore } from './db/row-store';
import { LOCAL_USER_ID } from './ports';
import { settingsRoutes } from './settings/routes';
import { SettingsStore } from './settings/store';
import { createIndexer } from './vectors/indexer';
import { SqliteVectorIndex } from './vectors/vector-index';

interface ComposeOptions {
    fetch?: typeof fetch;
    indexDelayMs?: number;
}

/** Wires the whole server; the caller starts and stops it. */
export function compose(config: Config, options: ComposeOptions = {}) {
    const { fetch = globalThis.fetch, indexDelayMs } = options;
    const db = openDatabase(config.databasePath);
    const vectors = new SqliteVectorIndex(db);
    const settings = new SettingsStore(db, config.ai, () => indexer.reconfigure());
    const ai = createAi({ settings: (userId) => settings.current(userId), fetch });
    const indexer = createIndexer({
        vectors,
        // One index serves everyone, so with several users its model needs a setting of its own.
        embedder: () => ai.embedder(LOCAL_USER_ID),
        delayMs: indexDelayMs,
    });
    const store = new RowStore(db, { vectors, onTextChange: () => indexer.schedule() });
    const app = createApp({
        ...config,
        db,
        store,
        vectors,
        ai,
        settings: settingsRoutes({ settings, fetch }),
    });
    return { app, db, store, vectors, ai, indexer };
}

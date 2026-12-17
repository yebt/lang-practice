import { createAi } from './ai';
import { TimingStore } from './ai/timings';
import { createApp } from './app';
import type { Config } from './config';
import { openDatabase } from './db/database';
import { RowStore } from './db/row-store';
import { LOCAL_USER_ID } from './ports';
import { createEstimates, createQueue, createRunner } from './queue';
import { createCatalogue } from './settings/catalogue';
import { settingsRoutes } from './settings/routes';
import { SettingsStore } from './settings/store';
import { createIndexer } from './vectors/indexer';
import { SqliteVectorIndex } from './vectors/vector-index';

interface ComposeOptions {
    fetch?: typeof fetch;
    indexDelayMs?: number;
    log?: (line: string) => void;
}

/** Wires the whole server; the caller starts and stops it. */
export function compose(config: Config, options: ComposeOptions = {}) {
    const { fetch = globalThis.fetch, indexDelayMs, log } = options;
    const db = openDatabase(config.databasePath);
    const vectors = new SqliteVectorIndex(db);
    const settings = new SettingsStore(db, config.ai, () => {
        indexer.reconfigure();
        queue.settingsChanged();
    });
    const catalogue = createCatalogue({ fetch });
    const timings = new TimingStore(db);
    const ai = createAi({
        settings: (userId) => settings.current(userId),
        fetch,
        reasoningFor: catalogue.reasoningFor,
        record: (sample) => timings.record(sample),
        ...(log && { log }),
    });
    const indexer = createIndexer({
        vectors,
        // One index serves everyone, so with several users its model needs a setting of its own.
        embedder: () => ai.embedder(LOCAL_USER_ID),
        delayMs: indexDelayMs,
    });
    const store = new RowStore(db, { vectors, onTextChange: () => indexer.schedule() });
    const estimates = createEstimates(timings, (userId) => settings.current(userId).models);
    const queue = createQueue({
        db,
        knowledge: store,
        run: createRunner({ servicesFor: ai.services({ store, vectors }), knowledge: store }),
        ...estimates,
        ...(log && { log }),
    });
    const app = createApp({
        ...config,
        db,
        store,
        vectors,
        ai,
        settings: settingsRoutes({ settings, catalogue, fetch }),
        queue: queue.routes,
    });
    return { app, db, store, vectors, ai, indexer, queue };
}

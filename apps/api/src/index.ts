import { createAi } from './ai';
import { createApp, MAX_SYNC_BYTES } from './app';
import { loadConfig, readEnvFile } from './config';
import { openDatabase } from './db/database';
import { RowStore } from './db/row-store';
import { createIndexer } from './vectors/indexer';
import { SqliteVectorIndex } from './vectors/vector-index';

const config = loadConfig({ ...readEnvFile(), ...process.env });
const db = openDatabase(config.databasePath);
const vectors = new SqliteVectorIndex(db);
const ai = createAi(config.ai);
const indexer = createIndexer({ vectors, embedder: ai.embedder });
const store = new RowStore(db, { vectors, onTextChange: () => indexer.schedule() });
const app = createApp({ ...config, db, store, vectors, ai });

const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    // Bun's maximum: generating content takes longer than the default 10 seconds.
    idleTimeout: 255,
    // Above the limit of the app, whose 413 is JSON; Bun's is an empty response.
    maxRequestBodySize: 2 * MAX_SYNC_BYTES,
    fetch: (request) => app.fetch(request),
});
indexer.schedule();
console.log(`Listening on ${server.url} (AI ${ai.isEnabled ? ai.model : 'disabled'})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
        indexer.stop();
        await server.stop(true);
        db.close();
        process.exit(0);
    });
}

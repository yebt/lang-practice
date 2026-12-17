import { MAX_SYNC_BYTES } from './app';
import { compose } from './compose';
import { loadConfig, readEnvFile } from './config';
import { LOCAL_USER_ID } from './ports';

const config = loadConfig({ ...readEnvFile(), ...process.env });
const { app, db, ai, indexer, queue } = compose(config, { log: console.log });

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
queue.worker.start();
const { isAiEnabled, model } = ai.status(LOCAL_USER_ID);
console.log(`Listening on ${server.url} (AI ${isAiEnabled ? model : 'disabled'})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, async () => {
        indexer.stop();
        // The running task goes back to the queue; a model that ignores the abort is not waited for.
        await Promise.race([queue.worker.stop(), Bun.sleep(2_000)]);
        await server.stop(true);
        db.close();
        process.exit(0);
    });
}

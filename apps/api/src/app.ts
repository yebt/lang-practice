import type { Database } from 'bun:sqlite';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import type { Ai } from './ai';
import { serverIdOf } from './db/database';
import type { RowStore } from './db/row-store';
import { errorResponse, handleError } from './errors';
import { graphRoutes } from './graph/routes';
import { guardOrigin } from './origin';
import type { VectorIndex } from './ports';
import { webApp } from './static';
import { syncRoutes } from './sync/routes';
import { type AppEnv, resolveUser } from './user';

export interface AppDeps {
    db: Database;
    store: RowStore;
    vectors: VectorIndex;
    ai: Pick<Ai, 'status' | 'routes'>;
    /** Mounted at /api/settings. */
    settings: Hono<AppEnv>;
    /** Mounted at /api/queue. */
    queue: Hono<AppEnv>;
    host: string;
    allowedOrigins: string[];
    webRoot: string;
    syncPageSize?: number;
}

const MIB = 1024 * 1024;
/** A client may resend everything it has to rebuild a lost database. */
export const MAX_SYNC_BYTES = 32 * MIB;

const limitBody = (maxSize: number) =>
    bodyLimit({
        maxSize,
        onError: () => {
            throw new HTTPException(413, { message: 'La solicitud es demasiado grande.' });
        },
    });

export function createApp(deps: AppDeps) {
    const { db, store, vectors, ai, allowedOrigins } = deps;
    const limitSync = limitBody(MAX_SYNC_BYTES);
    const limitOther = limitBody(MIB);

    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.notFound((c) => errorResponse(c, 404, 'not_found', 'No encontrado.'));
    app.use(guardOrigin(deps));
    app.use(
        '/api/*',
        cors({ origin: allowedOrigins, allowMethods: ['GET', 'POST', 'PUT', 'DELETE'] }),
    );
    app.use('/api/*', (c, next) => (c.req.path === '/api/sync' ? limitSync : limitOther)(c, next));
    app.use('/api/*', resolveUser);

    app.get('/api/status', (c) => c.json(ai.status(c.get('userId'))));
    app.route('/api/sync', syncRoutes(store, serverIdOf(db), deps.syncPageSize ?? 1000));
    app.route('/api/graph', graphRoutes(db));
    app.route('/api/ai', ai.routes({ store, vectors }));
    app.route('/api/settings', deps.settings);
    app.route('/api/queue', deps.queue);
    app.all('/api/*', (c) => c.notFound());

    for (const handler of webApp(deps.webRoot)) app.get('*', handler);
    return app;
}

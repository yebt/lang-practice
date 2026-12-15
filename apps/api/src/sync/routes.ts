import { type SyncResponse, syncRequestSchema } from '@lp/contracts';
import { Hono } from 'hono';
import type { RowStore } from '../db/row-store';
import type { AppEnv } from '../user';
import { validate } from '../validate';

export function syncRoutes(store: RowStore, serverId: string, pageSize: number) {
    return new Hono<AppEnv>().post('/', validate('json', syncRequestSchema), (c) => {
        const userId = c.get('userId');
        const request = c.req.valid('json');
        store.apply(userId, request.changes);
        const cursor = request.serverId === serverId ? request.cursor : 0;
        const page = store.changesSince(userId, cursor, pageSize);
        return c.json({ serverId, ...page } satisfies SyncResponse);
    });
}

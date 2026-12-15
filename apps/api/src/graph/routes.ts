import type { Database } from 'bun:sqlite';
import { type GraphResponse, nodeTypeSchema } from '@lp/contracts';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { AppEnv } from '../user';
import { validate } from '../validate';
import { exploreGraph } from './graph';

const querySchema = z.object({ depth: z.coerce.number().int().min(1).max(3).default(1) });

export function graphRoutes(db: Database) {
    return new Hono<AppEnv>().get('/:type/:id', validate('query', querySchema), (c) => {
        const type = nodeTypeSchema.safeParse(c.req.param('type'));
        const { depth } = c.req.valid('query');
        const graph =
            type.success &&
            exploreGraph(db, c.get('userId'), { type: type.data, id: c.req.param('id') }, depth);
        if (!graph) throw new HTTPException(404, { message: 'El elemento no existe.' });
        return c.json(graph satisfies GraphResponse);
    });
}

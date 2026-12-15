import {
    enrichRequestSchema,
    explainRequestSchema,
    generateRequestSchema,
    resolveTopicRequestSchema,
} from '@lp/contracts';
import { type Context, Hono } from 'hono';
import { parseInput, readJson } from '../validate';
import { enrich } from './enrich';
import { generate } from './generate';
import type { AiServices } from './services';

/** Generating may chain several calls; the server closes idle connections at 255 seconds. */
const GENERATE_TIMEOUT_MS = 240_000;

type AiEnv = { Variables: { userId: string } };

/**
 * Handlers take the services before their first await: a request finishes with the settings it
 * started with.
 */
export function createRoutes(servicesFor: (userId: string) => AiServices): Hono {
    const app = new Hono<AiEnv>();
    const servicesOf = (c: Context<AiEnv>) => servicesFor(c.get('userId'));

    app.post('/enrich', async (c) => {
        const { contextFor } = servicesOf(c);
        const request = parseInput(enrichRequestSchema, await readJson(c));
        return c.json(await enrich(contextFor('enrich'), request, c.req.raw.signal));
    });
    app.post('/topics/resolve', async (c) => {
        const { resolveTopic } = servicesOf(c);
        const request = parseInput(resolveTopicRequestSchema, await readJson(c));
        return c.json(await resolveTopic(c.get('userId'), request));
    });
    app.post('/generate', async (c) => {
        const { contextFor } = servicesOf(c);
        const request = parseInput(generateRequestSchema, await readJson(c));
        const signal = AbortSignal.any([
            c.req.raw.signal,
            AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        ]);
        return c.json(await generate(contextFor(request.kind), c.get('userId'), request, signal));
    });
    app.post('/explain', async (c) => {
        const { explain } = servicesOf(c);
        const { review } = parseInput(explainRequestSchema, await readJson(c));
        return c.json({ explanation: await explain(c.get('userId'), review) });
    });
    // The published signature is the plain type; `userId` is the core's to provide.
    return app as unknown as Hono;
}

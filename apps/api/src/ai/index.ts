import {
    enrichRequestSchema,
    explainRequestSchema,
    generateRequestSchema,
    resolveTopicRequestSchema,
} from '@lp/contracts';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import type { Embedder, KnowledgeStore, VectorIndex } from '../ports';
import { createCompleter } from './completion';
import type { AiContext } from './context';
import { createEmbedder } from './embedder';
import { enrich } from './enrich';
import { AiError } from './errors';
import { createExplainer } from './explain';
import { generate } from './generate';
import { createTransport } from './openrouter';
import { createTopicResolver } from './topics';

const CALL_TIMEOUT_MS = 90_000;
/** Generating may chain several calls; the server closes idle connections at 255 seconds. */
const GENERATE_TIMEOUT_MS = 240_000;

export interface AiConfig {
    apiKey: string | null;
    model: string;
    embeddingModel: string;
    fetch?: typeof fetch;
}

export interface AiDeps {
    store: KnowledgeStore;
    vectors: VectorIndex;
    now?: () => number;
}

export interface Ai {
    isEnabled: boolean;
    model: string | null;
    embedder: Embedder | null;
    /** Mounted at /api/ai by the core, after the middleware that sets `userId`. */
    routes(deps: AiDeps): Hono;
}

type AiEnv = { Variables: { userId: string } };

export function createAi(config: AiConfig): Ai {
    // A blank line in .env means "no key", not an invalid one.
    const apiKey = config.apiKey?.trim() || null;
    const transport = createTransport({
        apiKey,
        fetch: config.fetch ?? fetch,
        timeoutMs: CALL_TIMEOUT_MS,
    });
    const embedder = apiKey ? createEmbedder(transport, config.embeddingModel) : null;

    return {
        isEnabled: apiKey !== null,
        model: apiKey ? config.model : null,
        embedder,
        routes: ({ store, vectors, now = Date.now }) =>
            createRoutes({
                complete: createCompleter(transport, config.model),
                embedder,
                store,
                vectors,
                now,
                random: Math.random,
            }),
    };
}

function createRoutes(ctx: AiContext): Hono {
    const resolveTopic = createTopicResolver(ctx);
    const explain = createExplainer(ctx);
    const app = new Hono<AiEnv>();

    app.post('/enrich', async (c) =>
        c.json(await enrich(ctx, await readBody(c, enrichRequestSchema), c.req.raw.signal)),
    );
    app.post('/topics/resolve', async (c) =>
        c.json(await resolveTopic(c.get('userId'), await readBody(c, resolveTopicRequestSchema))),
    );
    app.post('/generate', async (c) => {
        const request = await readBody(c, generateRequestSchema);
        const signal = AbortSignal.any([
            c.req.raw.signal,
            AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        ]);
        return c.json(await generate(ctx, c.get('userId'), request, signal));
    });
    app.post('/explain', async (c) => {
        const { review } = await readBody(c, explainRequestSchema);
        return c.json({ explanation: await explain(c.get('userId'), review) });
    });
    // The published signature is the plain type; `userId` is the core's to provide.
    return app as unknown as Hono;
}

async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
    const result = schema.safeParse(await c.req.json().catch(() => null));
    if (result.success) return result.data;
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    const detail = fields.filter(Boolean).join(', ');
    throw new AiError(
        'validation',
        400,
        detail ? `Datos no válidos: ${detail}.` : 'La solicitud no es válida.',
    );
}

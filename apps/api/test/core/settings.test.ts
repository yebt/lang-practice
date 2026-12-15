import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import {
    AI_ACTIONS,
    type AiAction,
    emptyChanges,
    errorResponseSchema,
    type ModelOption,
    type ModelSettings,
    modelSearchResponseSchema,
    settingsSchema,
    statusSchema,
} from '@lp/contracts';
import { compose } from '../../src/compose';
import { loadConfig } from '../../src/config';
import { changes, topic, withTempDir } from './helpers';

const KEY = 'sk-or-v1-first-key-AAAA';
const OTHER_KEY = 'sk-or-v1-second-key-BBBB';
const ENV_KEY = 'sk-or-v1-environment-CCCC';

const option = (id: string): ModelOption => ({
    id,
    name: id,
    inputPrice: null,
    outputPrice: null,
    contextLength: null,
});
const followDefault = Object.fromEntries(AI_ACTIONS.map((action) => [action, null])) as Record<
    AiAction,
    null
>;
const selection = (over: Partial<ModelSettings> = {}): ModelSettings => ({
    chatOptions: [option('a/one'), option('a/two')],
    embeddingOptions: [option('e/one'), option('e/two')],
    defaultModel: 'a/one',
    actionModels: followDefault,
    embeddingModel: 'e/one',
    ...over,
});

type Call = { path: string; key: string | null; model: string | undefined };

const opened: ReturnType<typeof compose>[] = [];
afterEach(() => {
    for (const server of opened.splice(0)) {
        server.indexer.stop();
        server.db.close();
    }
});

/** The real server over a fake OpenRouter that accepts the keys in `valid`. */
function setup(options: { env?: Record<string, string>; databasePath?: string } = {}) {
    const calls: Call[] = [];
    const openRouter = {
        valid: new Set([KEY, OTHER_KEY, ENV_KEY]),
        failure: null as (() => Response) | null,
    };
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const path = String(input).replace('https://openrouter.ai/api/v1', '');
        const key = new Headers(init?.headers).get('authorization')?.slice('Bearer '.length);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        calls.push({ path, key: key ?? null, model: body.model });
        if (openRouter.failure) return openRouter.failure();
        if (path.endsWith('/models')) {
            const supported_parameters = ['structured_outputs'];
            return Response.json({ data: [{ id: 'a/found', name: 'F', supported_parameters }] });
        }
        if (!key || !openRouter.valid.has(key)) {
            return Response.json({ error: { message: `bad ${key}`, code: 401 } }, { status: 401 });
        }
        if (path === '/key') return Response.json({ data: { label: key.slice(0, 12) } });
        if (path === '/embeddings') {
            const embedding = body.model === 'e/two' ? [0, 1] : [1, 0];
            const data = body.input.map((_: string, index: number) => ({ index, embedding }));
            return Response.json({ data });
        }
        return Response.json({ error: { code: 400 } }, { status: 400 });
    }) as typeof globalThis.fetch;

    const config = loadConfig(options.env ?? {}, '/nonexistent');
    const server = compose(
        { ...config, databasePath: options.databasePath ?? ':memory:' },
        { fetch, indexDelayMs: 0 },
    );
    opened.push(server);

    const received: string[] = [];
    async function request(method: string, path: string, body?: unknown) {
        const response = await server.app.request(path, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const text = await response.text();
        received.push(text, JSON.stringify([...response.headers]));
        return { status: response.status, body: JSON.parse(text) };
    }
    const settings = async (method = 'GET', path = '', body?: unknown) => {
        const response = await request(method, `/api/settings${path}`, body);
        expect(response).toMatchObject({ status: 200 });
        return settingsSchema.strict().parse(response.body);
    };
    const refused = async (method: string, path: string, body: unknown) => {
        const response = await request(method, `/api/settings${path}`, body);
        expect(response.status).toBeGreaterThanOrEqual(400);
        return errorResponseSchema.parse(response.body).error;
    };
    const saveKey = (apiKey: string) => settings('PUT', '/api-key', { apiKey });
    const status = async () => statusSchema.parse((await request('GET', '/api/status')).body);
    const enrich = () => request('POST', '/api/ai/enrich', { english: 'call', spanish: null });
    const addTopic = (id: string) => server.store.apply('local', changes({ topics: [topic(id)] }));
    return {
        ...server,
        calls,
        openRouter,
        received,
        request,
        settings,
        refused,
        saveKey,
        status,
        enrich,
        addTopic,
    };
}

describe('GET /api/settings', () => {
    test('starts from the environment, with its models as the only options', async () => {
        const env = { OPENROUTER_MODEL: 'env/chat', OPENROUTER_EMBEDDING_MODEL: 'env/embedding' };
        expect(await setup({ env }).settings()).toEqual({
            apiKey: { source: null, lastFour: null },
            models: {
                chatOptions: [option('env/chat')],
                embeddingOptions: [option('env/embedding')],
                defaultModel: 'env/chat',
                actionModels: followDefault,
                embeddingModel: 'env/embedding',
            },
        });
    });

    test('a key of the environment shows its last four characters', async () => {
        const { apiKey } = await setup({ env: { OPENROUTER_API_KEY: ENV_KEY } }).settings();
        expect(apiKey).toEqual({ source: 'environment', lastFour: 'CCCC' });
    });
});

describe('API key', () => {
    test('is checked, stored and used by the next request', async () => {
        const t = setup();
        expect(await t.status()).toEqual({ isAiEnabled: false, model: null });
        expect((await t.enrich()).body.error.code).toBe('ai_disabled');

        expect((await t.saveKey(`  ${KEY} `)).apiKey).toEqual({ source: 'app', lastFour: 'AAAA' });
        expect(t.calls[0]).toEqual({ path: '/key', key: KEY, model: undefined });
        expect((await t.status()).isAiEnabled).toBe(true);
        await t.enrich();
        expect(t.calls.at(-1)).toMatchObject({ path: '/chat/completions', key: KEY });
    });

    test('wins over the environment until it is removed', async () => {
        const t = setup({ env: { OPENROUTER_API_KEY: ENV_KEY } });
        await t.saveKey(KEY);
        await t.enrich();
        expect(t.calls.at(-1)!.key).toBe(KEY);
        expect((await t.settings('DELETE', '/api-key')).apiKey).toEqual({
            source: 'environment',
            lastFour: 'CCCC',
        });
        await t.enrich();
        expect(t.calls.at(-1)!.key).toBe(ENV_KEY);
    });

    test('removing it without one in the environment disables AI', async () => {
        const t = setup();
        await t.saveKey(KEY);
        const { apiKey } = await t.settings('DELETE', '/api-key');
        expect(apiKey).toEqual({ source: null, lastFour: null });
        expect(await t.status()).toEqual({ isAiEnabled: false, model: null });
        expect((await t.settings('DELETE', '/api-key')).apiKey.source).toBeNull();
    });

    test('a refused key keeps the previous one', async () => {
        const t = setup();
        await t.saveKey(KEY);
        const error = await t.refused('PUT', '/api-key', { apiKey: 'sk-or-v1-wrong-key' });
        expect(error.code).toBe('ai_rejected');
        expect(error.message).toMatch(/clave/);
        expect((await t.settings()).apiKey.lastFour).toBe('AAAA');
    });

    test.each([
        ['a network failure', () => Promise.reject(new TypeError('net')) as never],
        ['a server error', () => Response.json({}, { status: 500 })],
        ['a page that is not OpenRouter', () => new Response('<html>')],
    ])('%s changes nothing', async (_name, failure) => {
        const t = setup();
        await t.saveKey(KEY);
        t.openRouter.failure = failure;
        const error = await t.refused('PUT', '/api-key', { apiKey: OTHER_KEY });
        expect(error.code).toBe('ai_unavailable');
        expect((await t.settings()).apiKey.lastFour).toBe('AAAA');
    });

    test.each([[{ apiKey: 'short' }], [{ apiKey: `${KEY}\nx: y` }], [{ apiKey: 1 }], [null]])(
        'malformed %j is refused without asking OpenRouter',
        async (body) => {
            const t = setup();
            const error = await t.refused('PUT', '/api-key', body);
            expect(error.code).toBe('validation');
            expect(error.message).toMatch(/clave/);
            expect(t.calls).toEqual([]);
        },
    );

    test('survives a restart', () =>
        withTempDir(async (dir) => {
            const databasePath = join(dir, 'app.db');
            const first = setup({ databasePath });
            await first.saveKey(KEY);
            await first.settings('PUT', '/models', selection({ defaultModel: 'a/two' }));
            first.indexer.stop();

            const second = setup({ databasePath });
            const { apiKey, models } = await second.settings();
            expect(apiKey).toEqual({ source: 'app', lastFour: 'AAAA' });
            expect(models).toEqual(selection({ defaultModel: 'a/two' }));
        }));

    test('never appears in responses, synced rows, logs or errors', async () => {
        const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
        const spies = methods.map((name) => spyOn(console, name).mockImplementation(() => {}));
        try {
            const t = setup({ env: { OPENROUTER_API_KEY: ENV_KEY } });
            await t.settings();
            await t.saveKey(KEY);
            t.addTopic('t1');
            await t.settings('PUT', '/models', selection());
            t.openRouter.valid.clear();
            await t.refused('PUT', '/api-key', { apiKey: OTHER_KEY });
            await t.refused('PUT', '/api-key', { apiKey: `${OTHER_KEY} x` });
            await t.refused('PUT', '/models', { defaultModel: KEY });
            await t.enrich();
            // A refused embedding is the one failure that is logged.
            t.addTopic('t2');
            await t.indexer.idle();
            expect(spies.some((spy) => spy.mock.calls.length > 0)).toBe(true);
            t.openRouter.failure = () => {
                throw new Error(`cannot send "Bearer ${OTHER_KEY}"`);
            };
            await t.refused('PUT', '/api-key', { apiKey: OTHER_KEY });
            await t.request('GET', '/api/settings/models/search?kind=chat');
            await t.request('GET', '/api/status');
            const sync = { serverId: null, cursor: 0, changes: emptyChanges() };
            expect((await t.request('POST', '/api/sync', sync)).status).toBe(200);
            // An unexpected failure after the check, which is logged in full.
            t.openRouter.failure = () => Response.json({ data: {} });
            t.db.run('drop table settings');
            expect((await t.refused('PUT', '/api-key', { apiKey: OTHER_KEY })).code).toBe(
                'internal',
            );
            await t.settings('GET');

            const logged = spies.flatMap((spy) => spy.mock.calls.flat());
            const output = [...t.received, ...logged.map((item) => Bun.inspect(item))].join('\n');
            for (const key of [KEY, OTHER_KEY, ENV_KEY]) expect(output).not.toContain(key);
        } finally {
            for (const spy of spies) spy.mockRestore();
        }
    });
});

describe('PUT /api/settings/models', () => {
    test('replaces the selection and applies it to the next request', async () => {
        const t = setup();
        await t.saveKey(KEY);
        const models = selection({ actionModels: { ...followDefault, enrich: 'a/two' } });
        expect((await t.settings('PUT', '/models', models)).models).toEqual(models);
        expect((await t.settings()).models).toEqual(models);
        expect((await t.status()).model).toBe('a/one');
        await t.enrich();
        expect(t.calls.at(-1)).toMatchObject({ path: '/chat/completions', model: 'a/two' });
        expect((await t.settings()).apiKey.source).toBe('app');
    });

    test.each<[string, Partial<ModelSettings>, RegExp]>([
        ['default', { defaultModel: 'a/gone' }, /a\/gone.*opciones/],
        ['action', { actionModels: { ...followDefault, words: 'a/gone' } }, /a\/gone.*opciones/],
        ['embedding', { embeddingModel: 'e/gone' }, /e\/gone.*opciones/],
        ['embedding from the chat list', { embeddingModel: 'a/one' }, /a\/one.*opciones/],
        ['repeated', { chatOptions: [option('a/one'), option('a/one')] }, /repetid/],
        ['repeated', { embeddingOptions: [option('e/one'), option('e/one')] }, /repetid/],
        ['empty', { chatOptions: [] }, /no válidos: chatOptions/],
    ])(
        'refuses a wrong selection (%s) and keeps the previous one',
        async (_name, over, message) => {
            const t = setup();
            const before = await t.settings();
            const error = await t.refused('PUT', '/models', selection(over));
            expect(error.code).toBe('validation');
            expect(error.message).toMatch(message);
            expect(await t.settings()).toEqual(before);
        },
    );
});

describe('GET /api/settings/models/search', () => {
    test('works without a key', async () => {
        const t = setup();
        const { status, body } = await t.request(
            'GET',
            '/api/settings/models/search?kind=chat&q=found',
        );
        expect(status).toBe(200);
        const { models } = modelSearchResponseSchema.parse(body);
        expect(models).toEqual([{ ...option('a/found'), name: 'F' }]);
        expect(t.calls).toEqual([{ path: '/models', key: null, model: undefined }]);
    });

    test('an unknown kind is a validation error', async () => {
        const error = await setup().refused('GET', '/models/search?kind=image', undefined);
        expect(error.code).toBe('validation');
    });
});

test('a foreign site can change nothing', async () => {
    const t = setup();
    for (const [method, path] of [
        ['PUT', '/api-key'],
        ['DELETE', '/api-key'],
        ['PUT', '/models'],
    ] as const) {
        const response = await t.app.request(`/api/settings${path}`, {
            method,
            headers: { host: '127.0.0.1:3000', origin: 'https://evil.test' },
        });
        expect(response.status).toBe(403);
    }
});

describe('vector index', () => {
    const found = (t: ReturnType<typeof setup>, vector: number[]) =>
        t.vectors.nearest('local', 'topic', new Float32Array(vector), 5);

    test('follows the key and the embedding model without a restart', async () => {
        const t = setup();
        t.addTopic('t1');
        await t.indexer.idle();
        expect(t.calls).toEqual([]);

        await t.settings('PUT', '/models', selection());
        await t.saveKey(KEY);
        await t.indexer.idle();
        expect(found(t, [1, 0])).toEqual([{ id: 't1', similarity: 1 }]);

        await t.settings('PUT', '/models', selection({ embeddingModel: 'e/two' }));
        expect(found(t, [1, 0])).toEqual([]);
        await t.indexer.idle();
        expect(found(t, [0, 1])).toEqual([{ id: 't1', similarity: 1 }]);

        await t.settings('DELETE', '/api-key');
        t.calls.length = 0;
        t.addTopic('t2');
        await t.indexer.idle();
        expect(t.calls).toEqual([]);
    });
});

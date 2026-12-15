import { describe, expect, test } from 'bun:test';
import { modelSearchResponseSchema } from '@lp/contracts';
import { AiError } from '../../src/ai/errors';
import { createCatalogue } from '../../src/settings/catalogue';

const HOUR = 60 * 60_000;

const model = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: id,
    created: 1,
    context_length: 1000,
    pricing: { prompt: '0.000001', completion: '0.000005' },
    supported_parameters: ['structured_outputs', 'tools'],
    ...over,
});

function setup(chat: unknown[], embedding: unknown[] = []) {
    const calls: { url: string; authorization: string | null }[] = [];
    const state = { now: 0, isDown: false, body: null as unknown };
    const catalogue = createCatalogue({
        now: () => state.now,
        fetch: (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);
            const headers = new Headers(init?.headers);
            calls.push({ url, authorization: headers.get('authorization') });
            await Bun.sleep(1);
            if (state.isDown) return Response.json({}, { status: 404 });
            if (state.body) return Response.json(state.body);
            return Response.json({ data: url.includes('/embeddings/') ? embedding : chat });
        }) as typeof fetch,
    });
    const search = async (q: string, kind: 'chat' | 'embedding' = 'chat') =>
        modelSearchResponseSchema.parse({ models: await catalogue.search(kind, q) }).models;
    const reasoningFor = (id: string) => catalogue.reasoningFor(id);
    const ids = async (q: string) => (await search(q)).map((found) => found.id);
    return { calls, state, search, ids, reasoningFor };
}

describe('matching', () => {
    test('chat lists only models that can answer here', async () => {
        const t = setup([
            model('a/good'),
            model('a/good:batch'),
            model('a/plain', { supported_parameters: ['tools'] }),
            model('a/unknown', { supported_parameters: undefined }),
        ]);
        expect(await t.ids('')).toEqual(['a/good']);
    });

    test('embeddings come from their own list, without the chat filter', async () => {
        const t = setup([model('a/chat')], [model('baai/bge-m3', { supported_parameters: [] })]);
        expect((await t.search('bge', 'embedding')).map(({ id }) => id)).toEqual(['baai/bge-m3']);
        expect(t.calls).toEqual([
            { url: 'https://openrouter.ai/api/v1/embeddings/models', authorization: null },
        ]);
    });

    test('every word must appear in the id or the name, in any order and case', async () => {
        const t = setup([
            model('anthropic/claude-haiku-5.5', { name: 'Anthropic: Claude Haiku 5.5' }),
            model('anthropic/claude-opus', { name: 'Anthropic: Claude Opus' }),
            model('x/y', { name: 'Rápido' }),
        ]);
        expect(await t.ids('  HAIKU anthropic: ')).toEqual(['anthropic/claude-haiku-5.5']);
        expect(await t.ids('haiku opus')).toEqual([]);
    });

    test('prefixes of the id or the name go first, then the newest', async () => {
        const t = setup([
            model('a/my-haiku', { created: 9 }),
            model('b/other', { name: 'B: Haiku old', created: 1 }),
            model('haiku/x', { created: 2 }),
            model('c/haiku-new', { created: 3 }),
            model('d/also-haiku', { created: 10 }),
        ]);
        expect(await t.ids('haiku')).toEqual([
            'c/haiku-new',
            'haiku/x',
            'b/other',
            'd/also-haiku',
            'a/my-haiku',
        ]);
    });

    test('returns at most 30', async () => {
        const t = setup(Array.from({ length: 40 }, (_, i) => model(`a/${i}`, { created: i })));
        const ids = await t.ids('');
        expect(ids).toHaveLength(30);
        expect(ids[0]).toBe('a/39');
    });

    test('converts prices to USD per million without float noise', async () => {
        const priced = (id: string, prompt: string, completion: string) =>
            model(id, { pricing: { prompt, completion } });
        const t = setup([
            priced('a/1', '0.0000011', '0.00000007'),
            priced('a/2', '0', '0.000025'),
            priced('a/3', '-1', '-1'),
            model('a/4', { pricing: {}, context_length: null }),
        ]);
        expect(await t.search('')).toEqual([
            { id: 'a/1', name: 'a/1', inputPrice: 1.1, outputPrice: 0.07, contextLength: 1000 },
            { id: 'a/2', name: 'a/2', inputPrice: 0, outputPrice: 25, contextLength: 1000 },
            { id: 'a/3', name: 'a/3', inputPrice: null, outputPrice: null, contextLength: 1000 },
            { id: 'a/4', name: 'a/4', inputPrice: null, outputPrice: null, contextLength: null },
        ]);
    });

    test('an entry it cannot read does not hide the others', async () => {
        expect(await setup([{ id: 3 }, null, model('a/ok')]).ids('')).toEqual(['a/ok']);
    });
});

describe('cache', () => {
    test('concurrent and later searches share one download per list', async () => {
        const t = setup([model('a/b')], [model('e/f')]);
        await Promise.all([t.search('a'), t.search('b'), t.search('f', 'embedding')]);
        t.state.now = HOUR - 1;
        await t.search('a');
        expect(t.calls).toHaveLength(2);
        t.state.now = HOUR + 1;
        await t.search('a');
        expect(t.calls).toHaveLength(3);
    });

    test('serves the stale copy when OpenRouter fails, without asking on every search', async () => {
        const t = setup([model('a/b')]);
        await t.search('');
        t.state.now = 2 * HOUR;
        t.state.isDown = true;
        expect(await t.ids('')).toEqual(['a/b']);
        expect(await t.ids('')).toEqual(['a/b']);
        expect(t.calls).toHaveLength(2);
        t.state.isDown = false;
        t.state.now += 5 * 60_000;
        await t.search('');
        expect(t.calls).toHaveLength(3);
    });

    test.each([
        ['an error', { isDown: true }],
        ['another shape', { body: { data: 'x' } }],
        ['an empty list', { body: { data: [] } }],
    ])('without a copy, %s is ai_unavailable and is not remembered', async (_name, broken) => {
        const t = setup([model('a/b')]);
        Object.assign(t.state, broken);
        const error = await t.search('').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(AiError);
        expect(error).toMatchObject({ code: 'ai_unavailable' });
        Object.assign(t.state, { isDown: false, body: null });
        expect(await t.ids('')).toEqual(['a/b']);
    });
});

describe('reasoning', () => {
    const thinker = model('a/thinker', {
        supported_parameters: ['structured_outputs', 'reasoning'],
        reasoning: { mandatory: false, supported_efforts: ['high', 'low'] },
    });

    test('comes from the list the searches use, without publishing it', async () => {
        const t = setup([thinker, model('a/plain')]);
        const [lesson, words, found] = await Promise.all([
            t.reasoningFor('a/thinker'),
            t.reasoningFor('a/plain'),
            t.search('thinker'),
        ]);
        expect([lesson, words]).toEqual([{ effort: 'low' }, null]);
        expect(Object.keys(found[0]!)).not.toContain('reasoning');
        expect(await t.reasoningFor('a/missing')).toBeNull();
        expect(t.calls).toHaveLength(1);
    });

    test('an expired copy answers at once and is renewed behind', async () => {
        const t = setup([thinker]);
        await t.search('');
        t.state.now = HOUR + 1;
        t.state.isDown = true;
        const answer = t.reasoningFor('a/thinker');
        expect(await Promise.race([answer, Promise.resolve('late')])).not.toBe('late');
        expect(await answer).toEqual({ effort: 'low' });
        expect(t.calls).toHaveLength(2);
    });

    test('one unreadable value does not hide the model', async () => {
        const t = setup([{ ...thinker, reasoning: 7 }]);
        expect(await t.reasoningFor('a/thinker')).toBeNull();
        expect(await t.ids('')).toEqual(['a/thinker']);
    });
});

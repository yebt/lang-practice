import { describe, expect, test } from 'bun:test';
import type { AiAction } from '@lp/contracts';
import { aiSettings, type Call, chat, concept, harness, review, topic } from './helpers';

const seed = { topics: [topic('t1', 'Familia', 'familia')], concepts: [concept('k1', 't1')] };
const generate = (kind: string) => ({ topicId: 't1', kind, difficulty: 'easy', count: 1 });
const rejected = () => Response.json({}, { status: 401 });

const REQUESTS: [AiAction, string, unknown][] = [
    ['enrich', '/enrich', { english: 'call', spanish: null }],
    ['topics', '/topics/resolve', { query: 'Viajes', kind: 'words' }],
    ['words', '/generate', generate('words')],
    ['lesson', '/generate', generate('lesson')],
    ['variations', '/generate', generate('variations')],
    ['explain', '/explain', { review: review('r1') }],
];

describe('model per action', () => {
    test.each(REQUESTS)('%s uses its own model or the default', async (action, path, body) => {
        const t = harness({ seed, replies: [rejected(), rejected()] });
        t.configure(aiSettings({ actionModels: { [action]: 'own/model' } }));
        await t.post(path, body);
        // Every action but this one: proves that no other selection is read.
        const others = REQUESTS.filter(([name]) => name !== action);
        t.configure(
            aiSettings({
                defaultModel: 'general/model',
                actionModels: Object.fromEntries(others.map(([name]) => [name, 'other/model'])),
            }),
        );
        await t.post(path, body);
        expect(t.chats.map((call) => call.body.model)).toEqual(['own/model', 'general/model']);
    });
});

describe('changes while running', () => {
    const explanation = () =>
        chat({
            summary: 's',
            rule: 'r',
            examples: [
                { en: 'a', es: 'a' },
                { en: 'b', es: 'b' },
            ],
            isAnswerAcceptable: false,
        });

    test('the next request uses the new key and model', async () => {
        const t = harness({ apiKey: null, replies: [rejected()] });
        const request = { english: 'call', spanish: null };
        const off = await t.post('/enrich', request);
        expect(off.body.error.code).toBe('ai_disabled');
        expect(off.body.error.message).toContain('Ajustes');
        t.configure(aiSettings({ apiKey: 'sk-new', defaultModel: 'new/model' }));
        await t.post('/enrich', request);
        expect(t.chats[0]!.headers.get('authorization')).toBe('Bearer sk-new');
        expect(t.chats[0]!.body.model).toBe('new/model');
    });

    test('a request keeps the settings it started with', async () => {
        const reconfigure = () => {
            t.configure(aiSettings({ apiKey: 'sk-new', defaultModel: 'new/model' }));
            return chat('{broken');
        };
        const t = harness({ replies: [reconfigure, explanation] });
        const { status } = await t.post('/explain', { review: review('r1') });
        expect(status).toBe(200);
        // The repair belongs to the same request.
        const used = t.chats.map((call) => [call.body.model, call.headers.get('authorization')]);
        expect(used).toEqual([
            ['test/model', 'Bearer sk-secret'],
            ['test/model', 'Bearer sk-secret'],
        ]);
    });

    test('a request does not join an execution that uses replaced settings', async () => {
        let release = () => {};
        const held = (_call: Call) =>
            new Promise<Response>((resolve) => (release = () => resolve(rejected())));
        const t = harness({ replies: [held, explanation] });
        const first = t.post('/explain', { review: review('r1') });
        while (t.chats.length === 0) await Bun.sleep(1);
        t.configure(aiSettings({ defaultModel: 'new/model' }));
        expect((await t.post('/explain', { review: review('r1') })).status).toBe(200);
        release();
        expect((await first).status).toBe(502);
        expect(t.chats[1]!.body.model).toBe('new/model');
    });
});

test('vectors of another model are not searched', async () => {
    const options = {
        seed,
        vectors: [{ type: 'topic' as const, id: 't1', vector: [1, 0] }],
        embed: () => [1, 0],
    };
    const same = await harness(options).post('/topics/resolve', { query: 'Kin', kind: 'words' });
    expect(same.body.match).toBe('semantic');

    const rebuilding = harness({ ...options, indexedModel: 'old/one', replies: [rejected()] });
    await rebuilding.post('/topics/resolve', { query: 'Kin', kind: 'words' });
    expect(rebuilding.chats).toHaveLength(1);
});

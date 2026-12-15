import { describe, expect, test } from 'bun:test';
import { enrichResponseSchema } from '@lp/contracts';
import { chat, dataOf, harness, userMessage } from './helpers';

const draft = (partOfSpeech: string, translations: string[], over = {}) => ({
    partOfSpeech,
    translations,
    definition: 'Glosa',
    exampleEn: 'Example.',
    exampleEs: 'Ejemplo.',
    difficulty: 'easy',
    ...over,
});
const call = { kind: 'word', senses: [draft('noun', ['llamada']), draft('verb', ['llamar'])] };

describe('POST /enrich', () => {
    test('returns the senses and stores nothing', async () => {
        const t = harness({ replies: [chat(call)] });
        const { status, body } = await t.post('/enrich', { english: 'call', spanish: null });
        expect(status).toBe(200);
        expect(enrichResponseSchema.parse(body)).toMatchObject({
            english: 'call',
            kind: 'word',
            senses: [{ translations: ['llamada'] }, { translations: ['llamar'] }],
        });
        expect(dataOf(t.chats[0]!)).toEqual({ english: 'call', learnerTranslation: null });
        expect(t.store.applied).toHaveLength(0);
    });

    test('groups by part of speech, merges repeats and caps the list', async () => {
        const senses = [
            draft('noun', ['llamada']),
            draft('verb', ['llamar']),
            draft('noun', ['visita']),
            draft('verb', ['Llamar', 'telefonear']),
            draft('verb', ['convocar']),
            draft('verb', ['calificar']),
            draft('verb', ['cantar']),
        ];
        const t = harness({ replies: [chat({ kind: 'word', senses })] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: null });
        expect(body.senses).toHaveLength(5);
        expect(body.senses.map((s: any) => s.partOfSpeech)).toEqual([
            'noun',
            'noun',
            'verb',
            'verb',
            'verb',
        ]);
        expect(body.senses[2].translations).toEqual(['llamar', 'telefonear']);
    });

    test('drops unusable senses and turns blank text into null', async () => {
        const senses = [draft('noun', ['', ' ']), draft('verb', ['llamar'], { definition: ' ' })];
        const t = harness({ replies: [chat({ kind: 'word', senses })] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: null });
        expect(body.senses).toHaveLength(1);
        expect(body.senses[0].definition).toBeNull();
    });

    test('the learner translation already present needs no second call', async () => {
        const t = harness({ replies: [chat(call)] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: 'LLAMADA' });
        expect(body.senses).toHaveLength(2);
        expect(t.chats).toHaveLength(1);
    });

    test('a missing learner translation is asked for explicitly', async () => {
        const fixed = { ...call, senses: [draft('verb', ['llamar', 'telefonear'])] };
        const t = harness({ replies: [chat(call), chat(fixed)] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: 'telefonear' });
        expect(userMessage(t.chats[1]!)).toContain('telefonear');
        expect(body.senses).toHaveLength(1);
    });

    test('still missing: joins the sense that shares its words', async () => {
        const t = harness({ replies: [chat(call), chat(call)] });
        const { body } = await t.post('/enrich', {
            english: 'call',
            spanish: 'llamada telefónica',
        });
        expect(body.senses[0]).toMatchObject({
            partOfSpeech: 'noun',
            translations: ['llamada telefónica', 'llamada'],
        });
    });

    test('still missing and unlike any sense: becomes an extra one', async () => {
        const t = harness({ replies: [chat(call), chat(call)] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: 'convocar' });
        expect(body.senses).toHaveLength(3);
        expect(body.senses[2]).toMatchObject({ partOfSpeech: 'verb', translations: ['convocar'] });
    });

    test('several learner translations all survive', async () => {
        const t = harness({ replies: [chat(call), chat(call)] });
        const { body } = await t.post('/enrich', { english: 'call', spanish: 'llamar, convocar' });
        const all = body.senses.flatMap((s: any) => s.translations);
        expect(all).toContain('llamar');
        expect(all).toContain('convocar');
    });

    test('invalid input → 400 and no key → 503', async () => {
        expect(await harness().post('/enrich', { english: '' })).toMatchObject({
            status: 400,
            body: { error: { code: 'validation' } },
        });
        expect(await harness().post('/enrich', '{nope')).toMatchObject({ status: 400 });
        const off = harness({ apiKey: null });
        expect(await off.post('/enrich', { english: 'call', spanish: null })).toMatchObject({
            status: 503,
            body: { error: { code: 'ai_disabled' } },
        });
        expect(off.ai.status('local')).toEqual({ isAiEnabled: false, model: null });
        expect(off.ai.embedder('local')).toBeNull();
    });
});

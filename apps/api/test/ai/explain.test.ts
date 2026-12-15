import { describe, expect, test } from 'bun:test';
import { chat, dataOf, harness, NOW, review } from './helpers';

const output = {
    summary: 'Con "she" el verbo es "is".',
    rule: 'I am, you are, she is.',
    examples: [
        { en: 'She is tall.', es: 'Ella es alta.' },
        { en: 'He is here.', es: 'Él está aquí.' },
    ],
    isAnswerAcceptable: false,
};

describe('POST /explain', () => {
    test('is grounded in the answer and stored under the review id', async () => {
        const t = harness({ replies: [chat(output)] });
        const { status, body } = await t.post('/explain', { review: review('r1') });
        expect(status).toBe(200);
        expect(body.explanation).toEqual({
            ...output,
            id: 'r1',
            reviewId: 'r1',
            createdAt: NOW,
            updatedAt: NOW,
            deletedAt: null,
        });
        expect(t.store.snapshot().explanations).toEqual([body.explanation]);
        expect(dataOf(t.chats[0]!)).toEqual({
            prompt: 'Ella es doctora.',
            expectedAnswers: ['She is a doctor.'],
            learnerAnswer: 'She are a doctor',
            direction: 'none',
            localVerdict: 'wrong',
        });
    });

    test('a second request returns the stored one without calling the model', async () => {
        const t = harness({ replies: [chat(output)] });
        const first = await t.post('/explain', { review: review('r1') });
        const second = await t.post('/explain', { review: review('r1') });
        expect(second.body).toEqual(first.body);
        expect(t.chats).toHaveLength(1);
        expect(t.store.applied).toHaveLength(1);
    });

    test('concurrent requests share one explanation', async () => {
        const t = harness({ replies: [chat(output)] });
        const [a, b] = await Promise.all([
            t.post('/explain', { review: review('r1') }),
            t.post('/explain', { review: review('r1') }),
        ]);
        expect(a.status).toBe(200);
        expect(b.body).toEqual(a.body);
        expect(t.chats).toHaveLength(1);
    });

    test('a failure is not remembered', async () => {
        const bad = Response.json({}, { status: 401 });
        const t = harness({ replies: [bad, chat(output)] });
        expect((await t.post('/explain', { review: review('r1') })).status).toBe(502);
        expect((await t.post('/explain', { review: review('r1') })).status).toBe(200);
    });

    test('keeps at most three examples and needs two', async () => {
        const many = { ...output, examples: Array(5).fill(output.examples[0]) };
        const t = harness({ replies: [chat({ ...output, examples: [] }), chat(many)] });
        const { body } = await t.post('/explain', { review: review('r1') });
        expect(t.chats).toHaveLength(2);
        expect(body.explanation.examples).toHaveLength(3);
    });
});

import { expect, test } from 'bun:test';
import { createCompleter } from '../../src/ai/completion';
import { createTransport } from '../../src/ai/openrouter';
import { TimingStore } from '../../src/ai/timings';
import { openDatabase } from '../../src/db/database';
import { createEstimates } from '../../src/queue';
import { isFreeModel } from '../../src/queue/estimates';
import { aiSettings, chat, fakeFetch } from './helpers';
import { z } from 'zod';

const store = () => new TimingStore(openDatabase(':memory:'));

test('without measurements there is nothing to estimate', () => {
    expect(store().stats('a/model', 'lesson')).toEqual({ count: 0, medianMs: null, p90Ms: null });
});

test('keeps count, median and p90 per model and action', () => {
    const timings = store();
    for (const ms of [100, 300, 200, 900, 400, 500, 600, 700, 800, 1000]) {
        timings.record({ model: 'a/model', action: 'lesson', ms });
    }
    timings.record({ model: 'a/model', action: 'words', ms: 50 });
    timings.record({ model: 'b/model', action: 'lesson', ms: 7 });
    expect(timings.stats('a/model', 'lesson')).toEqual({ count: 10, medianMs: 550, p90Ms: 910 });
    expect(timings.stats('a/model', 'words')).toEqual({ count: 1, medianMs: 50, p90Ms: 50 });
    expect(timings.all().map(({ model, action }) => `${model}:${action}`)).toEqual([
        'a/model:lesson',
        'a/model:words',
        'b/model:lesson',
    ]);
});

test('only recent calls shape the estimate, but the count keeps growing', () => {
    const timings = store();
    for (let i = 0; i < 100; i++) timings.record({ model: 'm', action: 'words', ms: 10_000 });
    for (let i = 0; i < 50; i++) timings.record({ model: 'm', action: 'words', ms: 1_000 });
    expect(timings.stats('m', 'words')).toEqual({ count: 150, medianMs: 1_000, p90Ms: 1_000 });
});

test('survives a restart', () => {
    const db = openDatabase(':memory:');
    new TimingStore(db).record({ model: 'm', action: 'topics', ms: 1234 });
    expect(new TimingStore(db).stats('m', 'topics').medianMs).toBe(1234);
});

test('the completer reports the duration of every answered call', async () => {
    const fake = fakeFetch([chat({ word: 'x' })]);
    const samples: unknown[] = [];
    const complete = createCompleter({
        transport: createTransport({ apiKey: 'sk', fetch: fake.fetch, timeoutMs: 1000 }),
        model: 'test/model',
        action: 'lesson',
        reasoningFor: async () => null,
        log: () => {},
        record: (sample) => void samples.push(sample),
    });
    await complete({
        name: 'w',
        schema: z.object({ word: z.string() }),
        system: 's',
        data: {},
        check: (value) => value,
    });
    expect(samples).toEqual([{ model: 'test/model', action: 'lesson', ms: expect.any(Number) }]);
});

test('estimates use the model each action uses now and say whether it is free', () => {
    const timings = store();
    timings.record({ model: 'b/slow:free', action: 'lesson', ms: 40_000 });
    timings.record({ model: 'a/fast', action: 'topics', ms: 3_000 });
    const option = (id: string, price: number | null) => ({
        id,
        name: id,
        inputPrice: price,
        outputPrice: price,
        contextLength: null,
    });
    const models = {
        defaultModel: 'a/fast',
        actionModels: { ...aiSettings().models.actionModels, lesson: 'b/slow:free' },
        chatOptions: [option('a/fast', 1), option('c/zero', 0)],
    };
    const { estimate, timings: report } = createEstimates(timings, () => models);
    expect(estimate('local', 'lesson')).toBe(40_000);
    expect(estimate('local', 'syllabus')).toBe(3_000);
    expect(estimate('local', 'words')).toBeNull();
    const current = report('local').current;
    expect(current.find((row) => row.action === 'lesson')).toEqual({
        model: 'b/slow:free',
        action: 'lesson',
        isFree: true,
        count: 1,
        medianMs: 40_000,
        p90Ms: 40_000,
    });
    expect(current.find((row) => row.action === 'words')).toMatchObject({
        model: 'a/fast',
        isFree: false,
        medianMs: null,
    });
    expect(isFreeModel(models, 'c/zero')).toBe(true);
    expect(report('local').measured.map((row) => row.model)).toEqual(['a/fast', 'b/slow:free']);
});

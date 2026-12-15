import { expect, test } from 'bun:test';
import type { ModelOption } from '@lp/contracts';
import { createModelSearch, type SearchView } from '../src/lib/model-search';
import { FakeTimers } from './fake-timers';
import { modelOption } from './fixtures';

function setup() {
    const timers = new FakeTimers();
    const calls: {
        query: string;
        signal: AbortSignal;
        answer: (models: ModelOption[]) => void;
        fail: () => void;
    }[] = [];
    let view: SearchView = { status: 'idle' };
    const search = createModelSearch(
        (query, signal) =>
            new Promise((resolve, reject) => {
                calls.push({ query, signal, answer: resolve, fail: () => reject(new Error('x')) });
            }),
        (next) => (view = next),
        timers,
    );
    return { search, calls, timers, view: () => view };
}

test('typing sends one request with the final text', async () => {
    const { search, calls, timers, view } = setup();
    search.type('h');
    await timers.advance(100);
    search.type(' haiku ');
    expect(view().status).toBe('loading');
    await timers.advance(300);
    expect(calls.map((call) => call.query)).toEqual(['haiku']);
    calls[0]!.answer([modelOption('a')]);
    await Bun.sleep(0);
    expect(view()).toEqual({ status: 'found', models: [modelOption('a')] });
});

test('a late answer to an older search is discarded', async () => {
    const { search, calls, timers, view } = setup();
    search.type('old');
    await timers.advance(300);
    search.type('new');
    expect(calls[0]!.signal.aborted).toBe(true);
    await timers.advance(300);
    calls[1]!.answer([modelOption('new')]);
    await Bun.sleep(0);
    calls[0]!.answer([modelOption('old')]);
    await Bun.sleep(0);
    expect(view()).toMatchObject({ models: [{ id: 'new' }] });
});

test('an empty box searches too, and the previous results stay until the answer', async () => {
    const { search, calls, timers, view } = setup();
    search.now('');
    expect(calls.map((call) => call.query)).toEqual(['']);
    calls[0]!.answer([modelOption('newest')]);
    await Bun.sleep(0);
    search.type('haiku');
    await timers.advance(300);
    search.type('  ');
    expect(calls[1]!.signal.aborted).toBe(true);
    expect(view()).toEqual({ status: 'loading', models: [modelOption('newest')] });
    await timers.advance(300);
    expect(calls.map((call) => call.query)).toEqual(['', 'haiku', '']);
});

test('stopping discards the search on its way', async () => {
    const { search, calls, timers, view } = setup();
    search.now('haiku');
    search.type('gemini');
    search.stop();
    await timers.advance(300);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(view().status).toBe('loading');
});

test('Enter searches at once, and again after a failure', async () => {
    const { search, calls, timers, view } = setup();
    search.type('haiku');
    search.now('haiku');
    expect(calls).toHaveLength(1);
    await timers.advance(300);
    expect(calls).toHaveLength(1);
    calls[0]!.fail();
    await Bun.sleep(0);
    expect(view().status).toBe('failed');
    search.now('haiku');
    expect(calls).toHaveLength(2);
});

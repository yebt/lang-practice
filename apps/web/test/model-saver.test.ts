import { expect, test } from 'bun:test';
import type { ModelSettings } from '@lp/contracts';
import { createModelSaver, type SaveView } from '../src/lib/model-saver';
import { addOption, chooseDefault, chooseForAction, removeOption } from '../src/lib/model-settings';
import { modelOption, modelSettings } from './fixtures';

/** A server whose answers are released by hand. */
function setup() {
    const calls: { models: ModelSettings; accept: () => void; refuse: () => void }[] = [];
    const views: SaveView[] = [];
    const saver = createModelSaver(
        modelSettings(),
        (models) =>
            new Promise((resolve, reject) => {
                calls.push({
                    models,
                    accept: () => resolve(structuredClone(models)),
                    refuse: () => reject(new Error('refused')),
                });
            }),
        (view) => views.push(view),
    );
    return { saver, calls, last: () => views.at(-1)! };
}
const settle = () => Bun.sleep(0);

test('a change shows at once and is confirmed by the server', async () => {
    const { saver, calls, last } = setup();
    saver.edit(chooseDefault('b'));
    expect(last()).toMatchObject({ status: 'saving', models: { defaultModel: 'b' } });
    calls[0]!.accept();
    await settle();
    expect(last()).toMatchObject({ status: 'saved', models: { defaultModel: 'b' } });
});

test('fast changes travel one request at a time and the last one wins', async () => {
    const { saver, calls, last } = setup();
    saver.edit(chooseForAction('words', 'b'));
    saver.edit(chooseForAction('words', 'a'));
    saver.edit(chooseForAction('lesson', 'b'));
    expect(calls).toHaveLength(1);
    calls[0]!.accept();
    await settle();
    expect(last()).toMatchObject({ status: 'saving', models: { actionModels: { words: 'a' } } });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.models.actionModels).toMatchObject({ words: 'a', lesson: 'b' });
    calls[1]!.accept();
    await settle();
    expect(calls).toHaveLength(2);
    expect(last().status).toBe('saved');
});

test('a failure restores the confirmed state and a retry applies every lost change', async () => {
    const { saver, calls, last } = setup();
    saver.edit(chooseDefault('b'));
    saver.edit(chooseForAction('words', 'a'));
    calls[0]!.refuse();
    await settle();
    expect(calls).toHaveLength(1);
    expect(last()).toMatchObject({
        status: 'failed',
        models: { defaultModel: 'a', actionModels: { words: null } },
    });
    expect(last().error).toBeInstanceOf(Error);

    saver.retry();
    expect(calls[1]!.models).toMatchObject({ defaultModel: 'b', actionModels: { words: 'a' } });
    calls[1]!.accept();
    await settle();
    expect(last()).toMatchObject({ status: 'saved', error: null, models: { defaultModel: 'b' } });
});

test('a failure keeps what an earlier request already confirmed', async () => {
    const { saver, calls, last } = setup();
    saver.edit(addOption('chat', modelOption('c')));
    saver.edit(chooseDefault('c'));
    calls[0]!.accept();
    await settle();
    calls[1]!.refuse();
    await settle();
    expect(last().models.chatOptions).toHaveLength(3);
    expect(last().models.defaultModel).toBe('a');
});

test('a new change replaces the failed one', async () => {
    const { saver, calls } = setup();
    saver.edit(chooseDefault('b'));
    calls[0]!.refuse();
    await settle();
    saver.edit(chooseForAction('words', 'b'));
    expect(calls[1]!.models).toMatchObject({ defaultModel: 'a', actionModels: { words: 'b' } });
});

test('a change without effect sends nothing', () => {
    const { saver, calls } = setup();
    saver.edit(chooseDefault('a'));
    saver.edit(removeOption('chat', 'a'));
    saver.retry();
    expect(calls).toHaveLength(0);
});

test('settled waits for the pending requests, also when they fail', async () => {
    const { saver, calls } = setup();
    saver.edit(chooseDefault('b'));
    let isSettled = false;
    void saver.settled().then(() => (isSettled = true));
    await settle();
    expect(isSettled).toBe(false);
    calls[0]!.refuse();
    await settle();
    expect(isSettled).toBe(true);
});

test('a fresh read of the server replaces the confirmed state but keeps the failed change', async () => {
    const { saver, calls, last } = setup();
    saver.edit(chooseDefault('b'));
    calls[0]!.refuse();
    await settle();
    saver.reset(modelSettings({ explain: 'b' }));
    expect(last()).toMatchObject({ status: 'failed', models: { defaultModel: 'a' } });
    saver.retry();
    expect(calls[1]!.models).toMatchObject({ defaultModel: 'b', actionModels: { explain: 'b' } });
    calls[1]!.accept();
    await settle();
    saver.reset(modelSettings());
    expect(last()).toMatchObject({ status: 'idle', models: { defaultModel: 'a' } });
});

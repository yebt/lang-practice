import { expect, test } from 'bun:test';
import {
    actionsUsing,
    addOption,
    chooseDefault,
    chooseEmbedding,
    chooseForAction,
    removeOption,
} from '../src/lib/model-settings';
import { modelOption, modelSettings } from './fixtures';

const ids = (options: { id: string }[]) => options.map((option) => option.id);

test('adding a model keeps the others and ignores one that is already there', () => {
    const before = modelSettings();
    const after = addOption('chat', modelOption('c'))(before);
    expect(ids(after.chatOptions)).toEqual(['a', 'b', 'c']);
    expect(after.embeddingOptions).toBe(before.embeddingOptions);
    expect(addOption('chat', modelOption('a'))(before)).toBe(before);
    expect(ids(addOption('embedding', modelOption('f'))(before).embeddingOptions)).toEqual([
        'e',
        'f',
    ]);
});

test('removing a model in use returns its actions to the general model', () => {
    const before = modelSettings({ lesson: 'b', explain: 'b', words: 'a' });
    expect(actionsUsing(before, 'b')).toEqual(['lesson', 'explain']);
    const after = removeOption('chat', 'b')(before);
    expect(ids(after.chatOptions)).toEqual(['a']);
    expect(after.actionModels).toMatchObject({ lesson: null, explain: null, words: 'a' });
});

test('the general model and the embedding model in use cannot be removed', () => {
    const models = modelSettings();
    expect(removeOption('chat', 'a')(models)).toBe(models);
    expect(removeOption('embedding', 'e')(models)).toBe(models);
});

test('only an added model can be chosen', () => {
    const models = modelSettings();
    expect(chooseDefault('b')(models).defaultModel).toBe('b');
    expect(chooseDefault('zzz')(models)).toBe(models);
    expect(chooseForAction('words', 'b')(models).actionModels.words).toBe('b');
    expect(chooseForAction('words', 'zzz')(models)).toBe(models);
    expect(chooseForAction('words', null)(models)).toBe(models);
    expect(chooseEmbedding('a')(models)).toBe(models);
    const withOther = addOption('embedding', modelOption('f'))(models);
    expect(chooseEmbedding('f')(withOther).embeddingModel).toBe('f');
});

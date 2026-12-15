import { expect, test } from 'bun:test';
import { isFree, modelDetails, modelFacts } from '../src/lib/labels';
import { modelOption } from './fixtures';

/** Intl separates the amount and the currency with a no-break space. */
const details = (...args: Parameters<typeof modelDetails>) =>
    modelDetails(...args).map((line) => line.replaceAll(' ', ' '));

test('prices are per million tokens, with enough decimals for cheap models', () => {
    const model = { ...modelOption('a'), inputPrice: 0.075, outputPrice: 4, contextLength: 200000 };
    expect(details('chat', model)).toEqual([
        'Entrada 0,075 US$, salida 4,00 US$ por millón de tokens',
        'Contexto de 200.000 tokens',
    ]);
});

test('unknown and free prices are said in words', () => {
    const model = { ...modelOption('a'), inputPrice: 0, outputPrice: null, contextLength: null };
    expect(details('chat', model)).toEqual(['Entrada gratis, salida sin precio fijo']);
    const free = { ...model, outputPrice: 0 };
    expect(details('chat', free)).toEqual(['Gratis']);
    const unknown = { ...model, inputPrice: null };
    expect(details('chat', unknown)).toEqual(['Sin precio fijo']);
});

test('an embedding model only charges for what it reads', () => {
    const model = { ...modelOption('e'), inputPrice: 0.02, outputPrice: 0, contextLength: 8192 };
    expect(details('embedding', model)).toEqual([
        '0,02 US$ por millón de tokens',
        'Contexto de 8192 tokens',
    ]);
});

test('the short version leaves the unit out and shortens the context', () => {
    const facts = (...args: Parameters<typeof modelFacts>) =>
        modelFacts(...args).map((fact) => fact.replaceAll('\u00a0', ' '));
    const model = { ...modelOption('a'), inputPrice: 0.075, outputPrice: 4, contextLength: 200000 };
    expect(facts('chat', model)).toEqual([
        'Entrada 0,075 US$',
        'Salida 4,00 US$',
        'Contexto 200 mil',
    ]);
    expect(facts('embedding', model)).toEqual(['0,075 US$', 'Contexto 200 mil']);
    const unknown = { ...model, inputPrice: null, outputPrice: null, contextLength: null };
    expect(facts('chat', unknown)).toEqual(['Sin precio fijo']);
    expect(facts('chat', { ...unknown, inputPrice: 0, outputPrice: 0 })).toEqual(['Gratis']);
});

test('a model is free only when nothing it does costs money', () => {
    const model = { ...modelOption('a'), inputPrice: 0, outputPrice: 4 };
    expect(isFree('chat', model)).toBe(false);
    expect(isFree('embedding', model)).toBe(true);
    expect(isFree('chat', { ...model, outputPrice: 0 })).toBe(true);
    expect(isFree('chat', { ...model, outputPrice: null })).toBe(false);
});

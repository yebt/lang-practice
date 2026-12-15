import { expect, test } from 'bun:test';
import { modelDetails } from '../src/lib/labels';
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

import { expandContraction } from './contractions';

/** A sentence with many ambiguous contractions would otherwise multiply its readings. */
const MAX_READINGS = 16;

const withoutAccents = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '');

/** Lowercase words; only apostrophes inside a word survive, since they mark contractions. */
const toWords = (text: string) =>
    withoutAccents(text.toLowerCase().replace(/[’‘ʼ`´]/g, "'"))
        .replace(/[^\p{L}\p{N}']+/gu, ' ')
        .replace(/(?<![\p{L}\p{N}])'+|'+(?![\p{L}\p{N}])/gu, ' ')
        .split(' ')
        .filter(Boolean);

function computeReadings(text: string): readonly string[] {
    const words = toWords(text);
    const options = words.map((word, i) => expandContraction(word, words, i));
    if (options.every((forms) => forms.length === 1)) return [options.join(' ')];
    return options.reduce(
        (sentences, forms) =>
            sentences
                .flatMap((sentence) => forms.map((form) => `${sentence} ${form}`.trim()))
                .slice(0, MAX_READINGS),
        [''],
    );
}

/** Each question compares against the whole vocabulary, so the same texts come back constantly. */
const cache = new Map<string, readonly string[]>();
const MAX_CACHED_TEXTS = 50_000;

/** Every normalized form of a text; more than one only when a contraction is ambiguous. */
export function readings(text: string): readonly string[] {
    const cached = cache.get(text);
    if (cached) return cached;
    if (cache.size >= MAX_CACHED_TEXTS) cache.clear();
    const computed = computeReadings(text);
    cache.set(text, computed);
    return computed;
}

/** Ignores case, accents, punctuation, spacing and English contractions. */
export const normalizeAnswer = (text: string): string => readings(text)[0] ?? '';

export const slugify = (text: string): string =>
    withoutAccents(text.toLowerCase())
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '');

import { normalizeAnswer } from '@lp/engine';

/** Identity of a text for dedupe. Falls back to the raw text when it is only punctuation. */
export const textKey = (text: string): string => normalizeAnswer(text) || text.trim().toLowerCase();

export function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
    const seen = new Set<string>();
    return items.filter((item) => {
        const k = key(item);
        return !seen.has(k) && seen.add(k);
    });
}

/** Trimmed, without blanks or literal repeats. */
export const cleanList = (texts: string[]): string[] =>
    uniqueBy(
        texts.map((text) => text.trim()).filter((text) => text !== ''),
        (text) => text.toLowerCase(),
    );

export const blankToNull = (text: string | null): string | null => text?.trim() || null;

/** Whole-word containment, ignoring case, accents and punctuation. */
export function containsPhrase(text: string, phrase: string): boolean {
    const needle = normalizeAnswer(phrase);
    return needle !== '' && ` ${normalizeAnswer(text)} `.includes(` ${needle} `);
}

// Only words that do not exist in the other language ("no", "me", "he" or "come" would mislead).
const ENGLISH = new Set(
    'the is are am was were an and of to in for with she they you we it this that my your his her our their do does did not have had will would can could i'.split(
        ' ',
    ),
);
const SPANISH = new Set(
    'el la los las un una unos unas y de del en por para con ella ellos ellas yo tu nosotros usted ustedes esta este esto estan estoy es soy eres somos que mi su al muy tiene tengo se lo como donde'.split(
        ' ',
    ),
);

/** Null when the text has no telling words, or as many of each. */
export function guessLanguage(text: string): 'en' | 'es' | null {
    if (/[ñ¿¡]/i.test(text)) return 'es';
    const words = normalizeAnswer(text).split(' ');
    const english = words.filter((word) => ENGLISH.has(word)).length;
    const spanish = words.filter((word) => SPANISH.has(word)).length;
    if (english === spanish) return null;
    return english > spanish ? 'en' : 'es';
}

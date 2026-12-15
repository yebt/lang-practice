import { normalizeAnswer } from './text';

/** Short answers such as `is` appear inside unrelated words, so they must match a whole word. */
const MIN_LENGTH_INSIDE_WORDS = 4;

function leaks(hint: string, answerForms: string[]): boolean {
    const text = ` ${normalizeAnswer(hint)} `;
    return answerForms.some((form) =>
        text.includes(form.length >= MIN_LENGTH_INSIDE_WORDS ? form : ` ${form} `),
    );
}

/** The first candidate that does not give the answer away. */
export const pickHint = (candidates: (string | null)[], answerForms: string[]): string | null =>
    candidates.find((hint) => hint !== null && hint.trim() !== '' && !leaks(hint, answerForms)) ??
    null;

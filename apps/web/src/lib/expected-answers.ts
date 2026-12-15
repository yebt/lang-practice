/** More than this is noise when the learner only wants to see what was valid. */
const MAX_OTHER_SENTENCES = 3;
const MAX_PHRASE_WORDS = 3;

/** Joined with commas, sentences would run into each other. */
const isSentence = (text: string): boolean =>
    /[.!?…,;]/.test(text) || text.trim().split(/\s+/).length > MAX_PHRASE_WORDS;

/** Capitals and final punctuation do not make a different answer. */
const comparable = (text: string): string =>
    text
        .trim()
        .replace(/[.!?]+$/, '')
        .toLowerCase();

export interface ExpectedView {
    /** What should have been answered; null when the answer was correct. */
    main: string | null;
    /** `main` joins several words. */
    isPlural: boolean;
    /** Lines with what else is valid. */
    others: string[];
}

/** How the accepted answers are shown. `given` is the learner's answer when it was correct. */
export function describeExpected(expected: string[], given: string | null = null): ExpectedView {
    const rest =
        given === null
            ? expected
            : expected.filter((text) => comparable(text) !== comparable(given));
    if (expected.some(isSentence)) {
        const main = given === null ? (rest[0] ?? null) : null;
        const others = main === null ? rest : rest.slice(1);
        return { main, isPlural: false, others: others.slice(0, MAX_OTHER_SENTENCES) };
    }
    const joined = rest.join(', ');
    return given === null
        ? { main: joined, isPlural: rest.length > 1, others: [] }
        : { main: null, isPlural: false, others: joined ? [joined] : [] };
}

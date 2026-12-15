const MIN_LENGTH = 5;

/** Damerau-Levenshtein distance of exactly 1, adjacent transpositions included. */
export function isOneEditAway(a: string, b: string): boolean {
    if (a === b || Math.abs(a.length - b.length) > 1) return false;
    let start = 0;
    while (start < a.length && a[start] === b[start]) start++;
    const restOfA = a.slice(start);
    const restOfB = b.slice(start);
    return (
        restOfA.slice(1) === restOfB.slice(1) ||
        restOfA.slice(1) === restOfB ||
        restOfA === restOfB.slice(1) ||
        (restOfA[0] === restOfB[1] &&
            restOfA[1] === restOfB[0] &&
            restOfA.slice(2) === restOfB.slice(2))
    );
}

/** The parts of an expected answer long enough to forgive a typo: its words and its whole. */
export const typoTargets = (expected: string): string[] =>
    [...new Set([expected, ...expected.split(' ')])].filter((text) => text.length >= MIN_LENGTH);

/**
 * One slip in a long word, or one missing or extra space. A slip that spells one of
 * `confusableWords` is a different word, not a typo.
 */
export function isTypo(answer: string, expected: string, confusableWords: string[]): boolean {
    if (!isOneEditAway(answer, expected) || confusableWords.includes(answer)) return false;
    const typedWords = answer.split(' ');
    const expectedWords = expected.split(' ');
    if (typedWords.length !== expectedWords.length) return expected.length >= MIN_LENGTH;
    return expectedWords.every((word, i) => {
        const typed = typedWords[i]!;
        return typed === word || (word.length >= MIN_LENGTH && !confusableWords.includes(typed));
    });
}

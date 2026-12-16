export interface Segment {
    text: string;
    isDifferent: boolean;
}

/** Grading ignores case, accents and punctuation, so they are never marked. */
const fold = (char: string): string | null => {
    const plain = char.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    return /^[\p{L}\p{N} ]$/u.test(plain) ? plain : null;
};

interface Char {
    /** Position in the text as written. */
    at: number;
    value: string;
}
const comparable = (chars: string[]): Char[] =>
    chars.flatMap((char, at) => {
        const value = fold(char);
        return value === null ? [] : [{ at, value }];
    });

/** Edit distances with adjacent swaps, from every prefix of `a` to every prefix of `b`. */
function distances(a: Char[], b: Char[]): number[][] {
    const d = Array.from({ length: a.length + 1 }, (_, i) =>
        Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
    );
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1]!.value === b[j - 1]!.value ? 0 : 1;
            let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
            const isSwap =
                i > 1 &&
                j > 1 &&
                a[i - 1]!.value === b[j - 2]!.value &&
                a[i - 2]!.value === b[j - 1]!.value;
            if (isSwap) best = Math.min(best, d[i - 2]![j - 2]! + 1);
            d[i]![j] = best;
        }
    }
    return d;
}

/** Positions in the answer that differ from `expected`; a missing letter marks its neighbour. */
function differences(a: Char[], b: Char[]): Set<number> {
    const d = distances(a, b);
    const marked = new Set<number>();
    const markNear = (i: number) => {
        const near = a[i] ?? a[i - 1];
        if (near) marked.add(near.at);
    };
    let i = a.length;
    let j = b.length;
    while (i > 0 || j > 0) {
        const here = d[i]![j]!;
        if (i > 0 && j > 0 && a[i - 1]!.value === b[j - 1]!.value && here === d[i - 1]![j - 1]) {
            i--;
            j--;
        } else if (i > 0 && j > 0 && here === d[i - 1]![j - 1]! + 1) {
            marked.add(a[--i]!.at);
            j--;
        } else if (
            i > 1 &&
            j > 1 &&
            here === d[i - 2]![j - 2]! + 1 &&
            a[i - 1]!.value === b[j - 2]!.value
        ) {
            marked.add(a[--i]!.at).add(a[--i]!.at);
            j -= 2;
        } else if (i > 0 && here === d[i - 1]![j]! + 1) {
            marked.add(a[--i]!.at);
        } else {
            markNear(i);
            j--;
        }
    }
    return marked;
}

/** The answer in runs of letters that match the closest expected answer and runs that do not. */
export function markDifferences(answer: string, expected: string[]): Segment[] {
    const chars = Array.from(answer);
    const typed = comparable(chars);
    const closest = expected
        .map((text) => comparable(Array.from(text)))
        .map((target) => ({
            target,
            distance: distances(typed, target)[typed.length]![target.length]!,
        }))
        .sort((x, y) => x.distance - y.distance)[0];
    const marked = closest ? differences(typed, closest.target) : new Set<number>();
    const segments: Segment[] = [];
    chars.forEach((char, at) => {
        const isDifferent = marked.has(at);
        const last = segments.at(-1);
        if (last && last.isDifferent === isDifferent) last.text += char;
        else segments.push({ text: char, isDifferent });
    });
    return segments;
}

export interface TextPart {
    text: string;
    isMatch: boolean;
}
/** Vertical extent in viewport pixels. */
interface Span {
    top: number;
    bottom: number;
}
export interface Placement {
    side: 'below' | 'above';
    maxHeight: number;
}

/** Between the box and its panel, and between the panel and the edge of the screen. */
const PANEL_GAP = 8;
const SCREEN_EDGE = 8;
const FULL_HEIGHT = 352;
/** With this much room below, the panel opens there even if there is more above. */
const ENOUGH_HEIGHT = 240;
const MIN_HEIGHT = 128;

const fold = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const wordsOf = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** Every word must be in one of the texts. */
export const matchesWords = (query: string, texts: string[]): boolean => {
    const folded = texts.map(fold);
    return wordsOf(query).every((word) => folded.some((text) => text.includes(word)));
};

/** Splits the text so that what was typed can be marked; the parts joined are the same text. */
export function highlight(text: string, query: string): TextPart[] {
    // Folding can change the length, so each folded unit remembers the letter it came from.
    const letters = text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
    const origins = letters.flatMap((letter, i) => Array<number>(fold(letter).length).fill(i));
    const folded = letters.map(fold).join('');

    const matched = new Set<number>();
    for (const word of wordsOf(query)) {
        for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + 1)) {
            for (const letter of origins.slice(at, at + word.length)) matched.add(letter);
        }
    }

    const parts: TextPart[] = [];
    letters.forEach((letter, i) => {
        const isMatch = matched.has(i);
        const last = parts.at(-1);
        if (last?.isMatch === isMatch) last.text += letter;
        else parts.push({ text: letter, isMatch });
    });
    return parts;
}

/** Index -1 means that no option is active yet. */
export function moveActive(index: number, count: number, step: 1 | -1): number {
    if (count === 0) return -1;
    if (index < 0) return step === 1 ? 0 : count - 1;
    return (index + step + count) % count;
}

export function placePanel(box: Span, visible: Span): Placement {
    const below = visible.bottom - box.bottom - PANEL_GAP - SCREEN_EDGE;
    const above = box.top - visible.top - PANEL_GAP - SCREEN_EDGE;
    const side = below >= ENOUGH_HEIGHT || below >= above ? 'below' : 'above';
    const room = side === 'below' ? below : above;
    return { side, maxHeight: Math.max(MIN_HEIGHT, Math.min(FULL_HEIGHT, room)) };
}

import type { Coverage, Difficulty, GenerationKind, PartOfSpeech } from '@lp/contracts';

/** `short` is the dictionary abbreviation shown in the page margin. */
export const PARTS_OF_SPEECH: Record<PartOfSpeech, { name: string; short: string }> = {
    noun: { name: 'Sustantivo', short: 's.' },
    verb: { name: 'Verbo', short: 'v.' },
    adjective: { name: 'Adjetivo', short: 'adj.' },
    adverb: { name: 'Adverbio', short: 'adv.' },
    phrasal_verb: { name: 'Phrasal verb', short: 'p. v.' },
    phrase: { name: 'Frase', short: 'fr.' },
    idiom: { name: 'Modismo', short: 'mod.' },
    pronoun: { name: 'Pronombre', short: 'pron.' },
    preposition: { name: 'Preposición', short: 'prep.' },
    conjunction: { name: 'Conjunción', short: 'conj.' },
    determiner: { name: 'Determinante', short: 'det.' },
    interjection: { name: 'Interjección', short: 'interj.' },
    other: { name: 'Otro', short: 'otro' },
};
export const PART_OF_SPEECH_OPTIONS = Object.entries(PARTS_OF_SPEECH) as [
    PartOfSpeech,
    { name: string; short: string },
][];

export const DIFFICULTY_NAMES: Record<Difficulty, string> = {
    easy: 'Fácil',
    medium: 'Medio',
    hard: 'Difícil',
};

export const KINDS: Record<GenerationKind, { name: string; detail: string }> = {
    words: { name: 'Palabras', detail: 'Vocabulario del tema para tu lista' },
    lesson: { name: 'Lección', detail: 'Ejercicios nuevos listos para practicar' },
    variations: { name: 'Variaciones', detail: 'Lo mismo que ya viste, con otras frases' },
};
export const KIND_OPTIONS = Object.entries(KINDS) as [
    GenerationKind,
    { name: string; detail: string },
][];

/** The no-break space keeps the sign beside its figure. */
export const percent = (ratio: number): string => `${Math.round(ratio * 100)}\u00a0%`;
/** For the page margin, where there is no room for the space. */
export const compactPercent = (ratio: number): string => `${Math.round(ratio * 100)}%`;

export const plural = (count: number, one: string, many: string): string =>
    `${count} ${count === 1 ? one : many}`;

const list = new Intl.ListFormat('es', { type: 'conjunction' });

export function coverageMessage({ levels, recommended }: Coverage): string {
    if (!recommended) {
        return 'Los tres niveles ya están cubiertos. Puedes generar más si quieres seguir.';
    }
    const next = {
        easy: '¿Generamos casos fáciles?',
        medium: '¿Generamos casos de nivel medio?',
        hard: '¿Generamos casos difíciles?',
    }[recommended];
    const covered = levels.filter((level) => level.isCovered);
    if (covered.length === 0) return `Todavía no hay ningún nivel cubierto. ${next}`;
    const names = list.format(
        covered.map(({ difficulty }, i) => {
            const name = DIFFICULTY_NAMES[difficulty];
            return i === 0 ? name : name.toLowerCase();
        }),
    );
    return `${names} ya ${covered.length === 1 ? 'está cubierto' : 'están cubiertos'}. ${next}`;
}

import {
    DIFFICULTIES,
    type AiAction,
    type Difficulty,
    type GenerationKind,
    type ModelOption,
    type PartOfSpeech,
} from '@lp/contracts';
import type { ModelKind } from './model-settings';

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

/** The kinds as choices of a multi-select, where they read as plurals. */
export const KIND_CHOICES: { value: GenerationKind; label: string; detail: string }[] = [
    { value: 'words', label: 'Palabras', detail: 'Vocabulario del tema para tu lista' },
    { value: 'lesson', label: 'Lecciones', detail: 'Ejercicios nuevos listos para practicar' },
    {
        value: 'variations',
        label: 'Variaciones',
        detail: 'Lo mismo que ya viste, con otras frases',
    },
];
export const LEVEL_OPTIONS = DIFFICULTIES.map((value) => ({
    value,
    label: DIFFICULTY_NAMES[value],
}));

export const AI_ACTION_NAMES: Record<AiAction, string> = {
    enrich: 'Completar palabras',
    topics: 'Preparar temas',
    words: 'Generar palabras',
    lesson: 'Generar lecciones',
    variations: 'Generar variaciones',
    explain: 'Explicar errores',
};

/** The no-break space keeps the sign beside its figure. */
export const percent = (ratio: number): string => `${Math.round(ratio * 100)}\u00a0%`;
/** For the page margin, where there is no room for the space. */
export const compactPercent = (ratio: number): string => `${Math.round(ratio * 100)}%`;

export const plural = (count: number, one: string, many: string): string =>
    `${count} ${count === 1 ? one : many}`;

export const list = new Intl.ListFormat('es', { type: 'conjunction' });

/** Time passed as `1:05`: its width barely changes, so it does not push what is beside it. */
export function clock(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const dollars = new Intl.NumberFormat('es', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4,
});
const integer = new Intl.NumberFormat('es');
const compact = new Intl.NumberFormat('es', { notation: 'compact', maximumSignificantDigits: 3 });

function price(amount: number | null): string {
    if (amount === null) return 'sin precio fijo';
    return amount === 0 ? 'gratis' : dollars.format(amount);
}
const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** An embedding model only charges for what it reads. */
const outputPriceOf = (kind: ModelKind, model: ModelOption): number | null =>
    kind === 'embedding' ? model.inputPrice : model.outputPrice;

export const isFree = (kind: ModelKind, model: ModelOption): boolean =>
    model.inputPrice === 0 && outputPriceOf(kind, model) === 0;

/** One price when there is only one thing to say, otherwise what it charges for each direction. */
function prices(kind: ModelKind, model: ModelOption): [string] | [string, string] {
    const input = price(model.inputPrice);
    const output = price(outputPriceOf(kind, model));
    const isSingle = kind === 'embedding' || (input === output && !model.inputPrice);
    return isSingle ? [capitalize(input)] : [input, output];
}

/** One line for the price and another for the context, when it is known. */
export function modelDetails(kind: ModelKind, model: ModelOption): string[] {
    const [input, output] = prices(kind, model);
    const cost = output ? `Entrada ${input}, salida ${output}` : input;
    const hasPrice = Boolean(model.inputPrice || outputPriceOf(kind, model));
    const lines = [hasPrice ? `${cost} por millón de tokens` : cost];
    if (model.contextLength)
        lines.push(`Contexto de ${integer.format(model.contextLength)} tokens`);
    return lines;
}

/** The same in a few words, for lists that say once that prices are per million tokens. */
export function modelFacts(kind: ModelKind, model: ModelOption): string[] {
    const [input, output] = prices(kind, model);
    const facts = output ? [`Entrada ${input}`, `Salida ${output}`] : [input];
    if (model.contextLength) facts.push(`Contexto ${compact.format(model.contextLength)}`);
    return facts;
}

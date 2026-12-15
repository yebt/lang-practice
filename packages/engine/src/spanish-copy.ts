import type { Exercise, PartOfSpeech } from '@lp/contracts';

export const PART_OF_SPEECH_LABELS: Record<PartOfSpeech, string> = {
    noun: 'sustantivo',
    verb: 'verbo',
    adjective: 'adjetivo',
    adverb: 'adverbio',
    pronoun: 'pronombre',
    preposition: 'preposición',
    conjunction: 'conjunción',
    determiner: 'determinante',
    interjection: 'interjección',
    phrasal_verb: 'verbo compuesto',
    idiom: 'modismo',
    phrase: 'frase',
    other: 'otro uso',
};

export const INSTRUCTIONS: Record<Exercise['type'], string> = {
    translate_to_en: 'Traduce al inglés',
    translate_to_es: 'Traduce al español',
    fill_blank: 'Completa el espacio en blanco',
    multiple_choice: 'Elige la opción correcta',
};

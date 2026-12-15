import {
    DIFFICULTIES,
    IMPORT_FORMAT,
    IMPORT_VERSION,
    type Difficulty,
    type GenerationKind,
} from '@lp/contracts';

export interface PromptOptions {
    topic: string;
    /** None chosen means all of them. */
    levels: readonly Difficulty[];
    kinds: readonly GenerationKind[];
    /** Items of each kind per level. */
    amount: number;
}

const POINT = 'Pedir comida y bebida';
const exercise = (type: string, prompt: string, answers: string[], more: object = {}) => ({
    type,
    prompt,
    hint: null,
    answers,
    options: null,
    concepts: [POINT],
    isVariation: false,
    ...more,
});

/** Shown inside the prompt. A test imports it and expects no warning at all. */
export const TEMPLATE_EXAMPLE = {
    format: IMPORT_FORMAT,
    version: IMPORT_VERSION,
    topics: [
        {
            name: 'En el restaurante',
            concepts: [{ label: POINT, difficulty: 'easy' }],
            words: [
                {
                    english: 'bill',
                    concepts: [POINT],
                    senses: [
                        {
                            partOfSpeech: 'noun',
                            translations: ['cuenta'],
                            definition: 'Lo que se paga al terminar de comer',
                            exampleEn: 'Can we have the bill, please?',
                            exampleEs: '¿Nos trae la cuenta, por favor?',
                            difficulty: 'easy',
                        },
                    ],
                },
            ],
            lessons: [
                {
                    title: 'Pedir en un restaurante',
                    difficulty: 'easy',
                    exercises: [
                        exercise('translate_to_en', 'Quiero una sopa, por favor.', [
                            'I want a soup, please.',
                            "I'd like a soup, please.",
                        ]),
                        exercise('translate_to_es', 'The bill, please.', ['La cuenta, por favor.']),
                        exercise('fill_blank', 'She ___ a table for two yesterday. (reserve)', [
                            'reserved',
                        ]),
                        exercise('multiple_choice', 'I ___ like a coffee.', ['would'], {
                            hint: 'Es la forma cortés de pedir algo',
                            options: ['would', 'will', 'am'],
                        }),
                    ],
                },
            ],
        },
    ],
};

/** A file to fill in by hand or to hand over as it is. */
export const emptyTemplate = (): string =>
    JSON.stringify(
        {
            format: IMPORT_FORMAT,
            version: IMPORT_VERSION,
            topics: [{ name: 'Nombre del tema', concepts: [], words: [], lessons: [] }],
        },
        null,
        4,
    );

const LEVELS: Record<Difficulty, string> = {
    easy: 'fácil (A1-A2)',
    medium: 'medio (B1-B2)',
    hard: 'difícil (C1-C2)',
};
const list = new Intl.ListFormat('es', { type: 'conjunction' });

const requests = (amount: number): Record<GenerationKind, string> => ({
    words: `${amount} palabras o frases en "words"`,
    lesson: `1 lección de ${amount} ejercicios en "lessons", que mezcle los cuatro tipos`,
    variations: `1 lección de ${amount} variaciones en "lessons": ejercicios con "isVariation": true que combinan lo anterior en frases y contextos nuevos`,
});

// The rules are the ones the app applies when it reads the answer: see `inspectExercise` in
// @lp/engine and EXERCISE_RULES in the API prompts. Keep the three in step.
const FORMAT = `Formato: un objeto JSON con "format": "${IMPORT_FORMAT}", "version": ${IMPORT_VERSION} y "topics".
Cada tema tiene:
- name: nombre corto del tema, en español.
- concepts: de 3 a 12 puntos del temario, cada uno con "label" (en español) y "difficulty".
- words: cada palabra tiene "english" (forma de diccionario, sin "to" ni artículo), "concepts" (los "label" que enseña, copiados tal cual) y "senses". Cada significado tiene "partOfSpeech" (noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, phrasal_verb, idiom, phrase u other), "translations" (español, la más común primero), "definition" (breve, en español), "exampleEn" (frase natural que usa la palabra), "exampleEs" (su traducción) y "difficulty".
- lessons: cada lección tiene "title" (en español), "difficulty" y "exercises".
- difficulty es siempre easy (A1-A2), medium (B1-B2) o hard (C1-C2).

Tipos de ejercicio ("type"):
- translate_to_en: "prompt" es SOLO la frase en español; "answers" va en inglés.
- translate_to_es: "prompt" es SOLO la frase en inglés; "answers" va en español.
- fill_blank: "prompt" es una frase en inglés con exactamente un hueco escrito ___ ; "answers" es lo que va en el hueco. Añade entre paréntesis lo necesario para que haya una sola solución, por ejemplo el verbo en su forma base.
- multiple_choice: "prompt" es una pregunta en español o una frase en inglés con un solo ___ ; "options" tiene 3 o 4 opciones distintas y exactamente una correcta; "answers" tiene esa opción, copiada tal cual.

Reglas de todos los ejercicios:
- Tienen una sola solución clara y se entienden sin contexto.
- answers: primero la respuesta preferida y después las demás respuestas válidas habituales: forma contraída y completa ("She is" y "She's"), tú y usted, sinónimos comunes. En multiple_choice, solo una.
- Ni "prompt" ni "hint" contienen la respuesta.
- hint: ayuda breve en español, o null. options: null salvo en multiple_choice.
- concepts: los "label" de los puntos que practica, copiados tal cual.
- isVariation: false, salvo en las variaciones.
- Inglés natural, actual y correcto; español latinoamericano neutro.`;

export function buildPrompt({ topic, levels, kinds, amount }: PromptOptions): string {
    const name = topic.replace(/\s+/g, ' ').trim() || '[ESCRIBE AQUÍ EL TEMA]';
    const chosenLevels = DIFFICULTIES.filter((level) => !levels.length || levels.includes(level));
    const wanted = requests(amount);
    const chosenKinds = (Object.keys(wanted) as GenerationKind[]).filter(
        (kind) => !kinds.length || kinds.includes(kind),
    );
    return `Escribe contenido para un curso de inglés cuyo estudiante habla español. Lo voy a importar en una aplicación, así que sigue el formato al pie de la letra.

Tema: ${name}
Niveles: ${list.format(chosenLevels.map((level) => LEVELS[level]))}
Para cada nivel, incluye:
${chosenKinds.map((kind) => `- ${wanted[kind]}.`).join('\n')}

${FORMAT}

Ejemplo, con el mínimo de contenido:
${JSON.stringify(TEMPLATE_EXAMPLE)}

Responde solo con el JSON, completo y válido, sin texto antes ni después. Si no cabe en una respuesta, incluye menos elementos, pero no lo dejes a medias.`;
}

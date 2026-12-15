import {
    importConceptSchema,
    importExerciseSchema,
    importLessonSchema,
    importWordSchema,
    senseDraftSchema,
    type Difficulty,
    type Entry,
    type Exercise,
    type ImportConcept,
    type Sense,
    type SenseDraft,
} from '@lp/contracts';
import {
    blankToNull,
    cleanList,
    inspectExercise,
    type ExerciseContent,
    type ExerciseIssue,
} from '@lp/engine';
import type { RawTopic, ReadResult, Rejected } from './read';

const MAX_WORDS = 500;
const MAX_LESSONS = 40;
const MAX_EXERCISES = 300;
const MAX_CONCEPTS = 30;
const MAX_TRANSLATIONS = 20;
const MAX_SHOWN = 80;

export interface CheckedWord {
    english: string;
    kind: Entry['kind'];
    concepts: string[];
    senses: SenseDraft[];
}
export interface CheckedExercise {
    content: ExerciseContent;
    concepts: string[];
    isVariation: boolean;
}
export interface CheckedLesson {
    title: string | null;
    difficulty: Difficulty;
    exercises: CheckedExercise[];
    rejected: Rejected[];
}
export interface CheckedTopic {
    name: string | null;
    concepts: ImportConcept[];
    words: CheckedWord[];
    lessons: CheckedLesson[];
    /** Words that cannot be stored, each with the reason. */
    rejected: Rejected[];
    notes: string[];
}
export interface CheckedImport {
    source: Sense['source'];
    topics: CheckedTopic[];
}

const FIELD_NAMES: Record<string, string> = {
    english: 'la palabra en inglés',
    senses: 'los significados',
    translations: 'las traducciones',
    difficulty: 'el nivel',
    type: 'el tipo de ejercicio',
    prompt: 'el enunciado',
    answers: 'las respuestas',
    options: 'las opciones',
    hint: 'la pista',
    concepts: 'los puntos del temario',
    title: 'el título',
    exercises: 'los ejercicios',
    label: 'el nombre del punto',
};
const GAP_REASONS: Record<Exercise['type'], string> = {
    fill_blank: 'Debe tener un solo hueco, escrito ___.',
    multiple_choice: 'No puede tener más de un hueco (___).',
    translate_to_en: 'Una traducción no lleva huecos (___).',
    translate_to_es: 'Una traducción no lleva huecos (___).',
};
const ISSUE_REASONS: Record<Exclude<ExerciseIssue, 'gaps'>, string> = {
    answers: 'Falta la respuesta.',
    language: 'El enunciado o la respuesta están en el idioma equivocado para este tipo.',
    answer_in_prompt: 'El enunciado ya contiene la respuesta.',
    options: 'Necesita 3 o 4 opciones distintas y una sola correcta, igual a la respuesta.',
    shape: 'Algún texto está vacío o es demasiado largo.',
};

/** Names the field of the first problem, in words the learner can pass on to the other AI. */
function shapeReason(error: { issues: { path: PropertyKey[]; code?: string }[] }): string {
    const issue = error.issues[0];
    const field = issue?.path.findLast((part) => typeof part === 'string');
    const name = typeof field === 'string' ? FIELD_NAMES[field] : undefined;
    if (!name) return 'No tiene la forma esperada por la plantilla.';
    return issue?.code === 'too_big'
        ? `Revisa ${name}: es demasiado largo.`
        : `Revisa ${name}: falta o no es válido.`;
}

function show(raw: unknown, field: string, fallback: string): string {
    const value = typeof raw === 'object' && raw !== null ? Reflect.get(raw, field) : raw;
    const text = typeof value === 'string' && value.trim() ? value.trim() : fallback;
    return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text;
}

const isVerb = (sense: SenseDraft): boolean =>
    sense.partOfSpeech === 'verb' || sense.partOfSpeech === 'phrasal_verb';

function checkWord(raw: unknown): CheckedWord | string {
    const parsed = importWordSchema.safeParse(raw);
    if (!parsed.success) return shapeReason(parsed.error);
    const senses: SenseDraft[] = [];
    for (const sense of parsed.data.senses) {
        const draft = senseDraftSchema.safeParse({
            ...sense,
            translations: cleanList(sense.translations).slice(0, MAX_TRANSLATIONS),
            definition: blankToNull(sense.definition),
            exampleEn: blankToNull(sense.exampleEn),
            exampleEs: blankToNull(sense.exampleEs),
        });
        if (!draft.success) return 'Falta la traducción al español de algún significado.';
        senses.push(draft.data);
    }
    // Dictionaries list verbs without "to", and so does the rest of the app.
    const english = (
        senses.every(isVerb) ? parsed.data.english.replace(/^to\s+/i, '') : parsed.data.english
    ).replace(/\s+/g, ' ');
    return {
        english,
        kind: english.includes(' ') ? 'phrase' : 'word',
        concepts: cleanList(parsed.data.concepts),
        senses,
    };
}

function checkExercise(raw: unknown, random: () => number): CheckedExercise | string {
    const parsed = importExerciseSchema.safeParse(raw);
    if (!parsed.success) return shapeReason(parsed.error);
    const { concepts, isVariation, ...written } = parsed.data;
    const { content, issue } = inspectExercise(written, random);
    if (content) return { content, concepts: cleanList(concepts), isVariation };
    return issue === 'gaps' ? GAP_REASONS[written.type] : ISSUE_REASONS[issue];
}

const header = importLessonSchema.pick({ title: true, difficulty: true });

function checkLesson(raw: unknown, index: number, random: () => number): CheckedLesson {
    const parsed = header.safeParse(raw);
    const written = parsed.success ? (Reflect.get(raw as object, 'exercises') as unknown) : null;
    const lesson: CheckedLesson = {
        title: parsed.data?.title || null,
        difficulty: parsed.data?.difficulty ?? 'easy',
        exercises: [],
        rejected: [],
    };
    if (!parsed.success || !Array.isArray(written)) {
        const reason = parsed.success ? 'No tiene ejercicios.' : shapeReason(parsed.error);
        lesson.rejected.push({ text: show(raw, 'title', `Lección ${index + 1}`), reason });
        return lesson;
    }
    written.slice(0, MAX_EXERCISES).forEach((exercise, position) => {
        const checked = checkExercise(exercise, random);
        if (typeof checked !== 'string') lesson.exercises.push(checked);
        else {
            const text = show(exercise, 'prompt', `Ejercicio ${position + 1}`);
            lesson.rejected.push({ text, reason: checked });
        }
    });
    return lesson;
}

function checkTopic(raw: RawTopic, random: () => number): CheckedTopic {
    const topic: CheckedTopic = {
        name: raw.name?.replace(/\s+/g, ' ').slice(0, 120) ?? null,
        concepts: [],
        words: [],
        lessons: raw.lessons
            .slice(0, MAX_LESSONS)
            .map((lesson, index) => checkLesson(lesson, index, random)),
        rejected: [...raw.rejected],
        notes: [...raw.notes],
    };
    for (const raw_ of raw.concepts.slice(0, MAX_CONCEPTS)) {
        const parsed = importConceptSchema.safeParse(raw_);
        if (parsed.success) topic.concepts.push(parsed.data);
    }
    for (const word of raw.words.slice(0, MAX_WORDS)) {
        const checked = checkWord(word);
        if (typeof checked !== 'string') topic.words.push(checked);
        else topic.rejected.push({ text: show(word, 'english', 'Palabra'), reason: checked });
    }
    const limits = [
        [raw.words.length, MAX_WORDS, 'palabras'],
        [raw.lessons.length, MAX_LESSONS, 'lecciones'],
        [raw.concepts.length, MAX_CONCEPTS, 'puntos del temario'],
    ] as const;
    for (const [count, max, name] of limits) {
        if (count > max) {
            topic.notes.push(`Solo se leyeron las primeras ${max} ${name} de ${count}.`);
        }
    }
    return topic;
}

/** Applies to every item the rules of the app; what fails is set apart with its reason. */
export function checkImport(
    read: Extract<ReadResult, { ok: true }>,
    random: () => number,
): CheckedImport {
    return { source: read.source, topics: read.topics.map((topic) => checkTopic(topic, random)) };
}

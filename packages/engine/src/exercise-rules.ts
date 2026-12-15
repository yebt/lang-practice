import { exerciseSchema, type Exercise } from '@lp/contracts';
import { blankToNull, cleanList, containsPhrase, guessLanguage, uniqueBy } from './clean-text';

const MAX_ANSWERS = 20;
const GAP = '___';

export type ExerciseContent = Pick<Exercise, 'type' | 'prompt' | 'hint' | 'answers' | 'options'>;
/** Why an exercise cannot be graded fairly. */
export type ExerciseIssue =
    'answers' | 'language' | 'gaps' | 'answer_in_prompt' | 'options' | 'shape';
export type ExerciseCheck =
    { content: ExerciseContent; issue: null } | { content: null; issue: ExerciseIssue };

const contentSchema = exerciseSchema.pick({
    type: true,
    prompt: true,
    hint: true,
    answers: true,
    options: true,
});

const reject = (issue: ExerciseIssue): ExerciseCheck => ({ content: null, issue });

/** Cleans an exercise written by a model, or says what is wrong with it. */
export function inspectExercise(raw: ExerciseContent, random: () => number): ExerciseCheck {
    const cleaned = byType({
        type: raw.type,
        prompt: raw.prompt.trim().replace(/_{2,}/g, GAP),
        hint: blankToNull(raw.hint),
        answers: cleanList(raw.answers).slice(0, MAX_ANSWERS),
        options: raw.options,
    });
    if (typeof cleaned === 'string') return reject(cleaned);
    if (cleaned.answers.length === 0) return reject('answers');
    const { hint, answers } = cleaned;
    const givesAway = hint !== null && answers.some((answer) => containsPhrase(hint, answer));
    const parsed = contentSchema.safeParse({
        ...cleaned,
        hint: givesAway ? null : hint,
        options: cleaned.options && shuffle(cleaned.options, random),
    });
    return parsed.success ? { content: parsed.data, issue: null } : reject('shape');
}

/** Cleans a generated exercise; null when it cannot be graded fairly. */
export const checkExercise = (raw: ExerciseContent, random: () => number): ExerciseContent | null =>
    inspectExercise(raw, random).content;

function byType(exercise: ExerciseContent): ExerciseContent | ExerciseIssue {
    switch (exercise.type) {
        case 'translate_to_en':
            return checkTranslation(exercise, 'es', 'en');
        case 'translate_to_es':
            return checkTranslation(exercise, 'en', 'es');
        case 'fill_blank':
            return countGaps(exercise.prompt) === 1 ? { ...exercise, options: null } : 'gaps';
        case 'multiple_choice':
            return checkChoice(exercise);
    }
}

function checkTranslation(
    exercise: ExerciseContent,
    from: 'en' | 'es',
    to: 'en' | 'es',
): ExerciseContent | ExerciseIssue {
    const prompt = sentenceOnly(exercise.prompt);
    const answers = exercise.answers.filter((answer) => guessLanguage(answer) !== from);
    // A prompt that quotes its answer also looks written in the wrong language.
    if (answers.some((answer) => containsPhrase(prompt, answer))) return 'answer_in_prompt';
    if (guessLanguage(prompt) === to || answers[0] !== exercise.answers[0]) return 'language';
    if (countGaps(prompt) !== 0) return 'gaps';
    return { ...exercise, prompt, answers, options: null };
}

/** The app shows the instruction itself, so "Traduce: ..." would be repeated. */
const sentenceOnly = (prompt: string): string =>
    prompt
        .replace(/^(traduce|traduzca|traducir|translate)\b[^:]*:\s*/i, '')
        .replace(/^["“«](.*)["”»]$/s, '$1')
        .trim();

/** Options are graded literally, so they are compared literally too. */
function checkChoice(exercise: ExerciseContent): ExerciseContent | ExerciseIssue {
    const options = (exercise.options ?? []).map((option) => option.trim());
    const isDistinct =
        uniqueBy(options, (option) => option.toLowerCase()).length === options.length;
    if (!isDistinct || options.length < 3 || options.length > 4) return 'options';
    const accepted = new Set(exercise.answers.map((answer) => answer.toLowerCase()));
    const correct = options.filter((option) => accepted.has(option.toLowerCase()));
    if (correct.length !== 1) return 'options';
    if (countGaps(exercise.prompt) > 1) return 'gaps';
    return { ...exercise, options, answers: correct };
}

const countGaps = (prompt: string): number => prompt.split(GAP).length - 1;

/** Models tend to place the correct option first. */
function shuffle<T>(items: T[], random: () => number): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j]!, result[i]!];
    }
    return result;
}

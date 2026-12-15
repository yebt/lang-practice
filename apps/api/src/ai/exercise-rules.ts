import { exerciseSchema, type Exercise } from '@lp/contracts';
import { blankToNull, cleanList, containsPhrase, guessLanguage, uniqueBy } from './text';

const MAX_ANSWERS = 20;
const GAP = '___';

export type ExerciseContent = Pick<Exercise, 'type' | 'prompt' | 'hint' | 'answers' | 'options'>;

const contentSchema = exerciseSchema.pick({
    type: true,
    prompt: true,
    hint: true,
    answers: true,
    options: true,
});

/** Cleans a generated exercise; null when it cannot be graded fairly. */
export function checkExercise(raw: ExerciseContent, random: () => number): ExerciseContent | null {
    const cleaned = byType({
        type: raw.type,
        prompt: raw.prompt.trim().replace(/_{2,}/g, GAP),
        hint: blankToNull(raw.hint),
        answers: cleanList(raw.answers).slice(0, MAX_ANSWERS),
        options: raw.options,
    });
    if (!cleaned || cleaned.answers.length === 0) return null;
    const { hint, answers } = cleaned;
    const givesAway = hint !== null && answers.some((answer) => containsPhrase(hint, answer));
    const parsed = contentSchema.safeParse({
        ...cleaned,
        hint: givesAway ? null : hint,
        options: cleaned.options && shuffle(cleaned.options, random),
    });
    return parsed.success ? parsed.data : null;
}

function byType(exercise: ExerciseContent): ExerciseContent | null {
    switch (exercise.type) {
        case 'translate_to_en':
            return checkTranslation(exercise, 'es', 'en');
        case 'translate_to_es':
            return checkTranslation(exercise, 'en', 'es');
        case 'fill_blank':
            return countGaps(exercise.prompt) === 1 ? { ...exercise, options: null } : null;
        case 'multiple_choice':
            return checkChoice(exercise);
    }
}

function checkTranslation(
    exercise: ExerciseContent,
    from: 'en' | 'es',
    to: 'en' | 'es',
): ExerciseContent | null {
    const prompt = sentenceOnly(exercise.prompt);
    const answers = exercise.answers.filter((answer) => guessLanguage(answer) !== from);
    const isValid =
        guessLanguage(prompt) !== to &&
        answers[0] === exercise.answers[0] &&
        countGaps(prompt) === 0 &&
        !answers.some((answer) => containsPhrase(prompt, answer));
    return isValid ? { ...exercise, prompt, answers, options: null } : null;
}

/** The app shows the instruction itself, so "Traduce: ..." would be repeated. */
const sentenceOnly = (prompt: string): string =>
    prompt
        .replace(/^(traduce|traduzca|traducir|translate)\b[^:]*:\s*/i, '')
        .replace(/^["“«](.*)["”»]$/s, '$1')
        .trim();

/** Options are graded literally, so they are compared literally too. */
function checkChoice(exercise: ExerciseContent): ExerciseContent | null {
    const options = (exercise.options ?? []).map((option) => option.trim());
    const isDistinct =
        uniqueBy(options, (option) => option.toLowerCase()).length === options.length;
    if (!isDistinct || options.length < 3 || options.length > 4) return null;
    const accepted = new Set(exercise.answers.map((answer) => answer.toLowerCase()));
    const correct = options.filter((option) => accepted.has(option.toLowerCase()));
    if (correct.length !== 1 || countGaps(exercise.prompt) > 1) return null;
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

import type { Exercise, ItemRef, PartOfSpeech } from '@lp/contracts';
import { pickHint } from './hint';
import { live, liveSenses, type SenseWithEntry } from './live-rows';
import { INSTRUCTIONS, PART_OF_SPEECH_LABELS } from './spanish-copy';
import { normalizeAnswer } from './text';
import { isOneEditAway, typoTargets } from './typo';
import type { GradingRules, Knowledge, Question } from './types';
import { vocabularyForm, vocabularyForms } from './vocabulary-forms';

const isVerb = (partOfSpeech: PartOfSpeech) =>
    partOfSpeech === 'verb' || partOfSpeech === 'phrasal_verb';

const unique = (texts: string[]) => [...new Set(texts)];

const labelIfAmbiguous = (asked: SenseWithEntry, sameText: SenseWithEntry[]) =>
    sameText.some(({ sense }) => sense.partOfSpeech !== asked.sense.partOfSpeech)
        ? PART_OF_SPEECH_LABELS[asked.sense.partOfSpeech]
        : null;

function vocabularyRules(
    asked: SenseWithEntry,
    language: 'en' | 'es',
    expected: string[],
    senses: SenseWithEntry[],
): GradingRules {
    const rules = { language, isVerb: isVerb(asked.sense.partOfSpeech) };
    const targets = expected.flatMap((text) => vocabularyForms(text, rules)).flatMap(typoTargets);
    const knownWords = senses.flatMap(({ sense, entry }) => {
        const pos = { isVerb: isVerb(sense.partOfSpeech) };
        return [
            vocabularyForm(entry.english, { ...pos, language: 'en' }),
            ...sense.translations.map((text) => vocabularyForm(text, { ...pos, language: 'es' })),
        ];
    });
    const confusableWords = unique(knownWords).filter((word) =>
        targets.some((target) => isOneEditAway(word, target)),
    );
    return { mode: 'vocabulary', ...rules, confusableWords };
}

function askInSpanish(ref: ItemRef, asked: SenseWithEntry, senses: SenseWithEntry[]): Question {
    const { sense, entry } = asked;
    const english = normalizeAnswer(entry.english);
    const sameText = senses.filter((other) => normalizeAnswer(other.entry.english) === english);
    const sameUse = sameText.filter(
        ({ sense: other }) => other.partOfSpeech === sense.partOfSpeech,
    );

    const rules = { language: 'es', isVerb: isVerb(sense.partOfSpeech) } as const;
    const ownForms = sense.translations.flatMap((text) => vocabularyForms(text, rules));
    const hint =
        sameUse.length > 1 ? pickHint([sense.definition, sense.exampleEn], ownForms) : null;
    // Without a hint the learner cannot know which of the senses is being asked.
    const accepted = hint === null ? [asked, ...sameUse] : [asked];
    const expected = unique(accepted.flatMap((item) => item.sense.translations));

    return {
        ref,
        prompt: entry.english,
        label: labelIfAmbiguous(asked, sameText),
        hint,
        instruction: INSTRUCTIONS.translate_to_es,
        options: null,
        expected,
        grading: vocabularyRules(asked, 'es', expected, senses),
    };
}

function askInEnglish(ref: ItemRef, asked: SenseWithEntry, senses: SenseWithEntry[]): Question {
    const prompt = asked.sense.translations[0]!;
    const spanishForm = (text: string, partOfSpeech: PartOfSpeech) =>
        vocabularyForm(text, { language: 'es', isVerb: isVerb(partOfSpeech) });
    const askedForm = spanishForm(prompt, asked.sense.partOfSpeech);
    const sameText = senses.filter(({ sense }) =>
        sense.translations.some((text) => spanishForm(text, sense.partOfSpeech) === askedForm),
    );
    const synonyms = sameText.filter(
        ({ sense }) => sense.partOfSpeech === asked.sense.partOfSpeech,
    );
    const expected = unique([asked, ...synonyms].map(({ entry }) => entry.english));

    return {
        ref,
        prompt,
        label: labelIfAmbiguous(asked, sameText),
        hint: null,
        instruction: INSTRUCTIONS.translate_to_en,
        options: null,
        expected,
        grading: vocabularyRules(asked, 'en', expected, senses),
    };
}

function askExercise(ref: ItemRef, exercise: Exercise): Question {
    const options = exercise.type === 'multiple_choice' ? exercise.options : null;
    return {
        ref,
        prompt: exercise.prompt,
        label: null,
        hint: pickHint([exercise.hint], exercise.answers.map(normalizeAnswer).filter(Boolean)),
        instruction: INSTRUCTIONS[exercise.type],
        options,
        expected: exercise.answers,
        grading: {
            mode: options ? 'choice' : 'exercise',
            language: null,
            isVerb: false,
            confusableWords: [],
        },
    };
}

/** Null if the item no longer exists. */
export function buildQuestion(ref: ItemRef, k: Knowledge): Question | null {
    if (ref.itemType === 'exercise') {
        const exercise = live(k.exercises).find((row) => row.id === ref.itemId);
        return exercise ? askExercise(ref, exercise) : null;
    }
    const senses = liveSenses(k);
    const asked = senses.find(({ sense }) => sense.id === ref.itemId);
    if (!asked) return null;
    return ref.direction === 'es_en'
        ? askInEnglish(ref, asked, senses)
        : askInSpanish(ref, asked, senses);
}

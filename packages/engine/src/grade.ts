import type { Verdict } from '@lp/contracts';
import { readings } from './text';
import { isTypo } from './typo';
import type { Grade, GradingRules, Question } from './types';
import { vocabularyForms } from './vocabulary-forms';

const sharesAny = (a: string[], b: string[]) => a.some((text) => b.includes(text));

function gradeVocabulary(answer: string, { expected, grading }: Question): Verdict {
    const typed = vocabularyForms(answer, grading);
    const accepted = expected.flatMap((text) => vocabularyForms(text, grading));
    if (sharesAny(typed, accepted)) return 'correct';
    const isAlmost = typed.some((form) =>
        accepted.some((target) => isTypo(form, target, grading.confusableWords)),
    );
    return isAlmost ? 'almost' : 'wrong';
}

function findOtherUse(answer: string, { language, otherUses }: GradingRules): Grade['otherUse'] {
    const use = otherUses.find(({ isVerb, answers }) => {
        const formsOf = (text: string) => vocabularyForms(text, { language, isVerb });
        return sharesAny(formsOf(answer), answers.flatMap(formsOf));
    });
    return use ? { label: use.label } : null;
}

/** An answer made only of punctuation normalizes to nothing, so it is compared as written. */
const exerciseForms = (text: string) =>
    readings(text).map((reading) => (reading === '' ? text.trim() : reading));

function gradeExercise(answer: string, { expected }: Question): Verdict {
    return sharesAny(exerciseForms(answer), expected.flatMap(exerciseForms)) ? 'correct' : 'wrong';
}

/** Options may differ only in an apostrophe or a capital, so they are compared literally. */
function gradeChoice(answer: string, question: Question): Verdict {
    const options = (question.options ?? []).map((option) => option.trim());
    const accepted = question.expected.map((text) => text.trim());
    const isLiteral = options.includes(answer.trim()) && sharesAny(options, accepted);
    if (!isLiteral) return gradeExercise(answer, question);
    return accepted.includes(answer.trim()) ? 'correct' : 'wrong';
}

const GRADERS = { vocabulary: gradeVocabulary, exercise: gradeExercise, choice: gradeChoice };

export function grade(answer: string, question: Question): Grade {
    const isEmpty = answer.trim() === '';
    const verdict = isEmpty ? 'wrong' : GRADERS[question.grading.mode](answer, question);
    const otherUse = verdict === 'correct' ? null : findOtherUse(answer, question.grading);
    return { verdict, expected: question.expected, otherUse };
}

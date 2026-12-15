import type { Changes, ItemRef, LessonMode, Verdict } from '@lp/contracts';

/** Live rows; same shape as a store snapshot. Rows with `deletedAt` are ignored if present. */
export interface Knowledge extends Changes {}

/** Another sense of the prompt, which is not the one being asked. */
export interface OtherUse {
    /** Its part of speech in Spanish; null when only the hint tells it from the asked sense. */
    label: string | null;
    isVerb: boolean;
    answers: string[];
}

/** How strictly an answer is compared; `grade` only sees the question, so it travels with it. */
export interface GradingRules {
    /** `choice`: the answer is one of the options. `exercise`: grammar words matter. */
    mode: 'vocabulary' | 'exercise' | 'choice';
    /** Language of the expected answers; null when it is unknown. */
    language: 'en' | 'es' | null;
    /** The expected answers are verbs, so a leading `to` is optional. */
    isVerb: boolean;
    /** Normalized known words one typo away from an answer: typing one is a real mistake. */
    confusableWords: string[];
    /** Senses with the asked part of speech come first. */
    otherUses: OtherUse[];
}

export interface Question {
    ref: ItemRef;
    prompt: string;
    /** Part of speech in Spanish; null when the prompt is not ambiguous. */
    label: string | null;
    hint: string | null;
    instruction: string;
    options: string[] | null;
    expected: string[];
    grading: GradingRules;
}

export interface Grade {
    verdict: Verdict;
    expected: string[];
    /** Set when a not accepted answer is exactly right for another sense of the prompt. */
    otherUse: Pick<OtherUse, 'label'> | null;
}

export interface CardState {
    key: string;
    ref: ItemRef;
    due: number;
    stability: number;
    difficulty: number;
    reps: number;
    lapses: number;
    retrievability: number;
}

export interface LessonOptions {
    mode: LessonMode;
    topicId: string | null;
    size: number;
    now: number;
    random: () => number;
}

export interface Summary {
    due: number;
    fresh: number;
    learned: number;
    accuracy: number | null;
}

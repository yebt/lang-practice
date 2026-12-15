import type { OtherUse, Question } from '@lp/engine';

const FEMININE_LABELS = ['preposición', 'conjunción', 'interjección', 'frase'];
const OTHER_LABEL = 'otro uso';

const withArticle = (label: string): string => {
    if (label === OTHER_LABEL) return label;
    return `${FEMININE_LABELS.includes(label) ? 'la' : 'el'} ${label}`;
};

/** Tells the learner that the answer is right for another use of the prompt. */
export function describeOtherUse(
    { prompt, label: asked }: Pick<Question, 'prompt' | 'label'>,
    { label }: Pick<OtherUse, 'label'>,
): string {
    if (label === null || asked === null)
        return `Ese es otro significado de «${prompt}». Fíjate en la pista.`;
    const use = label === OTHER_LABEL ? `en ${label}` : `como ${label}`;
    return `Eso es «${prompt}» ${use}. Aquí se pide ${withArticle(asked)}.`;
}

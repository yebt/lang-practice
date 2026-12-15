import { readings } from './text';
import type { GradingRules } from './types';

const ARTICLES = {
    en: /^(?:a|an|the) (?=.)/,
    es: /^(?:el|la|los|las|un|una|unos|unas) (?=.)/,
};

type FormRules = Pick<GradingRules, 'language' | 'isVerb'>;

/** Drops a leading article, or `to` before a verb, unless it is the whole text. */
function withoutLeadingParticle(text: string, { language, isVerb }: FormRules): string {
    if (language === null) return text;
    if (isVerb) return language === 'en' ? text.replace(/^to (?=.)/, '') : text;
    return text.replace(ARTICLES[language], '');
}

/** Normalized text with its parentheses kept, used to tell whether two texts are the same. */
export const vocabularyForm = (text: string, rules: FormRules): string =>
    withoutLeadingParticle(readings(text)[0] ?? '', rules);

/** Every spelling accepted for a vocabulary text: `llamar(se)` allows `llamar` and `llamarse`. */
export function vocabularyForms(text: string, rules: FormRules): string[] {
    const spellings = [text.replace(/[()]/g, ''), text.replace(/\([^)]*\)/g, ' ')];
    const forms = spellings.flatMap(readings).map((form) => withoutLeadingParticle(form, rules));
    return [...new Set(forms)].filter(Boolean);
}

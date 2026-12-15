import {
    difficultySchema,
    partOfSpeechSchema,
    senseDraftSchema,
    type EnrichRequest,
    type EnrichResponse,
    type PartOfSpeech,
    type SenseDraft,
} from '@lp/contracts';
import { blankToNull, cleanList, textKey } from '@lp/engine';
import { z } from 'zod';
import { OutputRejected } from './completion';
import type { AiContext } from './context';
import { ENRICH_PROMPT } from './prompts';

const MAX_SENSES = 5;
const MAX_TRANSLATIONS = 20;

const outputSchema = z.object({
    kind: z.enum(['word', 'phrase']),
    senses: z.array(
        z.object({
            partOfSpeech: partOfSpeechSchema,
            translations: z.array(z.string()),
            definition: z.string().nullable(),
            exampleEn: z.string().nullable(),
            exampleEs: z.string().nullable(),
            difficulty: difficultySchema,
        }),
    ),
});

export function enrich(
    ctx: AiContext,
    { english, spanish }: EnrichRequest,
    signal: AbortSignal,
): Promise<EnrichResponse> {
    // Learners list several translations in one field: "llamar, telefonear".
    const own = cleanList((spanish ?? '').split(/[,;/]/));
    return ctx.complete({
        name: 'senses',
        schema: outputSchema,
        system: ENRICH_PROMPT,
        data: { english, learnerTranslation: spanish },
        signal,
        check: (output, isFinal) => {
            const senses = cleanSenses(output.senses);
            if (senses.length === 0) throw new OutputRejected(['There is no usable sense.']);
            const missing = own.filter((text) => !senses.some((sense) => hasText(sense, text)));
            if (missing.length > 0 && !isFinal) {
                throw new OutputRejected([
                    `These translations by the learner are in no sense: ${JSON.stringify(missing)}. Add each one, literally, to the sense it belongs to, or add a sense for it.`,
                ]);
            }
            return { english, kind: output.kind, senses: missing.reduce(addOwn, senses) };
        },
    });
}

const hasText = (sense: SenseDraft, text: string): boolean =>
    sense.translations.some((translation) => textKey(translation) === textKey(text));

function cleanSenses(raw: SenseDraft[]): SenseDraft[] {
    const senses: SenseDraft[] = [];
    for (const candidate of raw) {
        const parsed = senseDraftSchema.safeParse({
            ...candidate,
            translations: cleanList(candidate.translations).slice(0, MAX_TRANSLATIONS),
            definition: blankToNull(candidate.definition),
            exampleEn: blankToNull(candidate.exampleEn),
            exampleEs: blankToNull(candidate.exampleEs),
        });
        if (!parsed.success) continue;
        const sense = parsed.data;
        const same = senses.find(
            (s) => s.partOfSpeech === sense.partOfSpeech && hasText(s, sense.translations[0]!),
        );
        if (same) same.translations = merge(same.translations, sense.translations);
        else senses.push(sense);
    }
    const order = [...new Set(senses.map((sense) => sense.partOfSpeech))];
    return senses
        .slice(0, MAX_SENSES)
        .sort((a, b) => order.indexOf(a.partOfSpeech) - order.indexOf(b.partOfSpeech));
}

const merge = (first: string[], second: string[]): string[] =>
    cleanList([...first, ...second]).slice(0, MAX_TRANSLATIONS);

/** The model ignored the learner's translation twice: keep it where it fits best. */
function addOwn(senses: SenseDraft[], text: string): SenseDraft[] {
    const words = new Set(contentWords(text));
    const shared = senses.map(
        (sense) =>
            sense.translations.flatMap(contentWords).filter((word) => words.has(word)).length,
    );
    const best = shared.indexOf(Math.max(...shared));
    if (shared[best]! > 0) {
        return senses.map((sense, index) =>
            index === best ? { ...sense, translations: merge([text], sense.translations) } : sense,
        );
    }
    const extra: SenseDraft = {
        partOfSpeech: guessPartOfSpeech(text, senses),
        translations: [text],
        definition: null,
        exampleEn: null,
        exampleEs: null,
        difficulty: senses[0]!.difficulty,
    };
    return [...senses, extra];
}

/** Short words are articles and prepositions, which say nothing about the meaning. */
const contentWords = (text: string): string[] =>
    textKey(text)
        .split(' ')
        .filter((word) => word.length > 3);

function guessPartOfSpeech(text: string, senses: SenseDraft[]): PartOfSpeech {
    const known = new Set(senses.map((sense) => sense.partOfSpeech));
    if (known.size === 1) return senses[0]!.partOfSpeech;
    const isInfinitive = /^\S+[aei]r(se)?$/.test(textKey(text));
    return isInfinitive && known.has('verb') ? 'verb' : 'other';
}

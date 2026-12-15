import {
    emptyChanges,
    entrySchema,
    newId,
    partOfSpeechSchema,
    senseDraftSchema,
    type Changes,
    type Edge,
    type Entry,
    type PartOfSpeech,
    type Sense,
    type SenseDraft,
} from '@lp/contracts';
import { z } from 'zod';
import { OutputRejected } from './completion';
import { rowFields, type AiContext } from './context';
import {
    Aliases,
    focusConcepts,
    isEnough,
    requireTopic,
    SPARE_ITEMS,
    type GenerationJob,
    type GenerationOutcome,
} from './generation';
import { WORDS_PROMPT } from './prompts';
import { embedQuietly, nearestQuietly, SENSE_DUPLICATE_SIMILARITY } from './similarity';
import { blankToNull, cleanList, textKey, uniqueBy } from './text';

const MAX_EXISTING = 200;
const MAX_SENSES_PER_WORD = 3;
const NEAREST_SENSES = 20;

const outputSchema = z.object({
    words: z.array(
        z.object({
            english: z.string(),
            kind: z.enum(['word', 'phrase']),
            senses: z.array(
                z.object({
                    partOfSpeech: partOfSpeechSchema,
                    translations: z.array(z.string()),
                    definition: z.string().nullable(),
                    exampleEn: z.string().nullable(),
                    exampleEs: z.string().nullable(),
                    concepts: z.array(z.string()),
                    synonyms: z.array(z.string()),
                    antonyms: z.array(z.string()),
                    confusables: z.array(z.string()),
                }),
            ),
        }),
    ),
});
type RawWord = z.infer<typeof outputSchema>['words'][number];

interface DraftSense {
    content: SenseDraft;
    concepts: string[];
    related: { relation: 'synonym' | 'antonym' | 'confusable'; words: string[] }[];
}
interface DraftWord {
    english: string;
    kind: Entry['kind'];
    senses: DraftSense[];
}

export async function generateWords(job: GenerationJob): Promise<GenerationOutcome> {
    const { ctx, userId, request, signal, rejected } = job;
    const before = ctx.store.snapshot(userId);
    const topic = requireTopic(before, request.topicId);
    const concepts = new Aliases('c', focusConcepts(request, before));

    const drafts = await ctx.complete({
        name: 'vocabulary',
        schema: outputSchema,
        system: WORDS_PROMPT,
        data: {
            topic: topic.name,
            difficulty: request.difficulty,
            count: request.count + SPARE_ITEMS,
            concepts: concepts.describe(({ label }) => ({ label })),
            existing: cleanList([...rejected, ...existingWords(before, topic.id)]),
        },
        signal,
        check: ({ words }, isFinal) => {
            const valid = checkWords(words, request.difficulty);
            if (valid.length === 0 || (!isFinal && !isEnough(valid.length, request))) {
                throw new OutputRejected([
                    'Too few usable words: each one needs "english" and a sense with Spanish translations.',
                ]);
            }
            return valid;
        },
    });
    const vectors = await embedCandidates(ctx, drafts, before);

    // From here to `apply` there must be no await: the plan depends on this snapshot.
    const k = ctx.store.snapshot(userId);
    requireTopic(k, topic.id);
    const now = ctx.now();
    const changes = emptyChanges();
    const duplicates: string[] = [];
    const created: { row: Sense; draft: DraftSense }[] = [];
    let wordCount = 0;

    for (const word of drafts) {
        if (wordCount === request.count) break;
        const existing = k.entries.find((row) => textKey(row.english) === textKey(word.english));
        const entry = existing ?? {
            ...rowFields(newId(), now),
            english: word.english,
            kind: word.kind,
        };
        const siblings = k.senses.filter((sense) => sense.entryId === entry.id);
        const added: typeof created = [];
        for (const draft of word.senses) {
            const same = [...siblings, ...added.map(({ row }) => row)].filter(
                (sense) => sense.partOfSpeech === draft.content.partOfSpeech,
            );
            if (repeats(draft, same) || isNear(ctx, userId, vectors.get(draft), same)) {
                duplicates.push(word.english);
                continue;
            }
            const row: Sense = {
                ...rowFields(newId(), now),
                ...draft.content,
                entryId: entry.id,
                topicIds: [topic.id],
                conceptIds: concepts.resolve(draft.concepts, k.concepts),
                source: 'ai',
            };
            added.push({ row, draft });
        }
        if (added.length === 0) continue;
        wordCount++;
        if (!existing) changes.entries.push(entry);
        changes.senses.push(...added.map(({ row }) => row));
        created.push(...added);
    }
    if (created.length === 0) return { changes: null, lessonId: null, duplicates };

    changes.edges = relate(created, k, changes, now);
    ctx.store.apply(userId, changes);
    return { changes, lessonId: null, duplicates };
}

/** Words of the topic first: they are the likeliest to be repeated. */
function existingWords(k: Changes, topicId: string): string[] {
    const inTopic = new Set(
        k.senses.filter((sense) => sense.topicIds.includes(topicId)).map((sense) => sense.entryId),
    );
    return [
        ...k.entries.filter((entry) => inTopic.has(entry.id)),
        ...k.entries.filter((entry) => !inTopic.has(entry.id)),
    ]
        .slice(0, MAX_EXISTING)
        .map((entry) => entry.english);
}

function checkWords(words: RawWord[], difficulty: SenseDraft['difficulty']): DraftWord[] {
    const drafts = new Map<string, DraftWord>();
    for (const word of words) {
        const senses = word.senses.flatMap((sense) => checkSense(sense, difficulty) ?? []);
        const english = entrySchema.shape.english.safeParse(dictionaryForm(word));
        if (!english.success || senses.length === 0) continue;
        const key = textKey(english.data);
        const same = drafts.get(key);
        const all = [...(same?.senses ?? []), ...senses].slice(0, MAX_SENSES_PER_WORD);
        drafts.set(key, { english: english.data, kind: word.kind, senses: all });
    }
    return [...drafts.values()];
}

const isVerb = (partOfSpeech: PartOfSpeech): boolean =>
    partOfSpeech === 'verb' || partOfSpeech === 'phrasal_verb';

const dictionaryForm = ({ english, senses }: RawWord): string =>
    senses.every((sense) => isVerb(sense.partOfSpeech))
        ? english.trim().replace(/^to\s+/i, '')
        : english.trim();

function checkSense(
    raw: RawWord['senses'][number],
    difficulty: SenseDraft['difficulty'],
): DraftSense | null {
    const parsed = senseDraftSchema.safeParse({
        partOfSpeech: raw.partOfSpeech,
        translations: cleanList(raw.translations).slice(0, 20),
        definition: blankToNull(raw.definition),
        exampleEn: blankToNull(raw.exampleEn),
        exampleEs: blankToNull(raw.exampleEs),
        difficulty,
    });
    if (!parsed.success) return null;
    return {
        content: parsed.data,
        concepts: raw.concepts,
        related: [
            { relation: 'synonym', words: raw.synonyms },
            { relation: 'antonym', words: raw.antonyms },
            { relation: 'confusable', words: raw.confusables },
        ],
    };
}

/** Only senses added to a word the learner already has can repeat a meaning in other words. */
async function embedCandidates(
    ctx: AiContext,
    drafts: DraftWord[],
    k: Changes,
): Promise<Map<DraftSense, Float32Array>> {
    const known = new Set(k.entries.map((entry) => textKey(entry.english)));
    const candidates = drafts
        .filter((word) => known.has(textKey(word.english)))
        .flatMap((word) => word.senses.map((sense) => ({ word, sense })));
    const vectors = await embedQuietly(
        ctx,
        // Same text the core indexes for a sense.
        candidates.map(
            ({ word, sense: { content } }) =>
                `${word.english} (${content.partOfSpeech}): ${content.translations.join(', ')}`,
        ),
    );
    return new Map(vectors?.map((vector, index) => [candidates[index]!.sense, vector]));
}

const repeats = (draft: DraftSense, same: Sense[]): boolean => {
    const keys = new Set(draft.content.translations.map(textKey));
    return same.some((sense) => sense.translations.some((text) => keys.has(textKey(text))));
};

function isNear(
    ctx: AiContext,
    userId: string,
    vector: Float32Array | undefined,
    same: Sense[],
): boolean {
    if (!vector || same.length === 0) return false;
    const ids = new Set(same.map((sense) => sense.id));
    return nearestQuietly(ctx, userId, 'sense', vector, NEAREST_SENSES).some(
        ({ id, similarity }) => ids.has(id) && similarity >= SENSE_DUPLICATE_SIMILARITY,
    );
}

/** Edges from the new senses to senses that exist once `changes` is applied. */
function relate(
    created: { row: Sense; draft: DraftSense }[],
    k: Changes,
    changes: Changes,
    now: number,
): Edge[] {
    const senses = [...k.senses, ...changes.senses];
    const entryIdByWord = new Map(
        [...k.entries, ...changes.entries].map((entry) => [textKey(entry.english), entry.id]),
    );
    const edges = created.flatMap(({ row, draft }) =>
        draft.related.flatMap(({ relation, words }) =>
            words.flatMap((word): Edge[] => {
                const entryId = entryIdByWord.get(textKey(word));
                if (!entryId || entryId === row.entryId) return [];
                const candidates = senses.filter((sense) => sense.entryId === entryId);
                const target =
                    candidates.find((sense) => sense.partOfSpeech === row.partOfSpeech) ??
                    (relation === 'confusable' ? candidates[0] : undefined);
                if (!target) return [];
                return [
                    {
                        ...rowFields(newId(), now),
                        fromType: 'sense',
                        fromId: row.id,
                        toType: 'sense',
                        toId: target.id,
                        relation,
                    },
                ];
            }),
        ),
    );
    // These relations are symmetric: A→B and B→A are the same one.
    return uniqueBy(edges, (edge) => [edge.relation, ...[edge.fromId, edge.toId].sort()].join());
}

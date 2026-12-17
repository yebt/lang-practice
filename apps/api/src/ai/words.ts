import {
    emptyChanges,
    entrySchema,
    newId,
    partOfSpeechSchema,
    senseDraftSchema,
    type Changes,
    type Concept,
    type Edge,
    type Entry,
    type PartOfSpeech,
    type Sense,
    type SenseDraft,
} from '@lp/contracts';
import { blankToNull, cleanList, textKey, uniqueBy } from '@lp/engine';
import { z } from 'zod';
import { isEnough, runBatches, splitBatches } from './batches';
import { OutputRejected } from './completion';
import { rowFields, type AiContext } from './context';
import {
    Aliases,
    areCovered,
    focusConcepts,
    requireTopic,
    stillIn,
    type GenerationJob,
    type GenerationOutcome,
} from './generation';
import { RowLinks } from './links';
import { WORDS_PROMPT } from './prompts';
import { embedQuietly, nearestQuietly, SENSE_DUPLICATE_SIMILARITY } from './similarity';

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
    conceptIds: string[];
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
    const targeted = focusConcepts(request, before);
    const listed = knownWords(before, topic.id, rejected);

    const written = await runBatches(splitBatches(request.count, targeted), signal, (batch) => {
        const concepts = new Aliases('c', batch.concepts);
        return ctx.complete({
            name: 'vocabulary',
            schema: outputSchema,
            system: WORDS_PROMPT,
            data: {
                topic: topic.name,
                difficulty: request.difficulty,
                count: batch.asked,
                concepts: concepts.describe(({ label }) => ({ label })),
                ...listed,
                ...(request.instructions && { preference: request.instructions }),
            },
            signal,
            batch: batch.name,
            check: ({ words }, isFinal) => {
                const valid = checkWords(words, request.difficulty, concepts);
                if (valid.length === 0 || (!isFinal && !isEnough(valid.length, batch))) {
                    throw new OutputRejected([
                        'Too few usable words: each one needs "english" and a sense with Spanish translations.',
                    ]);
                }
                return valid;
            },
        });
    });
    const drafts = mergeWords(written);
    const vectors = await embedCandidates(ctx, drafts, before);

    // From here to `apply` there must be no await: the plan depends on this snapshot.
    const k = ctx.store.snapshot(userId);
    requireTopic(k, topic.id);
    const now = ctx.now();
    const changes = emptyChanges();
    const links = new RowLinks<Sense>(now);
    const duplicates: string[] = [];
    const created: { row: Sense; draft: DraftSense }[] = [];
    let wordCount = 0;

    for (const word of drafts) {
        const existing = k.entries.find((row) => textKey(row.english) === textKey(word.english));
        const entry = existing ?? {
            ...rowFields(newId(), now),
            english: word.english,
            kind: word.kind,
        };
        const siblings = k.senses.filter((sense) => sense.entryId === entry.id);
        const added: typeof created = [];
        for (const draft of word.senses) {
            const conceptIds = stillIn(k.concepts, draft.conceptIds);
            const isSameKind = (sense: Sense) => sense.partOfSpeech === draft.content.partOfSpeech;
            const stored = siblings.filter(isSameKind);
            const known =
                findRepeated(draft, stored) ?? findNear(ctx, userId, vectors.get(draft), stored);
            if (known) links.add(known, [topic.id], conceptIds);
            if (known || findRepeated(draft, added.map(({ row }) => row).filter(isSameKind))) {
                duplicates.push(word.english);
                continue;
            }
            // Spare words are only worth checking for known ones to link.
            if (wordCount === request.count) continue;
            const row: Sense = {
                ...rowFields(newId(), now),
                ...draft.content,
                entryId: entry.id,
                topicIds: [topic.id],
                conceptIds,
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
    changes.edges = relate(created, k, changes, now);
    changes.senses.unshift(...links.rows);
    if (changes.senses.length === 0) return { changes: null, isComplete: false, duplicates };

    ctx.store.apply(userId, changes);
    const isComplete =
        created.length > 0 || areCovered(targeted, request, ctx.store.snapshot(userId));
    return { changes, isComplete, duplicates };
}

/** Words of other topics are listed apart: when they also teach this one, they get linked. */
function knownWords(
    k: Changes,
    topicId: string,
    rejected: string[],
): { existing: string[]; knownElsewhere: string[] } {
    const inTopic = new Set(
        k.senses.filter((sense) => sense.topicIds.includes(topicId)).map((sense) => sense.entryId),
    );
    const list = (isInTopic: boolean) =>
        k.entries
            .filter((entry) => inTopic.has(entry.id) === isInTopic)
            .map((entry) => entry.english);
    const existing = cleanList([...rejected, ...list(true)]).slice(0, MAX_EXISTING);
    const excluded = new Set(existing.map(textKey));
    const knownElsewhere = list(false).filter((word) => !excluded.has(textKey(word)));
    return { existing, knownElsewhere: knownElsewhere.slice(0, MAX_EXISTING) };
}

function checkWords(
    words: RawWord[],
    difficulty: SenseDraft['difficulty'],
    concepts: Aliases<Concept>,
): DraftWord[] {
    const drafts = words.flatMap((word): DraftWord[] => {
        const senses = word.senses.flatMap(
            (sense) => checkSense(sense, difficulty, concepts) ?? [],
        );
        const english = entrySchema.shape.english.safeParse(dictionaryForm(word));
        if (!english.success || senses.length === 0) return [];
        return [{ english: english.data, kind: word.kind, senses }];
    });
    return mergeWords(drafts);
}

/** The same word may come twice in a reply, or once in each batch. */
function mergeWords(words: DraftWord[]): DraftWord[] {
    const merged = new Map<string, DraftWord>();
    for (const word of words) {
        const key = textKey(word.english);
        const senses = [...(merged.get(key)?.senses ?? []), ...word.senses];
        merged.set(key, { ...word, senses: senses.slice(0, MAX_SENSES_PER_WORD) });
    }
    return [...merged.values()];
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
    concepts: Aliases<Concept>,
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
        conceptIds: concepts.resolve(raw.concepts),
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

const findRepeated = (draft: DraftSense, same: Sense[]): Sense | undefined => {
    const keys = new Set(draft.content.translations.map(textKey));
    return same.find((sense) => sense.translations.some((text) => keys.has(textKey(text))));
};

function findNear(
    ctx: AiContext,
    userId: string,
    vector: Float32Array | undefined,
    same: Sense[],
): Sense | undefined {
    if (!vector || same.length === 0) return undefined;
    const byId = new Map(same.map((sense) => [sense.id, sense]));
    const match = nearestQuietly(ctx, userId, 'sense', vector, NEAREST_SENSES).find(
        ({ id, similarity }) => byId.has(id) && similarity >= SENSE_DUPLICATE_SIMILARITY,
    );
    return match && byId.get(match.id);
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

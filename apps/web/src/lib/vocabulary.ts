import {
    newId,
    type Changes,
    type Difficulty,
    type Entry,
    type PartOfSpeech,
    type Sense,
    type SenseDraft,
    type Topic,
} from '@lp/contracts';
import { normalizeAnswer, slugify, type Knowledge } from '@lp/engine';

/** What the learner edits. Lists are plain comma-separated text: faster to type than chips. */
export interface SenseForm {
    key: string;
    /** Null until it is stored. */
    id: string | null;
    partOfSpeech: PartOfSpeech | '';
    translations: string;
    definition: string;
    exampleEn: string;
    exampleEs: string;
    difficulty: Difficulty;
    source: Sense['source'];
    isIncluded: boolean;
}
export interface EntryForm {
    entryId: string | null;
    english: string;
    topics: string;
    senses: SenseForm[];
}
export interface SavePlan {
    outcome: 'created' | 'extended' | 'updated' | 'unchanged';
    entryId: string;
    changes: Partial<Changes>;
}

const MAX_TEXT = 500;
const MAX_TRANSLATIONS = 20;

export const blankSense = (key: string = newId()): SenseForm => ({
    key,
    id: null,
    partOfSpeech: '',
    translations: '',
    definition: '',
    exampleEn: '',
    exampleEs: '',
    difficulty: 'easy',
    source: 'manual',
    isIncluded: true,
});

export const blankForm = (topics = ''): EntryForm => ({
    entryId: null,
    english: '',
    topics,
    senses: [blankSense()],
});

export function splitList(text: string): string[] {
    const items = new Map<string, string>();
    for (const part of text.split(/[,;\n]/)) {
        const item = part.trim();
        const key = normalizeAnswer(item);
        if (key && !items.has(key)) items.set(key, item);
    }
    return [...items.values()].slice(0, MAX_TRANSLATIONS);
}

export function findEntry(english: string, k: Knowledge): Entry | undefined {
    const key = normalizeAnswer(english);
    return key ? k.entries.find((entry) => normalizeAnswer(entry.english) === key) : undefined;
}

export const sensesOf = (entryId: string, k: Knowledge): Sense[] =>
    k.senses.filter((sense) => sense.entryId === entryId);

export function entryToForm(entryId: string, k: Knowledge): EntryForm | null {
    const entry = k.entries.find((row) => row.id === entryId);
    if (!entry) return null;
    const senses = sensesOf(entryId, k);
    const topicIds = new Set(senses.flatMap((sense) => sense.topicIds));
    return {
        entryId,
        english: entry.english,
        topics: k.topics
            .filter((topic) => topicIds.has(topic.id))
            .map((topic) => topic.name)
            .join(', '),
        senses: senses.map((sense) => ({
            key: sense.id,
            id: sense.id,
            // The form leaves an unknown kind blank, as it was typed.
            partOfSpeech: sense.partOfSpeech === 'other' ? '' : sense.partOfSpeech,
            translations: sense.translations.join(', '),
            definition: sense.definition ?? '',
            exampleEn: sense.exampleEn ?? '',
            exampleEs: sense.exampleEs ?? '',
            difficulty: sense.difficulty,
            source: sense.source,
            isIncluded: true,
        })),
    };
}

/** Messages by field: `english`, `senses`, or `<sense key>.<field>`. */
export function validateForm(form: EntryForm, k: Knowledge): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!normalizeAnswer(form.english)) {
        errors['english'] = 'Escribe la palabra o frase en inglés.';
    } else if (form.entryId) {
        const other = findEntry(form.english, k);
        if (other && other.id !== form.entryId) {
            errors['english'] =
                `Ya tienes «${other.english}» en tu vocabulario. Añade el significado allí.`;
        }
    }
    const included = form.senses.filter((sense) => sense.isIncluded);
    if (included.length === 0) errors['senses'] = 'Elige al menos un significado para guardar.';
    for (const sense of included) {
        const translations = splitList(sense.translations);
        if (translations.length === 0) {
            errors[`${sense.key}.translations`] = 'Escribe al menos una traducción.';
        } else if (translations.some((item) => item.length > MAX_TEXT)) {
            errors[`${sense.key}.translations`] = 'Cada traducción admite hasta 500 caracteres.';
        }
    }
    return errors;
}

/** Turns a valid form into rows. Pure, so the rules against duplicates can be tested. */
export function planSave(form: EntryForm, k: Knowledge, now: number): SavePlan {
    const base = { createdAt: now, updatedAt: now, deletedAt: null };
    const english = form.english.trim().replace(/\s+/g, ' ');
    const isEditing = form.entryId !== null;
    const stored = isEditing
        ? k.entries.find((entry) => entry.id === form.entryId)
        : findEntry(english, k);
    const entryId = stored?.id ?? newId();
    const storedSenses = stored ? sensesOf(entryId, k) : [];

    const newTopics: Topic[] = [];
    const topicIds = splitList(form.topics).map((name) => {
        const slug = slugify(name) || name;
        const match = [...k.topics, ...newTopics].find((topic) => topic.slug === slug);
        if (match) return match.id;
        const topic: Topic = { ...base, id: newId(), slug, name };
        newTopics.push(topic);
        return topic.id;
    });
    const previousTopicIds = new Set(
        isEditing ? storedSenses.flatMap((sense) => sense.topicIds) : [],
    );
    const addedTopicIds = topicIds.filter((id) => !previousTopicIds.has(id));
    const updateTopics = (ids: string[]): string[] => [
        ...new Set([
            ...ids.filter((id) => !previousTopicIds.has(id) || topicIds.includes(id)),
            ...addedTopicIds,
        ]),
    ];

    const kept = new Set(form.senses.map((sense) => sense.id));
    const isRemoved = (sense: Sense) => isEditing && !kept.has(sense.id);
    const senses = new Map(
        storedSenses.map((sense) => [
            sense.id,
            isRemoved(sense) ? { ...sense, deletedAt: now } : sense,
        ]),
    );
    for (const input of form.senses) {
        if (!input.isIncluded) continue;
        const translations = splitList(input.translations);
        const typed = {
            // Optional: without one, it is a use whose kind is unknown.
            partOfSpeech: input.partOfSpeech || 'other',
            translations,
            definition: input.definition.trim() || null,
            exampleEn: input.exampleEn.trim() || null,
            exampleEs: input.exampleEs.trim() || null,
            difficulty: input.difficulty,
        };
        const own = input.id ? senses.get(input.id) : undefined;
        if (own) {
            senses.set(own.id, { ...own, ...typed, topicIds: updateTopics(own.topicIds) });
            continue;
        }
        const twin = [...senses.values()].find(
            (sense) =>
                sense.deletedAt === null &&
                sense.partOfSpeech === typed.partOfSpeech &&
                overlaps(sense.translations, translations),
        );
        if (twin) {
            senses.set(twin.id, {
                ...twin,
                translations: splitList([...twin.translations, ...translations].join('\n')),
                definition: twin.definition ?? typed.definition,
                exampleEn: twin.exampleEn ?? typed.exampleEn,
                exampleEs: twin.exampleEs ?? typed.exampleEs,
                topicIds: [...new Set([...twin.topicIds, ...topicIds])],
            });
            continue;
        }
        const id = newId();
        senses.set(id, {
            ...base,
            ...typed,
            id,
            entryId,
            topicIds,
            conceptIds: [],
            source: input.source,
        });
    }

    const changedSenses = [...senses.values()].filter((sense) => {
        const before = storedSenses.find((row) => row.id === sense.id);
        return !before || !isSame(before, sense);
    });
    const kind = english.includes(' ') ? 'phrase' : 'word';
    const entry: Entry = stored
        ? { ...stored, ...(isEditing && { english, kind }) }
        : { ...base, id: entryId, english, kind };
    const isEntryChanged = !stored || !isSame(stored, entry);

    const changes: Partial<Changes> = {
        ...(newTopics.length > 0 && { topics: newTopics }),
        ...(isEntryChanged && { entries: [entry] }),
        ...(changedSenses.length > 0 && { senses: changedSenses }),
    };
    const isUnchanged = Object.keys(changes).length === 0;
    return {
        outcome: isUnchanged
            ? 'unchanged'
            : isEditing
              ? 'updated'
              : stored
                ? 'extended'
                : 'created',
        entryId,
        changes,
    };
}

/** Drafts complete the senses already typed and add the others; typed text is never lost. */
export function mergeDrafts(typed: SenseForm[], drafts: SenseDraft[]): SenseForm[] {
    const senses = typed.filter((sense) => sense.id || splitList(sense.translations).length > 0);
    for (const draft of drafts) {
        const index = senses.findIndex(
            (sense) =>
                (!sense.partOfSpeech || sense.partOfSpeech === draft.partOfSpeech) &&
                overlaps(splitList(sense.translations), draft.translations),
        );
        const match = senses[index];
        if (!match) {
            senses.push({
                ...blankSense(),
                ...draftToForm(draft),
                translations: draft.translations.join(', '),
            });
            continue;
        }
        const filled = draftToForm(draft);
        senses[index] = {
            ...match,
            partOfSpeech: draft.partOfSpeech,
            translations: splitList([match.translations, ...draft.translations].join('\n')).join(
                ', ',
            ),
            definition: match.definition || filled.definition,
            exampleEn: match.exampleEn || filled.exampleEn,
            exampleEs: match.exampleEs || filled.exampleEs,
            difficulty: match.id ? match.difficulty : draft.difficulty,
        };
    }
    return senses;
}

const draftToForm = (draft: SenseDraft) => ({
    partOfSpeech: draft.partOfSpeech,
    definition: draft.definition ?? '',
    exampleEn: draft.exampleEn ?? '',
    exampleEs: draft.exampleEs ?? '',
    difficulty: draft.difficulty,
    source: 'ai' as const,
});

/** `undo` writes the same rows back; the store gives them a newer `updatedAt`. */
export function planDelete(
    entryId: string,
    k: Knowledge,
    now: number,
): { changes: Partial<Changes>; undo: Partial<Changes> } {
    const entries = k.entries.filter((entry) => entry.id === entryId);
    const senses = sensesOf(entryId, k);
    return {
        changes: {
            entries: entries.map((entry) => ({ ...entry, deletedAt: now })),
            senses: senses.map((sense) => ({ ...sense, deletedAt: now })),
        },
        undo: { entries, senses },
    };
}

function overlaps(a: string[], b: string[]): boolean {
    const known = new Set(a.map(normalizeAnswer));
    return b.some((item) => known.has(normalizeAnswer(item)));
}

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

import {
    newId,
    TABLES,
    type Changes,
    type Concept,
    type Difficulty,
    type Entry,
    type Exercise,
    type Lesson,
    type Sense,
    type TableName,
    type Topic,
} from '@lp/contracts';
import { slugify, textKey, type Knowledge } from '@lp/engine';
import type { CheckedExercise, CheckedImport, CheckedTopic, CheckedWord } from './check';
import type { Rejected } from './read';

const MAX_LESSON_ITEMS = 100;
const MAX_NEW_CONCEPTS = 30;
const MAX_TARGET = 20;
/** One exercise does not teach a point of the syllabus, however little was imported. */
const MIN_TARGET_EXERCISES = 3;
const LEVEL_NAMES: Record<Difficulty, string> = {
    easy: 'fácil',
    medium: 'intermedio',
    hard: 'difícil',
};

export interface WordsPlan {
    key: string;
    added: { english: string; translations: string[] }[];
    /** Words whose meanings the learner already had. */
    known: string[];
}
export interface LessonPlan {
    /** Null when it has nothing valid, so it cannot be chosen. */
    key: string | null;
    title: string;
    added: number;
    known: number;
    rejected: Rejected[];
}
export interface TopicPlan {
    key: string;
    /** As stored, when the topic already exists. */
    name: string | null;
    isNew: boolean;
    words: WordsPlan | null;
    lessons: LessonPlan[];
    rejected: Rejected[];
    notes: string[];
}
export interface ImportPlan {
    topics: TopicPlan[];
    /** One atomic write. Empty when everything was already stored or left out. */
    changes: Partial<Changes>;
    /** Rows of `changes` as they were before, for the ones that already existed. */
    previous: Partial<Changes>;
    /** Ready to start, in the order they were written. */
    lessons: { id: string; title: string }[];
    counts: { topics: number; words: number; senses: number; exercises: number; lessons: number };
}

type Linked = Sense | Exercise;
type Row = Changes[TableName][number];

/** Rows to write, over what is stored: later items of the same text see the earlier ones. */
class Workspace {
    readonly written = new Map<TableName, Map<string, Row>>(
        TABLES.map((table) => [table, new Map()]),
    );
    readonly previous = new Map<TableName, Row[]>(TABLES.map((table) => [table, []]));
    readonly entries: Map<string, Entry>;
    readonly senses: Map<string, Sense[]>;
    readonly exercises: Map<string, Exercise>;
    readonly topics: Topic[];
    readonly base: { createdAt: number; updatedAt: number; deletedAt: null };

    constructor(
        readonly k: Knowledge,
        readonly source: Sense['source'],
        now: number,
    ) {
        this.base = { createdAt: now, updatedAt: now, deletedAt: null };
        this.topics = [...k.topics];
        this.entries = new Map(k.entries.map((entry) => [textKey(entry.english), entry]));
        this.senses = Map.groupBy(k.senses, (sense) => sense.entryId);
        this.exercises = new Map(
            k.exercises.flatMap((exercise) => identities(exercise).map((key) => [key, exercise])),
        );
    }

    put(table: TableName, row: Row) {
        this.written.get(table)!.set(row.id, row);
    }

    /** The current version of a stored row, which an earlier item may have linked already. */
    current<T extends Linked>(table: 'senses' | 'exercises', row: T): T {
        return (this.written.get(table)!.get(row.id) as T | undefined) ?? row;
    }

    /** Adds the topic and concepts to a row the learner already had; its content stays. */
    link(
        table: 'senses' | 'exercises',
        stored: Linked,
        topicId: string | null,
        concepts: string[],
    ) {
        const row = this.current(table, stored);
        const topicIds = union(row.topicIds, topicId ? [topicId] : []);
        const conceptIds = union(row.conceptIds, concepts);
        const isSame =
            topicIds.length === row.topicIds.length && conceptIds.length === row.conceptIds.length;
        if (isSame) return;
        if (!this.written.get(table)!.has(row.id)) this.previous.get(table)!.push(row);
        this.put(table, { ...row, topicIds, conceptIds });
    }
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];

/** A prompt alone is not an identity: "Elige la forma correcta" has many different answers. */
const identities = ({ prompt, answers }: Pick<Exercise, 'prompt' | 'answers'>): string[] =>
    answers.map((answer) => `${textKey(prompt)}|${textKey(answer)}`);

/** Finds the concepts of a topic by label and creates the ones it lacks. */
class Syllabus {
    private readonly ids = new Map<string, string>();
    private readonly created: Concept[] = [];
    private readonly uses = new Map<string, { words: number; exercises: number }>();

    constructor(
        private readonly work: Workspace,
        private readonly topicId: string | null,
        checked: CheckedTopic,
    ) {
        for (const concept of work.k.concepts) {
            if (concept.topicId === topicId) this.ids.set(textKey(concept.label), concept.id);
        }
        for (const { label, difficulty } of checked.concepts) this.find(label, difficulty);
    }

    private find(label: string, difficulty: Difficulty): string | null {
        const key = textKey(label);
        const known = this.ids.get(key);
        if (known || !this.topicId || this.created.length >= MAX_NEW_CONCEPTS) return known ?? null;
        const concept: Concept = {
            ...this.work.base,
            id: newId(),
            topicId: this.topicId,
            label: label.trim().slice(0, 120),
            difficulty,
            targetWords: 0,
            targetExercises: 0,
        };
        this.created.push(concept);
        this.ids.set(key, concept.id);
        return concept.id;
    }

    /** Ids of the labels an item names; one it did not declare takes the level of the item. */
    resolve(labels: string[], difficulty: Difficulty, kind: 'words' | 'exercises'): string[] {
        const ids = union(
            [],
            labels.flatMap((label) => this.find(label, difficulty) ?? []),
        );
        for (const id of ids) {
            const uses = this.uses.get(id) ?? { words: 0, exercises: 0 };
            uses[kind]++;
            this.uses.set(id, uses);
        }
        return ids;
    }

    /**
     * Coverage compares what exists with these targets. A new concept asks for the words that
     * came with it, and for a few exercises even when fewer came, or none of anything.
     */
    write() {
        for (const concept of this.created) {
            const { words, exercises } = this.uses.get(concept.id) ?? { words: 0, exercises: 0 };
            const needsExercises = exercises > 0 || words === 0;
            this.work.put('concepts', {
                ...concept,
                targetWords: Math.min(MAX_TARGET, words),
                targetExercises: needsExercises
                    ? Math.min(MAX_TARGET, Math.max(MIN_TARGET_EXERCISES, exercises))
                    : 0,
            });
        }
    }
}

/** A topic left out is not remembered, so a later one with the same name still creates it. */
function findTopic(
    work: Workspace,
    name: string,
    isIncluded: boolean,
): { topic: Topic; isNew: boolean } {
    const slug = slugify(name) || name;
    const stored =
        work.topics.find((topic) => topic.slug === slug) ??
        work.topics.find((topic) => slugify(topic.name) === slug);
    if (stored) return { topic: stored, isNew: work.written.get('topics')!.has(stored.id) };
    const topic: Topic = { ...work.base, id: newId(), slug, name };
    if (isIncluded) {
        work.topics.push(topic);
        work.put('topics', topic);
    }
    return { topic, isNew: true };
}

function addWord(
    work: Workspace,
    syllabus: Syllabus,
    topicId: string | null,
    word: CheckedWord,
): boolean {
    const key = textKey(word.english);
    const stored = work.entries.get(key);
    const entry: Entry = stored ?? {
        ...work.base,
        id: newId(),
        english: word.english,
        kind: word.kind,
    };
    const siblings = work.senses.get(entry.id) ?? [];
    let hasNew = false;
    for (const draft of word.senses) {
        const conceptIds = syllabus.resolve(word.concepts, draft.difficulty, 'words');
        const keys = new Set(draft.translations.map(textKey));
        const twin = siblings.find(
            (sense) =>
                sense.partOfSpeech === draft.partOfSpeech &&
                sense.translations.some((text) => keys.has(textKey(text))),
        );
        if (twin) {
            work.link('senses', twin, topicId, conceptIds);
            continue;
        }
        const sense: Sense = {
            ...work.base,
            ...draft,
            id: newId(),
            entryId: entry.id,
            topicIds: topicId ? [topicId] : [],
            conceptIds,
            source: work.source,
        };
        siblings.push(sense);
        work.put('senses', sense);
        hasNew = true;
    }
    if (!hasNew) return false;
    work.senses.set(entry.id, siblings);
    if (!stored) {
        work.entries.set(key, entry);
        work.put('entries', entry);
    }
    return true;
}

function addExercise(
    work: Workspace,
    syllabus: Syllabus,
    topicId: string,
    difficulty: Difficulty,
    { content, concepts, isVariation }: CheckedExercise,
): { id: string; isNew: boolean } {
    const conceptIds = syllabus.resolve(concepts, difficulty, 'exercises');
    const keys = identities(content);
    const stored = keys.map((key) => work.exercises.get(key)).find((row) => row !== undefined);
    if (stored) {
        work.link('exercises', stored, topicId, conceptIds);
        return { id: stored.id, isNew: false };
    }
    const exercise: Exercise = {
        ...work.base,
        ...content,
        id: newId(),
        difficulty,
        topicIds: [topicId],
        conceptIds,
        senseIds: [],
        isVariation,
        source: work.source,
    };
    for (const key of keys) work.exercises.set(key, exercise);
    work.put('exercises', exercise);
    return { id: exercise.id, isNew: true };
}

/** A lesson holds at most 100 items, so a longer one becomes several. */
function lessonRows(work: Workspace, topicId: string, title: string, itemIds: string[]): Lesson[] {
    const count = Math.ceil(itemIds.length / MAX_LESSON_ITEMS);
    return Array.from({ length: count }, (_, part) => ({
        ...work.base,
        id: newId(),
        title: count === 1 ? title : `${title} (${part + 1} de ${count})`,
        mode: 'topic',
        topicId,
        items: itemIds
            .slice(part * MAX_LESSON_ITEMS, (part + 1) * MAX_LESSON_ITEMS)
            .map((itemId) => ({ itemType: 'exercise', itemId, direction: 'none' })),
        completedAt: null,
    }));
}

function planTopic(
    work: Workspace,
    checked: CheckedTopic,
    key: string,
    skipped: ReadonlySet<string>,
): TopicPlan {
    const hasContent =
        checked.words.length > 0 || checked.lessons.some((lesson) => lesson.exercises.length > 0);
    const isIncluded = !skipped.has(key);
    const found =
        checked.name && (hasContent || checked.concepts.length > 0)
            ? findTopic(work, checked.name, isIncluded)
            : null;
    const topicId = found?.topic.id ?? null;
    const plan: TopicPlan = {
        key,
        name: found?.topic.name ?? checked.name,
        isNew: found?.isNew ?? false,
        words: null,
        lessons: [],
        rejected: checked.rejected,
        notes: [...checked.notes],
    };
    const syllabus = new Syllabus(work, isIncluded ? topicId : null, checked);

    if (checked.words.length > 0) {
        const words: WordsPlan = { key: `${key}:words`, added: [], known: [] };
        plan.words = words;
        const isChosen = isIncluded && !skipped.has(words.key);
        for (const word of isChosen ? checked.words : []) {
            if (!addWord(work, syllabus, topicId, word)) words.known.push(word.english);
            else {
                const translations = word.senses.map((sense) => sense.translations[0]!);
                words.added.push({ english: word.english, translations });
            }
        }
    }

    const hasLessons = checked.lessons.length > 0;
    if (hasLessons && !topicId) {
        plan.notes.push(
            'Las lecciones necesitan un tema: escribe uno en «Tema» y vuelve a revisar.',
        );
    }
    checked.lessons.forEach((lesson, index) => {
        const level = LEVEL_NAMES[lesson.difficulty];
        const title = lesson.title ?? `${plan.name ?? 'Lección'} (${level})`;
        const canImport = topicId !== null && lesson.exercises.length > 0;
        const lessonKey = canImport ? `${key}:lesson:${index}` : null;
        const report: LessonPlan = {
            key: lessonKey,
            title,
            added: 0,
            known: 0,
            rejected: lesson.rejected,
        };
        plan.lessons.push(report);
        if (!topicId || !lessonKey || !isIncluded || skipped.has(lessonKey)) return;
        const itemIds: string[] = [];
        for (const exercise of lesson.exercises) {
            const { id, isNew } = addExercise(work, syllabus, topicId, lesson.difficulty, exercise);
            if (isNew) report.added++;
            else report.known++;
            if (!itemIds.includes(id)) itemIds.push(id);
        }
        // A lesson made only of exercises the learner already has is one they already have.
        if (report.added === 0) return;
        for (const row of lessonRows(work, topicId, title, itemIds)) work.put('lessons', row);
    });

    syllabus.write();
    return plan;
}

/**
 * Turns checked content into rows, skipping what the learner already has. `skipped` holds the
 * keys of the topics, word lists and lessons left out; their reports come back empty.
 */
export function planImport(
    checked: CheckedImport,
    k: Knowledge,
    skipped: ReadonlySet<string>,
    now: number,
): ImportPlan {
    const work = new Workspace(k, checked.source, now);
    const topics = checked.topics.map((topic, index) =>
        planTopic(work, topic, `topic:${index}`, skipped),
    );
    const rowsOf = <T extends TableName>(table: T) =>
        [...work.written.get(table)!.values()] as Changes[T];
    const wasStored = new Map(
        TABLES.map((table) => [table, new Set(work.previous.get(table)!.map((row) => row.id))]),
    );
    const created = <T extends TableName>(table: T) =>
        rowsOf(table).filter((row) => !wasStored.get(table)!.has(row.id));
    const pick = (source: (table: TableName) => Row[]): Partial<Changes> =>
        Object.fromEntries(
            TABLES.map((table) => [table, source(table)]).filter(([, rows]) => rows!.length > 0),
        );
    return {
        topics,
        changes: pick(rowsOf),
        previous: pick((table) => work.previous.get(table)!),
        lessons: rowsOf('lessons').map(({ id, title }) => ({ id, title })),
        counts: {
            topics: rowsOf('topics').length,
            words: rowsOf('entries').length,
            senses: created('senses').length,
            exercises: created('exercises').length,
            lessons: rowsOf('lessons').length,
        },
    };
}

/** Deletes what the import created and puts back what it changed. */
export function undoImport(plan: ImportPlan, now: number): Partial<Changes> {
    const undo: Record<string, Row[]> = {};
    for (const table of TABLES) {
        const before = new Map((plan.previous[table] ?? []).map((row) => [row.id, row]));
        const rows = (plan.changes[table] ?? []).map(
            (row) => before.get(row.id) ?? { ...row, deletedAt: now },
        );
        if (rows.length > 0) undo[table] = rows;
    }
    return undo as Partial<Changes>;
}

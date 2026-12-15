import type { Changes, Concept, GenerateRequest, Topic } from '@lp/contracts';
import { computeCoverage } from '@lp/engine';
import type { AiContext } from './context';
import { AiError } from './errors';

export interface GenerationJob {
    ctx: AiContext;
    userId: string;
    request: GenerateRequest;
    signal: AbortSignal;
    /** Texts a previous attempt repeated, to exclude explicitly. */
    rejected: string[];
}

export interface GenerationOutcome {
    /** Rows already stored; null when everything repeated rows already linked to the topic. */
    changes: Changes | null;
    /** There is new content, or linking known rows was all the targeted concepts needed. */
    isComplete: boolean;
    duplicates: string[];
}

export function requireTopic(k: Changes, topicId: string): Topic {
    const topic = k.topics.find((row) => row.id === topicId);
    if (!topic) throw new AiError('not_found', 404, 'El tema no existe o fue eliminado.');
    return topic;
}

/** Concepts of the level that still miss content, or all of them once it is covered. */
export function focusConcepts(
    { topicId, kind, difficulty }: GenerateRequest,
    k: Changes,
): Concept[] {
    const level = computeCoverage(topicId, kind, k).levels.find(
        (candidate) => candidate.difficulty === difficulty,
    );
    const missing = new Set(level?.missingConceptIds);
    const ofTopic = k.concepts.filter((concept) => concept.topicId === topicId);
    const ofLevel = ofTopic.filter((concept) => concept.difficulty === difficulty);
    return (
        [
            ofLevel.filter((concept) => missing.has(concept.id)),
            ofLevel.filter((c) => (kind === 'words' ? c.targetWords : c.targetExercises) > 0),
            ofLevel,
        ].find((concepts) => concepts.length > 0) ?? ofTopic
    );
}

/** Whether the level no longer misses content for any of the targeted concepts. */
export function areCovered(
    concepts: Concept[],
    { topicId, kind }: GenerateRequest,
    k: Changes,
): boolean {
    const missing = new Set(
        computeCoverage(topicId, kind, k).levels.flatMap((level) => level.missingConceptIds),
    );
    return !concepts.some((concept) => missing.has(concept.id));
}

/** Short names for rows: cheaper than ids for the model, and it cannot invent a valid id. */
export class Aliases<T extends { id: string }> {
    private readonly ids = new Map<string, string>();

    constructor(
        prefix: string,
        readonly rows: T[],
    ) {
        rows.forEach((row, index) => this.ids.set(`${prefix}${index + 1}`, row.id));
    }

    describe<D>(describe: (row: T) => D): (D & { alias: string })[] {
        const aliases = [...this.ids.keys()];
        return this.rows.map((row, index) => ({ alias: aliases[index]!, ...describe(row) }));
    }

    /** Ids of the known aliases. */
    resolve(aliases: string[]): string[] {
        return [...new Set(aliases.flatMap((alias) => this.ids.get(alias.trim()) ?? []))];
    }
}

/** The ids whose row was not deleted while the model was writing, in the order of the rows. */
export const stillIn = (live: { id: string }[], ids: string[]): string[] =>
    live.filter((row) => ids.includes(row.id)).map((row) => row.id);

import type { Changes } from '@lp/contracts';

/** Single local user until login exists. Every store call is already scoped by user. */
export const LOCAL_USER_ID = 'local';

export interface KnowledgeStore {
    /** Every live (non-deleted) row of the user. */
    snapshot(userId: string): Changes;
    /** Writes server-created rows atomically; they reach other clients through sync. */
    apply(userId: string, changes: Changes): void;
}

export type EmbeddableType = 'topic' | 'sense' | 'exercise';

export interface VectorIndex {
    /** Whether the stored vectors come from this model; those of another are not comparable. */
    isFrom(model: string): boolean;
    /** Nearest live rows by cosine similarity (1 = identical), best first. */
    nearest(
        userId: string,
        type: EmbeddableType,
        vector: Float32Array,
        limit: number,
    ): { id: string; similarity: number }[];
}

export interface Embedder {
    /** Changing model invalidates stored vectors. */
    readonly model: string;
    /** Same order as the input. Throws AiError. */
    embed(texts: string[]): Promise<Float32Array[]>;
}

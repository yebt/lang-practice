import type { Embedder, KnowledgeStore, VectorIndex } from '../ports';
import type { Complete } from './completion';

/** What every use case needs; built once per configuration and action. */
export interface AiContext {
    complete: Complete;
    embedder: Embedder | null;
    store: KnowledgeStore;
    vectors: VectorIndex;
    now: () => number;
    random: () => number;
}

/** Sync fields of a row created at `now`. */
export const rowFields = (id: string, now: number) => ({
    id,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
});

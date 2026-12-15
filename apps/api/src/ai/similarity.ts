import type { EmbeddableType } from '../ports';
import type { AiContext } from './context';

/** High on purpose: "present simple" and "past simple" are close but are different topics. */
export const TOPIC_MATCH_SIMILARITY = 0.88;
/** "She is here" and "Is she here?" are very close and both worth practising. */
export const EXERCISE_DUPLICATE_SIMILARITY = 0.97;
/** Compared only between senses of the same word and part of speech. */
export const SENSE_DUPLICATE_SIMILARITY = 0.92;

type EmbeddingDeps = Pick<AiContext, 'embedder'>;

/** Vectors only refine matching, so any failure means "not available" rather than an error. */
export async function embedQuietly(
    { embedder }: EmbeddingDeps,
    texts: string[],
): Promise<Float32Array[] | null> {
    if (!embedder || texts.length === 0) return null;
    try {
        return await embedder.embed(texts);
    } catch {
        return null;
    }
}

/** Finds nothing while the index is being rebuilt for another model. */
export function nearestQuietly(
    { vectors, embedder }: Pick<AiContext, 'vectors' | 'embedder'>,
    userId: string,
    type: EmbeddableType,
    vector: Float32Array,
    limit: number,
): { id: string; similarity: number }[] {
    try {
        if (!embedder || !vectors.isFrom(embedder.model)) return [];
        return vectors.nearest(userId, type, vector, limit);
    } catch {
        return [];
    }
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i]! * b[i]!;
        normA += a[i]! ** 2;
        normB += b[i]! ** 2;
    }
    return dot / (Math.sqrt(normA * normB) || 1);
}

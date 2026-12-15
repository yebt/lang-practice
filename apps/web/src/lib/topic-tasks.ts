import type { Difficulty, GenerationKind } from '@lp/contracts';
import { api } from './api';
import { connection } from './state/connection.svelte';

const ITEMS_PER_REQUEST = 10;

/** Finds or creates the topic with its syllabus, and stores what the server added. */
export async function resolveTopic(query: string, kind: GenerationKind, signal: AbortSignal) {
    await connection.syncNow();
    const response = await api.resolveTopic({ query, kind }, signal);
    await connection.merge(response.changes);
    return response;
}

export async function generateContent(
    topicId: string,
    kind: GenerationKind,
    difficulty: Difficulty,
    signal: AbortSignal,
) {
    await connection.syncNow();
    const request = { topicId, kind, difficulty, count: ITEMS_PER_REQUEST };
    const response = await api.generate(request, signal);
    await connection.merge(response.changes);
    return response;
}

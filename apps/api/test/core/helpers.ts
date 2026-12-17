import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
    Changes,
    Concept,
    Edge,
    Entry,
    Exercise,
    Review,
    Sense,
    SyncRequest,
    SyncResponse,
    Topic,
} from '@lp/contracts';
import { emptyChanges } from '@lp/contracts';
import { Hono } from 'hono';
import { type AppDeps, createApp } from '../../src/app';
import { openDatabase } from '../../src/db/database';
import { RowStore } from '../../src/db/row-store';
import { SqliteVectorIndex } from '../../src/vectors/vector-index';

const base = (id: string, updatedAt = 1) => ({ id, createdAt: 1, updatedAt, deletedAt: null });

export const topic = (id: string, over: Partial<Topic> = {}): Topic => ({
    ...base(id),
    slug: id,
    name: `Topic ${id}`,
    ...over,
});
export const concept = (id: string, topicId: string, over: Partial<Concept> = {}): Concept => ({
    ...base(id),
    topicId,
    label: `Concept ${id}`,
    difficulty: 'easy',
    targetWords: 1,
    targetExercises: 1,
    ...over,
});
export const entry = (id: string, over: Partial<Entry> = {}): Entry => ({
    ...base(id),
    english: id,
    kind: 'word',
    ...over,
});
export const sense = (id: string, entryId: string, over: Partial<Sense> = {}): Sense => ({
    ...base(id),
    entryId,
    partOfSpeech: 'noun',
    translations: [`es-${id}`],
    definition: null,
    exampleEn: null,
    exampleEs: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    source: 'manual',
    ...over,
});
export const exercise = (id: string, over: Partial<Exercise> = {}): Exercise => ({
    ...base(id),
    type: 'fill_blank',
    prompt: `Prompt ${id} ___`,
    hint: null,
    answers: ['answer'],
    options: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    senseIds: [],
    isVariation: false,
    source: 'ai',
    ...over,
});
export const edge = (
    id: string,
    from: [Edge['fromType'], string],
    to: [Edge['toType'], string],
    over: Partial<Edge> = {},
): Edge => ({
    ...base(id),
    fromType: from[0],
    fromId: from[1],
    toType: to[0],
    toId: to[1],
    relation: 'synonym',
    ...over,
});
export const review = (id: string, over: Partial<Review> = {}): Review => ({
    ...base(id),
    itemType: 'sense',
    itemId: 's1',
    direction: 'en_es',
    lessonId: null,
    prompt: 'call',
    answer: 'llamar',
    expected: ['llamar'],
    verdict: 'correct',
    isOverridden: false,
    responseMs: 1,
    reviewedAt: 1,
    ...over,
});

export const changes = (over: Partial<Changes>): Changes => ({ ...emptyChanges(), ...over });

export function createStore() {
    const db = openDatabase(':memory:');
    const vectors = new SqliteVectorIndex(db);
    const store = new RowStore(db, { vectors });
    return { db, vectors, store };
}

export function createTestApp(over: Partial<AppDeps> = {}) {
    const { db, vectors, store } = createStore();
    const app = createApp({
        db,
        store,
        vectors,
        ai: { status: () => ({ isAiEnabled: false, model: null }), routes: () => new Hono() },
        settings: new Hono(),
        queue: new Hono(),
        host: '127.0.0.1',
        allowedOrigins: ['http://localhost:5173'],
        webRoot: '/nonexistent',
        ...over,
    });
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
        app.request(path, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...headers },
            body: typeof body === 'string' ? body : JSON.stringify(body),
        });
    const sync = async (request: Partial<SyncRequest> = {}): Promise<SyncResponse> => {
        const response = await post('/api/sync', {
            serverId: null,
            cursor: 0,
            changes: emptyChanges(),
            ...request,
        });
        if (response.status !== 200) throw new Error(await response.text());
        return (await response.json()) as SyncResponse;
    };
    return { db, vectors, store, app, post, sync };
}

export function withTempDir<T>(run: (dir: string) => T): T {
    const dir = mkdtempSync(join(tmpdir(), 'lp-api-'));
    const clean = () => rmSync(dir, { recursive: true, force: true });
    let result: T;
    try {
        result = run(dir);
    } catch (error) {
        clean();
        throw error;
    }
    if (result instanceof Promise) return result.finally(clean) as T;
    clean();
    return result;
}

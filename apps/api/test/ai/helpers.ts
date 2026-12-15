import { AI_ACTIONS, changesSchema, emptyChanges, TABLES } from '@lp/contracts';
import type {
    AiAction,
    Changes,
    Concept,
    Entry,
    Exercise,
    Review,
    Sense,
    Topic,
} from '@lp/contracts';
import { Hono } from 'hono';
import { type AiSettings, createAi } from '../../src/ai';
import { AiError } from '../../src/ai/errors';
import type { EmbeddableType, KnowledgeStore, VectorIndex } from '../../src/ports';

export const NOW = 1_800_000_000_000;
const sync = { createdAt: 1, updatedAt: 1, deletedAt: null };

export const topic = (id: string, name: string, slug: string): Topic => ({
    ...sync,
    id,
    name,
    slug,
});
export const concept = (id: string, topicId: string, over: Partial<Concept> = {}): Concept => ({
    ...sync,
    id,
    topicId,
    label: `Concepto ${id}`,
    difficulty: 'easy',
    targetWords: 2,
    targetExercises: 2,
    ...over,
});
export const entry = (id: string, english: string): Entry => ({
    ...sync,
    id,
    english,
    kind: 'word',
});
export const sense = (id: string, entryId: string, over: Partial<Sense> = {}): Sense => ({
    ...sync,
    id,
    entryId,
    partOfSpeech: 'noun',
    translations: ['cosa'],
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
    ...sync,
    id,
    type: 'translate_to_en',
    prompt: 'Ella es doctora.',
    hint: null,
    answers: ['She is a doctor.'],
    options: null,
    difficulty: 'easy',
    topicIds: [],
    conceptIds: [],
    senseIds: [],
    isVariation: false,
    source: 'ai',
    ...over,
});
export const review = (id: string, over: Partial<Review> = {}): Review => ({
    ...sync,
    id,
    itemType: 'exercise',
    itemId: 'x1',
    direction: 'none',
    lessonId: null,
    prompt: 'Ella es doctora.',
    answer: 'She are a doctor',
    expected: ['She is a doctor.'],
    verdict: 'wrong',
    isOverridden: false,
    responseMs: 1000,
    reviewedAt: 2,
    ...over,
});

export class FakeStore implements KnowledgeStore {
    applied: Changes[] = [];
    private rows: Changes;

    constructor(seed: Partial<Changes> = {}) {
        this.rows = { ...emptyChanges(), ...structuredClone(seed) };
    }

    snapshot(): Changes {
        return structuredClone(this.rows);
    }

    apply(_userId: string, changes: Changes): void {
        // Parsing here makes every test also check the rows against the contract.
        const parsed = changesSchema.parse(changes);
        this.applied.push(parsed);
        for (const table of TABLES) {
            const rows = this.rows[table] as { id: string }[];
            for (const row of parsed[table]) {
                const index = rows.findIndex((r) => r.id === row.id);
                if (index >= 0) rows[index] = row;
                else rows.push(row);
            }
        }
    }
}

export class FakeVectors implements VectorIndex {
    constructor(
        private readonly rows: { type: EmbeddableType; id: string; vector: number[] }[],
        private readonly model = 'test/embedding',
    ) {}

    isFrom(model: string) {
        return model === this.model;
    }

    nearest(_userId: string, type: EmbeddableType, vector: Float32Array, limit: number) {
        return this.rows
            .filter((row) => row.type === type)
            .map((row) => ({ id: row.id, similarity: cosine(row.vector, [...vector]) }))
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, limit);
    }
}

function cosine(a: number[], b: number[]): number {
    const dot = a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);
    return dot / (Math.hypot(...a) * Math.hypot(...b));
}

export interface Call {
    url: string;
    headers: Headers;
    body: any;
    signal: AbortSignal | null;
}
export type Reply = Response | Error | ((call: Call) => Response | Promise<Response>);

export const chat = (content: unknown, finishReason = 'stop'): Response =>
    Response.json({
        choices: [
            {
                finish_reason: finishReason,
                message: {
                    content: typeof content === 'string' ? content : JSON.stringify(content),
                },
            },
        ],
    });

/** Chat replies are consumed in order; embeddings fail unless `embed` is given. */
export function fakeFetch(replies: Reply[], embed?: (text: string) => number[]) {
    const chats: Call[] = [];
    const embeddings: Call[] = [];
    const queue = [...replies];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const call: Call = {
            url: String(input),
            headers: new Headers(init?.headers),
            body: JSON.parse(String(init?.body)),
            signal: init?.signal ?? null,
        };
        if (call.url.endsWith('/embeddings')) {
            embeddings.push(call);
            if (!embed) return Response.json({ error: { message: 'no' } }, { status: 400 });
            const data = (call.body.input as string[]).map((text, index) => ({
                index,
                embedding: embed(text),
            }));
            return Response.json({ data: data.reverse() });
        }
        chats.push(call);
        const reply = queue.shift();
        if (!reply) throw new Error('unexpected chat call');
        if (reply instanceof Error) throw reply;
        return typeof reply === 'function' ? reply(call) : reply;
    }) as typeof globalThis.fetch;
    return { fetch, chats, embeddings };
}

export const userMessage = (call: Call): string =>
    call.body.messages.findLast((m: { role: string }) => m.role === 'user').content;
export const firstUserMessage = (call: Call): string => call.body.messages[1].content;

export interface HarnessOptions {
    replies?: Reply[];
    seed?: Partial<Changes>;
    embed?: (text: string) => number[];
    vectors?: { type: EmbeddableType; id: string; vector: number[] }[];
    apiKey?: string | null;
    /** The model the stored vectors come from. */
    indexedModel?: string;
    signal?: AbortSignal;
}

export const aiSettings = (
    over: {
        apiKey?: string | null | undefined;
        defaultModel?: string;
        embeddingModel?: string;
        actionModels?: Partial<Record<AiAction, string>>;
    } = {},
): AiSettings => ({
    apiKey: over.apiKey === undefined ? 'sk-secret' : over.apiKey,
    models: {
        defaultModel: over.defaultModel ?? 'test/model',
        embeddingModel: over.embeddingModel ?? 'test/embedding',
        actionModels: {
            ...(Object.fromEntries(AI_ACTIONS.map((action) => [action, null])) as Record<
                AiAction,
                null
            >),
            ...over.actionModels,
        },
    },
});

/** The AI routes mounted the way the core mounts them. */
export function harness(options: HarnessOptions = {}) {
    const fake = fakeFetch(options.replies ?? [], options.embed);
    const store = new FakeStore(options.seed);
    let settings = aiSettings({ apiKey: options.apiKey });
    const lines: string[] = [];
    const ai = createAi({
        settings: () => settings,
        fetch: fake.fetch,
        log: (line) => void lines.push(line),
    });
    const configure = (next: AiSettings) => void (settings = next);
    const app = new Hono<{ Variables: { userId: string } }>();
    app.use('*', async (c, next) => {
        c.set('userId', 'local');
        await next();
    });
    app.route(
        '/api/ai',
        ai.routes({
            store,
            vectors: new FakeVectors(options.vectors ?? [], options.indexedModel),
            now: () => NOW,
        }),
    );
    app.onError((error, c) =>
        error instanceof AiError
            ? c.json({ error: { code: error.code, message: error.message } }, error.status)
            : c.json({ error: { code: 'internal', message: String(error) } }, 500),
    );
    const post = async (path: string, body: unknown) => {
        const response = await app.request(`/api/ai${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: typeof body === 'string' ? body : JSON.stringify(body),
            signal: options.signal ?? null,
        });
        return { status: response.status, body: (await response.json()) as any };
    };
    return { ...fake, ai, store, lines, post, configure };
}

/** What the model was given, as parsed from the delimited data block. */
export const dataOf = (call: Call): any =>
    JSON.parse(/<data>\n(.*)\n<\/data>/s.exec(firstUserMessage(call))![1]!);

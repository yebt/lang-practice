import type { AiAction, ModelSettings } from '@lp/contracts';
import type { Embedder, KnowledgeStore, VectorIndex } from '../ports';
import { createCompleter } from './completion';
import type { AiContext } from './context';
import { createEmbedder } from './embedder';
import { createExplainer } from './explain';
import { createTransport, type Transport } from './openrouter';
import { createTopicResolver } from './topics';

const CALL_TIMEOUT_MS = 90_000;

export interface AiSettings {
    readonly apiKey: string | null;
    readonly models: Pick<ModelSettings, 'defaultModel' | 'actionModels' | 'embeddingModel'>;
}

export interface AiDeps {
    store: KnowledgeStore;
    vectors: VectorIndex;
    now?: () => number;
}

export type AiServices = ReturnType<typeof createServices>;

/**
 * Everything bound to one configuration. Executions are shared between requests only inside the
 * same services, so none joins one that uses replaced settings.
 */
export function createServices(settings: AiSettings, deps: AiDeps, send: typeof fetch) {
    const { store, vectors, now = Date.now } = deps;
    const transport = transportFor(settings, send);
    const embedder = embedderFor(settings, send, transport);
    const { defaultModel, actionModels } = settings.models;
    const contextFor = (action: AiAction): AiContext => ({
        complete: createCompleter(transport, actionModels[action] ?? defaultModel),
        embedder,
        store,
        vectors,
        now,
        random: Math.random,
    });
    return {
        contextFor,
        resolveTopic: createTopicResolver(contextFor('topics')),
        explain: createExplainer(contextFor('explain')),
    };
}

const transportFor = ({ apiKey }: AiSettings, send: typeof fetch): Transport =>
    createTransport({ apiKey, fetch: send, timeoutMs: CALL_TIMEOUT_MS });

export const embedderFor = (
    settings: AiSettings,
    send: typeof fetch,
    transport = transportFor(settings, send),
): Embedder | null =>
    settings.apiKey ? createEmbedder(transport, settings.models.embeddingModel) : null;

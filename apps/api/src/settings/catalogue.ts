import { type ModelOption, modelOptionSchema, type ModelSearchRequest } from '@lp/contracts';
import { z } from 'zod';
import { AiError } from '../ai/errors';
import { getJson } from '../ai/openrouter';
import {
    chooseReasoning,
    modelReasoningSchema,
    type ReasoningFor,
    type ReasoningRequest,
} from '../ai/reasoning';
import { createSingleFlight } from '../ai/single-flight';

type Kind = ModelSearchRequest['kind'];

const PATHS = { chat: '/models', embedding: '/embeddings/models' } as const;
const MAX_AGE_MS = 60 * 60_000;
/** With OpenRouter down, searches use the stale copy instead of waiting for it every time. */
const STALE_RETRY_MS = 60_000;
const MAX_RESULTS = 30;

const listSchema = z.object({ data: z.array(z.unknown()) });
const modelSchema = z.object({
    id: z.string(),
    name: z.string(),
    created: z.number().catch(0),
    context_length: z.number().nullish().catch(null),
    pricing: z
        .object({ prompt: z.string().optional(), completion: z.string().optional() })
        .catch({}),
    supported_parameters: z.array(z.string()).catch([]),
    reasoning: modelReasoningSchema,
});

interface Listed {
    option: ModelOption;
    reasoning: ReasoningRequest | null;
    created: number;
    /** Lowercase id and name. */
    text: string;
    /** What a query may start with: the full id and name, and both without the provider. */
    starts: string[];
}

interface CatalogueOptions {
    fetch: typeof fetch;
    now?: () => number;
}

export interface Catalogue {
    search(kind: Kind, query: string): Promise<ModelOption[]>;
    /** Null for a model that is not listed. Never waits for a list when there is an old copy. */
    reasoningFor: ReasoningFor;
}

/** OpenRouter's public model lists, which need no key. */
export function createCatalogue({ fetch, now = Date.now }: CatalogueOptions): Catalogue {
    const copies = new Map<Kind, { models: Listed[]; expiresAt: number }>();
    const share = createSingleFlight<Listed[]>();

    async function refresh(kind: Kind): Promise<Listed[]> {
        const stale = copies.get(kind);
        try {
            const models = parseList(kind, await getJson({ fetch, apiKey: null }, PATHS[kind]));
            copies.set(kind, { models, expiresAt: now() + MAX_AGE_MS });
            return models;
        } catch (error) {
            if (!stale) throw error instanceof AiError ? unavailable() : error;
            stale.expiresAt = now() + STALE_RETRY_MS;
            return stale.models;
        }
    }

    async function list(kind: Kind): Promise<Listed[]> {
        const copy = copies.get(kind);
        const isFresh = copy && now() < copy.expiresAt;
        return isFresh ? copy.models : share(kind, () => refresh(kind));
    }

    return {
        async reasoningFor(model) {
            const copy = copies.get('chat');
            const renewed = list('chat');
            // With a copy it cannot fail, so nothing is left unhandled.
            const models = copy?.models ?? (await renewed);
            return models.find(({ option }) => option.id === model)?.reasoning ?? null;
        },
        async search(kind, query) {
            const models = await list(kind);
            return rank(models, query.trim().toLowerCase())
                .slice(0, MAX_RESULTS)
                .map(({ option }) => option);
        },
    };
}

const unavailable = () =>
    new AiError(
        'ai_unavailable',
        503,
        'No se pudo consultar la lista de modelos de OpenRouter. Inténtalo de nuevo más tarde.',
    );

function rank(models: Listed[], query: string): Listed[] {
    const words = query.split(/\s+/).filter(Boolean);
    const isPrefix = (model: Listed) => model.starts.some((start) => start.startsWith(query));
    return models
        .filter((model) => words.every((word) => model.text.includes(word)))
        .sort((a, b) => Number(isPrefix(b)) - Number(isPrefix(a)) || b.created - a.created);
}

function parseList(kind: Kind, payload: unknown): Listed[] {
    const list = listSchema.safeParse(payload);
    const models = (list.data?.data ?? []).flatMap((item) => {
        const listed = parseModel(kind, item);
        return listed ? [listed] : [];
    });
    if (models.length === 0) throw unavailable();
    return models;
}

function parseModel(kind: Kind, item: unknown): Listed | null {
    const model = modelSchema.safeParse(item).data;
    if (!model || (kind === 'chat' && !canAnswer(model))) return null;
    const option = modelOptionSchema.safeParse({
        id: model.id,
        name: model.name,
        inputPrice: pricePerMillion(model.pricing.prompt),
        outputPrice: pricePerMillion(model.pricing.completion),
        contextLength: model.context_length ?? null,
    }).data;
    if (!option) return null;
    const id = option.id.toLowerCase();
    const name = option.name.toLowerCase();
    return {
        option,
        reasoning: chooseReasoning(model.reasoning, model.supported_parameters),
        created: model.created,
        text: `${id} ${name}`,
        starts: [
            id,
            name,
            id.slice(id.indexOf('/') + 1),
            name.slice(name.indexOf(': ') + 1).trim(),
        ],
    };
}

/** Every action needs structured outputs; `:batch` models answer hours later. */
const canAnswer = ({ id, supported_parameters }: z.infer<typeof modelSchema>): boolean =>
    supported_parameters.includes('structured_outputs') && !id.endsWith(':batch');

/** Routers publish negative prices: the real one depends on the model they choose. */
function pricePerMillion(perToken: string | undefined): number | null {
    const price = Number(perToken || NaN);
    // Multiplying leaves noise such as 0.07000000000000001.
    return price >= 0 ? Number((price * 1_000_000).toPrecision(12)) : null;
}

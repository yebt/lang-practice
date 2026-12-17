import {
    aiTimingsResponseSchema,
    contentOrderSchema,
    contentOrdersResponseSchema,
    enrichResponseSchema,
    errorResponseSchema,
    explainResponseSchema,
    generateResponseSchema,
    modelSearchResponseSchema,
    resolveTopicResponseSchema,
    settingsSchema,
    statusSchema,
    syncResponseSchema,
    type ContentOrderRequest,
    type EnrichRequest,
    type ErrorCode,
    type ExplainRequest,
    type GenerateRequest,
    type ModelSearchRequest,
    type ModelSettings,
    type ResolveTopicRequest,
    type SaveApiKeyRequest,
    type SyncRequest,
} from '@lp/contracts';

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const TIMEOUT_MS = 30_000;
const AI_TIMEOUT_MS = 120_000;

/** `unreachable`: no API answered, including a proxy or static host replying in its place. */
export class ApiError extends Error {
    override readonly name = 'ApiError';
    constructor(
        readonly code: ErrorCode | 'unreachable',
        message: string,
    ) {
        super(message);
    }
}

interface Parser<T> {
    parse(value: unknown): T;
}
interface CallOptions {
    /** POST when there is a body, GET otherwise. */
    method?: 'PUT' | 'DELETE';
    timeoutMs?: number;
    signal?: AbortSignal | undefined;
}

async function call<T>(
    path: string,
    schema: Parser<T>,
    body?: unknown,
    { method, timeoutMs = TIMEOUT_MS, signal }: CallOptions = {},
): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    let payload: unknown;
    try {
        response = await fetch(BASE_URL + path, {
            signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
            method: method ?? (body === undefined ? 'GET' : 'POST'),
            ...(body !== undefined && {
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            }),
        });
        payload = await response.json();
    } catch (error) {
        if (signal?.aborted) throw error;
        if (timeout.aborted) {
            throw new ApiError('unreachable', 'El servidor tardó demasiado. Inténtalo de nuevo.');
        }
        throw new ApiError('unreachable', 'No hay conexión con el servidor.');
    }
    if (!response.ok) {
        const parsed = errorResponseSchema.safeParse(payload);
        if (!parsed.success) {
            throw new ApiError('unreachable', 'No hay conexión con el servidor.');
        }
        throw new ApiError(parsed.data.error.code, parsed.data.error.message);
    }
    return schema.parse(payload);
}

const ai = (signal?: AbortSignal): CallOptions => ({ timeoutMs: AI_TIMEOUT_MS, signal });

export const api = {
    status: () => call('/status', statusSchema),
    sync: (request: SyncRequest) => call('/sync', syncResponseSchema, request),
    enrich: (request: EnrichRequest, signal?: AbortSignal) =>
        call('/ai/enrich', enrichResponseSchema, request, ai(signal)),
    resolveTopic: (request: ResolveTopicRequest, signal?: AbortSignal) =>
        call('/ai/topics/resolve', resolveTopicResponseSchema, request, ai(signal)),
    generate: (request: GenerateRequest, signal?: AbortSignal) =>
        call('/ai/generate', generateResponseSchema, request, ai(signal)),
    explain: (request: ExplainRequest) => call('/ai/explain', explainResponseSchema, request, ai()),
    settings: () => call('/settings', settingsSchema),
    saveApiKey: (request: SaveApiKeyRequest) =>
        call('/settings/api-key', settingsSchema, request, { method: 'PUT' }),
    removeApiKey: () => call('/settings/api-key', settingsSchema, undefined, { method: 'DELETE' }),
    saveModels: (models: ModelSettings) =>
        call('/settings/models', settingsSchema, models, { method: 'PUT' }),
    searchModels: ({ kind, q }: ModelSearchRequest, signal: AbortSignal) =>
        call(
            `/settings/models/search?${new URLSearchParams({ kind, q })}`,
            modelSearchResponseSchema,
            undefined,
            { signal },
        ),
    queue: {
        create: (request: ContentOrderRequest) =>
            call('/queue/orders', contentOrderSchema, request),
        orders: () => call('/queue/orders', contentOrdersResponseSchema),
        retry: (orderId: string) =>
            call(`/queue/orders/${encodeURIComponent(orderId)}/retry`, contentOrderSchema, {}),
        retryTask: (orderId: string, taskId: string) =>
            call(
                `/queue/orders/${encodeURIComponent(orderId)}/tasks/${encodeURIComponent(taskId)}/retry`,
                contentOrderSchema,
                {},
            ),
        cancel: (orderId: string) =>
            call(`/queue/orders/${encodeURIComponent(orderId)}/cancel`, contentOrderSchema, {}),
        timings: () => call('/queue/timings', aiTimingsResponseSchema),
    },
};

export const errorMessage = (error: unknown): string =>
    error instanceof ApiError ? error.message : 'Algo salió mal. Inténtalo de nuevo.';

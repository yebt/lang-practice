import { AiError } from './errors';

const BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_RETRY_DELAY_MS = 500;
/** A learner is waiting: a longer `Retry-After` is reported instead of waited for. */
const MAX_RETRY_DELAY_MS = 5_000;

export interface TransportConfig {
    apiKey: string | null;
    fetch: typeof fetch;
    timeoutMs: number;
    sleep?: (ms: number) => Promise<unknown>;
}

/** POSTs JSON to OpenRouter and resolves with the parsed body, or throws AiError. */
export type Transport = (
    path: '/chat/completions' | '/embeddings',
    body: unknown,
    signal?: AbortSignal,
) => Promise<unknown>;

/** `status` is null when no usable response arrived. */
class UpstreamFailure extends Error {
    constructor(
        readonly status: number | null,
        readonly isRetriable: boolean,
        readonly retryAfterMs: number | null = null,
    ) {
        super('OpenRouter request failed');
    }
}

export function createTransport(config: TransportConfig): Transport {
    const sleep = config.sleep ?? Bun.sleep;

    async function send(path: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
        const timeout = AbortSignal.timeout(config.timeoutMs);
        let response: Response;
        let text: string;
        try {
            response = await config.fetch(`${BASE_URL}${path}`, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${config.apiKey}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify(body),
                signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            });
            text = await response.text();
        } catch {
            throw new UpstreamFailure(null, !timeout.aborted && !signal?.aborted);
        }
        const retryAfterMs = parseRetryAfter(response.headers.get('retry-after'));
        if (!response.ok) throw failureFor(response.status, retryAfterMs);

        let payload: unknown;
        try {
            payload = JSON.parse(text);
        } catch {
            throw failureFor(502, null);
        }
        const error = embeddedError(payload);
        if (error) throw failureFor(Number(error.code) || 502, retryAfterMs);
        return payload;
    }

    return async (path, body, signal) => {
        if (!config.apiKey) {
            throw new AiError(
                'ai_disabled',
                503,
                'La IA está desactivada: falta la clave de OpenRouter en el servidor.',
            );
        }
        try {
            return await send(path, body, signal);
        } catch (error) {
            if (!(error instanceof UpstreamFailure)) throw error;
            const delay = error.retryAfterMs ?? DEFAULT_RETRY_DELAY_MS;
            if (!error.isRetriable || delay > MAX_RETRY_DELAY_MS) throw toAiError(error);
            await sleep(delay);
            if (signal?.aborted) throw toAiError(error);
        }
        try {
            return await send(path, body, signal);
        } catch (error) {
            throw error instanceof UpstreamFailure ? toAiError(error) : error;
        }
    };
}

function failureFor(status: number, retryAfterMs: number | null): UpstreamFailure {
    const isRetriable = status === 408 || status === 429 || status >= 500;
    return new UpstreamFailure(status, isRetriable, retryAfterMs);
}

/** Once a provider has started, OpenRouter answers 200 and reports later failures in the body. */
function embeddedError(payload: unknown): { code?: unknown } | null {
    const body = payload as {
        error?: { code?: unknown };
        choices?: { error?: { code?: unknown } }[];
    } | null;
    return body?.error ?? body?.choices?.[0]?.error ?? null;
}

function parseRetryAfter(header: string | null): number | null {
    if (!header) return null;
    const seconds = Number(header);
    const ms = Number.isNaN(seconds) ? Date.parse(header) - Date.now() : seconds * 1000;
    return Number.isNaN(ms) ? null : Math.max(0, ms);
}

function toAiError({ status }: UpstreamFailure): AiError {
    if (status === 401) {
        return new AiError(
            'ai_rejected',
            502,
            'OpenRouter rechazó la clave: revisa que sea válida.',
        );
    }
    if (status === 402) {
        return new AiError(
            'ai_rejected',
            502,
            'La cuenta de OpenRouter no tiene créditos suficientes.',
        );
    }
    if (status === 403) {
        return new AiError(
            'ai_rejected',
            502,
            'OpenRouter denegó la solicitud: la clave no tiene permiso o el contenido fue bloqueado.',
        );
    }
    if (status === 429) {
        return new AiError(
            'ai_rate_limited',
            429,
            'Se alcanzó el límite de solicitudes de la IA. Espera un momento e inténtalo de nuevo.',
        );
    }
    if (status !== null && status >= 400 && status < 500 && status !== 408) {
        return new AiError(
            'ai_rejected',
            502,
            'OpenRouter no aceptó la solicitud: revisa que el modelo configurado exista y admita respuestas estructuradas.',
        );
    }
    return new AiError(
        'ai_unavailable',
        503,
        'La IA no está disponible en este momento. Inténtalo de nuevo más tarde.',
    );
}

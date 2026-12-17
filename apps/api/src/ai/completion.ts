import type { AiAction } from '@lp/contracts';
import { z } from 'zod';
import { AiError } from './errors';
import type { Transport } from './openrouter';
import { dataBlock } from './prompts';
import type { ReasoningFor, ReasoningRequest } from './reasoning';
import type { TimingSample } from './timings';

/** Reasoning tokens count against this limit, so it is far above the visible output. */
const MAX_TOKENS = 16_000;
/** Knowing how to ask for less reasoning saves time only if finding it out takes little. */
const LOOKUP_MS = 2_000;

/** Thrown by `check` to have the model repair its output; `issues` are sent back to it. */
export class OutputRejected extends Error {
    constructor(readonly issues: string[]) {
        super('AI output rejected');
    }
}

export interface CompletionRequest<T, R> {
    name: string;
    /** Use `nullable`, never `optional`: strict mode needs every property required. */
    schema: z.ZodType<T>;
    system: string;
    /** Everything the learner wrote goes here, never in `system`. */
    data: unknown;
    signal?: AbortSignal | undefined;
    /** For the log, when several requests share the work. */
    batch?: string | undefined;
    /** Domain validation. On the final attempt it should keep whatever is usable. */
    check: (value: T, isFinal: boolean) => R;
}

export type Complete = <T, R>(request: CompletionRequest<T, R>) => Promise<R>;

export interface CompleterOptions {
    transport: Transport;
    model: string;
    action: AiAction;
    reasoningFor: ReasoningFor;
    log: (line: string) => void;
    /** Gets the duration of every call that got an answer, whatever the answer was. */
    record?: ((sample: TimingSample) => void) | undefined;
    lookupMs?: number | undefined;
}

export function createCompleter(options: CompleterOptions): Complete {
    const { transport, model } = options;
    return async ({ name, schema, system, data, signal, batch, check }) => {
        const reasoning = await lookUpReasoning(options);
        const messages = [
            { role: 'system', content: system },
            { role: 'user', content: dataBlock(data) },
        ];
        for (const isFinal of [false, true]) {
            const report = startReport(options, { batch, isRepair: isFinal });
            let content = '';
            try {
                const payload = await transport(
                    '/chat/completions',
                    {
                        model,
                        messages,
                        max_tokens: MAX_TOKENS,
                        ...(reasoning && { reasoning }),
                        response_format: {
                            type: 'json_schema',
                            json_schema: { name, strict: true, schema: toStrictSchema(schema) },
                        },
                        provider: { require_parameters: true },
                    },
                    signal,
                );
                report.received(payload);
                content = readContent(payload);
                const result = check(parse(schema, content), isFinal);
                report.finish('ok');
                return result;
            } catch (error) {
                report.finish(signal?.aborted ? 'aborted' : outcomeOf(error));
                if (!(error instanceof OutputRejected)) throw error;
                messages.push(
                    { role: 'assistant', content: content || '(empty)' },
                    {
                        role: 'user',
                        content: `Your output was rejected:\n- ${error.issues.join('\n- ')}\nReturn the complete corrected JSON.`,
                    },
                );
            }
        }
        throw invalidOutput('La IA devolvió una respuesta no válida. Inténtalo de nuevo.');
    };
}

/** Never fails and never takes long: without an answer the model keeps its default. */
async function lookUpReasoning({
    reasoningFor,
    model,
    lookupMs = LOOKUP_MS,
}: CompleterOptions): Promise<ReasoningRequest | null> {
    const late = Promise.withResolvers<null>();
    const timer = setTimeout(() => late.resolve(null), lookupMs);
    const found = reasoningFor(model).catch(() => null);
    return Promise.race([found, late.promise]).finally(() => clearTimeout(timer));
}

/** One log line per call: never the key, the prompts or the output. */
function startReport(
    { action, model, log, record }: CompleterOptions,
    { batch, isRepair }: { batch: string | undefined; isRepair: boolean },
) {
    const startedAt = performance.now();
    let elapsed: number | null = null;
    let tokens = describeUsage(null);
    const since = () => Math.round(performance.now() - startedAt);
    return {
        received(payload: unknown) {
            elapsed = since();
            tokens = describeUsage(payload);
            record?.({ model, action, ms: elapsed });
        },
        finish(outcome: string) {
            const part = batch ? ` batch=${batch}` : '';
            const repair = isRepair ? 'yes' : 'no';
            log(
                `ai action=${action}${part} model=${model} repair=${repair} ms=${elapsed ?? since()} ${tokens} outcome=${outcome}`,
            );
        },
    };
}

function describeUsage(payload: unknown): string {
    const usage = (
        payload as {
            usage?: {
                prompt_tokens?: unknown;
                completion_tokens?: unknown;
                completion_tokens_details?: { reasoning_tokens?: unknown } | null;
            };
        } | null
    )?.usage;
    const count = (value: unknown) => (typeof value === 'number' ? value : '?');
    const reasoning = usage?.completion_tokens_details?.reasoning_tokens;
    return `prompt=${count(usage?.prompt_tokens)} completion=${count(usage?.completion_tokens)} reasoning=${count(reasoning)}`;
}

function outcomeOf(error: unknown): string {
    if (error instanceof OutputRejected) return 'rejected';
    return error instanceof AiError ? error.code : 'internal';
}

export const invalidOutput = (message: string): AiError =>
    new AiError('ai_invalid_output', 502, message);

function readContent(payload: unknown): string {
    const choice = (
        payload as {
            choices?: {
                finish_reason?: string;
                message?: { content?: unknown; refusal?: unknown };
            }[];
        } | null
    )?.choices?.[0];
    if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') {
        throw invalidOutput('La IA no quiso responder a esta solicitud. Prueba con otro texto.');
    }
    if (choice?.finish_reason === 'length') {
        throw invalidOutput('La respuesta de la IA quedó incompleta. Pide menos contenido.');
    }
    return typeof choice?.message?.content === 'string' ? choice.message.content : '';
}

function parse<T>(schema: z.ZodType<T>, content: string): T {
    let json: unknown;
    try {
        json = JSON.parse(content);
    } catch {
        throw new OutputRejected(['It is not valid JSON.']);
    }
    const result = schema.safeParse(json);
    if (result.success) return result.data;
    throw new OutputRejected(
        result.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    );
}

const UNSUPPORTED_KEYWORDS = [
    '$schema',
    'minItems',
    'maxItems',
    'minLength',
    'maxLength',
    'minimum',
    'maximum',
    'pattern',
    'format',
] as const;

/** Strict mode rejects size and pattern keywords; zod enforces them on the result instead. */
function toStrictSchema(schema: z.ZodType): unknown {
    const json = z.toJSONSchema(schema, {
        override: ({ jsonSchema }) => {
            for (const keyword of UNSUPPORTED_KEYWORDS) delete jsonSchema[keyword];
        },
    });
    delete json.$schema;
    return json;
}

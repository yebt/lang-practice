import { z } from 'zod';
import { AiError } from './errors';
import type { Transport } from './openrouter';
import { dataBlock } from './prompts';

/** Reasoning tokens count against this limit, so it is far above the visible output. */
const MAX_TOKENS = 16_000;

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
    /** Domain validation. On the final attempt it should keep whatever is usable. */
    check: (value: T, isFinal: boolean) => R;
}

export type Complete = <T, R>(request: CompletionRequest<T, R>) => Promise<R>;

export function createCompleter(transport: Transport, model: string): Complete {
    return async ({ name, schema, system, data, signal, check }) => {
        const messages = [
            { role: 'system', content: system },
            { role: 'user', content: dataBlock(data) },
        ];
        for (const isFinal of [false, true]) {
            const payload = await transport(
                '/chat/completions',
                {
                    model,
                    messages,
                    max_tokens: MAX_TOKENS,
                    response_format: {
                        type: 'json_schema',
                        json_schema: { name, strict: true, schema: toStrictSchema(schema) },
                    },
                    provider: { require_parameters: true },
                },
                signal,
            );
            const content = readContent(payload);
            try {
                return check(parse(schema, content), isFinal);
            } catch (error) {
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

import { zValidator } from '@hono/zod-validator';
import type { Context, ValidationTargets } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import { AiError } from './ai/errors';

/** Like `zValidator`, but failures go through the central error handler. */
export const validate = <T extends z.ZodType, Target extends keyof ValidationTargets>(
    target: Target,
    schema: T,
) =>
    zValidator(target, schema, (result) => {
        if (result.success) return;
        const issue = result.error.issues[0];
        const where = issue?.path.map(String).join('.') || target;
        throw new HTTPException(400, { message: `${where}: ${issue?.message}` });
    });

/** Null when the body is not JSON, which no request schema accepts. */
export const readJson = (c: Context): Promise<unknown> => c.req.json().catch(() => null);

/** For what the learner sends from a form: the error is in Spanish and names only the fields. */
export function parseInput<T extends z.ZodType>(
    schema: T,
    input: unknown,
    message?: string,
): z.output<T> {
    const result = schema.safeParse(input);
    if (result.success) return result.data;
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    const detail = fields.filter(Boolean).join(', ');
    throw new AiError(
        'validation',
        400,
        message ?? (detail ? `Datos no válidos: ${detail}.` : 'La solicitud no es válida.'),
    );
}

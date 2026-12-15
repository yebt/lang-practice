import type { ErrorCode, errorResponseSchema } from '@lp/contracts';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import { AiError } from './ai/errors';

export function errorResponse(
    c: Context,
    status: ContentfulStatusCode,
    code: ErrorCode,
    message: string,
) {
    const body: z.infer<typeof errorResponseSchema> = { error: { code, message } };
    return c.json(body, status);
}

export function handleError(error: Error, c: Context) {
    if (error instanceof AiError) {
        return errorResponse(c, error.status, error.code, error.message);
    }
    if (error instanceof HTTPException && error.status < 500) {
        const code = error.status === 404 ? 'not_found' : 'validation';
        return errorResponse(c, error.status, code, error.message || 'Solicitud no válida.');
    }
    console.error(error);
    return errorResponse(c, 500, 'internal', 'Error interno del servidor.');
}

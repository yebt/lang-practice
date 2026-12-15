import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';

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

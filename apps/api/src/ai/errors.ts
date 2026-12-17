import type { ErrorCode } from '@lp/contracts';

export type AiErrorStatus = 400 | 404 | 409 | 422 | 429 | 502 | 503;

/** `message` reaches the learner: neutral Spanish, never provider details or the key. */
export class AiError extends Error {
    override readonly name = 'AiError';

    constructor(
        readonly code: ErrorCode,
        readonly status: AiErrorStatus,
        message: string,
    ) {
        super(message);
    }
}

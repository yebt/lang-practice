import type { Status } from '@lp/contracts';
import type { Hono } from 'hono';
import type { Embedder } from '../ports';
import { createRoutes } from './routes';
import {
    type AiClient,
    type AiDeps,
    type AiServices,
    type AiSettings,
    createServices,
    embedderFor,
} from './services';

export type { AiDeps, AiSettings } from './services';

export interface AiOptions extends Partial<AiClient> {
    /** Read on every request. Must return the same object until the settings change. */
    settings: (userId: string) => AiSettings;
}

export interface Ai {
    status(userId: string): Status;
    /** Null without a key. */
    embedder(userId: string): Embedder | null;
    /** Mounted at /api/ai by the core, after the middleware that sets `userId`. */
    routes(deps: AiDeps): Hono;
}

export function createAi({
    settings,
    fetch = globalThis.fetch,
    reasoningFor = async () => null,
    log = () => {},
}: AiOptions): Ai {
    return {
        status(userId) {
            const { apiKey, models } = settings(userId);
            return { isAiEnabled: apiKey !== null, model: apiKey && models.defaultModel };
        },
        embedder: (userId) => embedderFor(settings(userId), fetch),
        routes(deps) {
            const services = new WeakMap<AiSettings, AiServices>();
            return createRoutes((userId) => {
                const current = settings(userId);
                let found = services.get(current);
                if (!found) {
                    found = createServices(current, deps, { fetch, reasoningFor, log });
                    services.set(current, found);
                }
                return found;
            });
        },
    };
}

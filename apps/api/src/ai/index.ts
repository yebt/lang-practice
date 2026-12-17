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

export type { AiDeps, AiServices, AiSettings } from './services';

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
    /** The use cases bound to the current settings of each user, for work outside a request. */
    services(deps: AiDeps): (userId: string) => AiServices;
}

export function createAi({
    settings,
    fetch = globalThis.fetch,
    reasoningFor = async () => null,
    log = () => {},
    record,
}: AiOptions): Ai {
    /** Executions are shared only inside the services of one configuration. */
    function services(deps: AiDeps) {
        const cache = new WeakMap<AiSettings, AiServices>();
        return (userId: string): AiServices => {
            const current = settings(userId);
            let found = cache.get(current);
            if (!found) {
                found = createServices(current, deps, { fetch, reasoningFor, log, record });
                cache.set(current, found);
            }
            return found;
        };
    }
    return {
        status(userId) {
            const { apiKey, models } = settings(userId);
            return { isAiEnabled: apiKey !== null, model: apiKey && models.defaultModel };
        },
        embedder: (userId) => embedderFor(settings(userId), fetch),
        routes: (deps) => createRoutes(services(deps)),
        services,
    };
}

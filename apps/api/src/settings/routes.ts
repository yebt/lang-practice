import {
    type ModelOption,
    type ModelSearchResponse,
    type ModelSettings,
    modelSearchRequestSchema,
    modelSettingsSchema,
    saveApiKeyRequestSchema,
    type Settings,
} from '@lp/contracts';
import { Hono } from 'hono';
import { AiError } from '../ai/errors';
import { getJson } from '../ai/openrouter';
import type { AppEnv } from '../user';
import { parseInput, readJson } from '../validate';
import { createCatalogue } from './catalogue';
import type { CurrentSettings, SettingsStore } from './store';

interface SettingsRoutesOptions {
    settings: SettingsStore;
    fetch: typeof fetch;
}

/** Mounted at /api/settings. */
export function settingsRoutes({ settings, fetch }: SettingsRoutesOptions) {
    const catalogue = createCatalogue({ fetch });
    const view = (userId: string) => toResponse(settings.current(userId));

    return new Hono<AppEnv>()
        .get('/', (c) => c.json(view(c.get('userId'))))
        .put('/api-key', async (c) => {
            const { apiKey } = parseInput(
                saveApiKeyRequestSchema,
                await readJson(c),
                'La clave no es válida: cópiala completa desde OpenRouter, sin espacios.',
            );
            await verifyKey(fetch, apiKey, c.req.raw.signal);
            settings.saveApiKey(c.get('userId'), apiKey);
            return c.json(view(c.get('userId')));
        })
        .delete('/api-key', (c) => {
            settings.saveApiKey(c.get('userId'), null);
            return c.json(view(c.get('userId')));
        })
        .put('/models', async (c) => {
            const models = parseInput(modelSettingsSchema, await readJson(c));
            checkSelection(models);
            settings.saveModels(c.get('userId'), models);
            return c.json(view(c.get('userId')));
        })
        .get('/models/search', async (c) => {
            const { kind, q } = parseInput(modelSearchRequestSchema, c.req.query());
            const models = await catalogue.search(kind, q);
            return c.json({ models } satisfies ModelSearchResponse);
        });
}

function toResponse({ apiKey, keySource, models }: CurrentSettings): Settings {
    return { apiKey: { source: keySource, lastFour: apiKey?.slice(-4) ?? null }, models };
}

async function verifyKey(send: typeof fetch, apiKey: string, signal: AbortSignal): Promise<void> {
    try {
        await getJson({ fetch: send, apiKey }, '/key', signal);
    } catch (error) {
        if (!(error instanceof AiError) || error.code !== 'ai_rejected') throw error;
        throw new AiError(
            'ai_rejected',
            502,
            'OpenRouter rechazó la clave, así que no se guardó. Revisa que esté completa y siga activa.',
        );
    }
}

function checkSelection(models: ModelSettings): void {
    const chat = [models.defaultModel, ...Object.values(models.actionModels)];
    checkOptions(models.chatOptions, chat);
    checkOptions(models.embeddingOptions, [models.embeddingModel]);
}

function checkOptions(options: ModelOption[], selected: (string | null)[]): void {
    const ids = new Set(options.map(({ id }) => id));
    if (ids.size < options.length) {
        throw new AiError('validation', 400, 'Hay modelos repetidos en la lista de opciones.');
    }
    const missing = selected.find((id) => id !== null && !ids.has(id));
    if (missing) {
        throw new AiError(
            'validation',
            400,
            `El modelo «${missing}» está en uso, pero no está entre las opciones.`,
        );
    }
}

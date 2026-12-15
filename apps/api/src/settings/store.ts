import type { Database } from 'bun:sqlite';
import {
    AI_ACTIONS,
    type AiAction,
    type ModelOption,
    type ModelSettings,
    type Settings,
} from '@lp/contracts';

/** What applies to a user who has saved nothing. */
export interface SettingsDefaults {
    apiKey: string | null;
    model: string;
    embeddingModel: string;
}

export interface CurrentSettings {
    readonly apiKey: string | null;
    readonly keySource: Settings['apiKey']['source'];
    readonly models: ModelSettings;
}

/**
 * The only place that holds the key. `current` returns the same object until something changes, so
 * its identity tells whether the configuration is still the same one.
 */
export class SettingsStore {
    private readonly cache = new Map<string, CurrentSettings>();

    constructor(
        private readonly db: Database,
        private readonly defaults: SettingsDefaults,
        private readonly onChange: () => void = () => {},
    ) {}

    current(userId: string): CurrentSettings {
        const cached = this.cache.get(userId);
        if (cached) return cached;
        const current = this.read(userId);
        this.cache.set(userId, current);
        return current;
    }

    /** Null goes back to the key of the environment. */
    saveApiKey(userId: string, apiKey: string | null): void {
        this.db
            .query(
                `insert into settings (user_id, api_key) values (?, ?)
                 on conflict (user_id) do update set api_key = excluded.api_key`,
            )
            .run(userId, apiKey);
        this.changed(userId);
    }

    saveModels(userId: string, models: ModelSettings): void {
        this.db
            .query(
                `insert into settings (user_id, models) values (?, ?)
                 on conflict (user_id) do update set models = excluded.models`,
            )
            .run(userId, JSON.stringify(models));
        this.changed(userId);
    }

    private changed(userId: string): void {
        this.cache.delete(userId);
        this.onChange();
    }

    private read(userId: string): CurrentSettings {
        const row = this.db
            .query<{ api_key: string | null; models: string | null }, [string]>(
                'select api_key, models from settings where user_id = ?',
            )
            .get(userId);
        const apiKey = row?.api_key ?? this.defaults.apiKey;
        return {
            apiKey,
            keySource: row?.api_key ? 'app' : apiKey ? 'environment' : null,
            models: row?.models ? JSON.parse(row.models) : initialModels(this.defaults),
        };
    }
}

function initialModels({ model, embeddingModel }: SettingsDefaults): ModelSettings {
    return {
        chatOptions: [unpricedOption(model)],
        embeddingOptions: [unpricedOption(embeddingModel)],
        defaultModel: model,
        actionModels: Object.fromEntries(AI_ACTIONS.map((action) => [action, null])) as Record<
            AiAction,
            null
        >,
        embeddingModel,
    };
}

const unpricedOption = (id: string): ModelOption => ({
    id,
    name: id,
    inputPrice: null,
    outputPrice: null,
    contextLength: null,
});

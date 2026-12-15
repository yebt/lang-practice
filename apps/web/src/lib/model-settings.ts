import {
    AI_ACTIONS,
    type AiAction,
    type ModelOption,
    type ModelSearchRequest,
    type ModelSettings,
} from '@lp/contracts';

export type ModelKind = ModelSearchRequest['kind'];
/** Returns the same object when there is nothing to change, so nothing is sent. */
export type ModelEdit = (models: ModelSettings) => ModelSettings;

/** Same limits as the contract. */
export const MAX_OPTIONS: Record<ModelKind, number> = { chat: 50, embedding: 20 };

const OPTIONS_KEY = { chat: 'chatOptions', embedding: 'embeddingOptions' } as const;
const CURRENT_KEY = { chat: 'defaultModel', embedding: 'embeddingModel' } as const;

export const optionsOf = (kind: ModelKind, models: ModelSettings): ModelOption[] =>
    models[OPTIONS_KEY[kind]];
/** The model that cannot be removed: the general one, or the one used for embeddings. */
export const currentOf = (kind: ModelKind, models: ModelSettings): string =>
    models[CURRENT_KEY[kind]];

const has = (kind: ModelKind, models: ModelSettings, id: string): boolean =>
    optionsOf(kind, models).some((option) => option.id === id);

export const actionsUsing = (models: ModelSettings, id: string): AiAction[] =>
    AI_ACTIONS.filter((action) => models.actionModels[action] === id);

export const addOption =
    (kind: ModelKind, option: ModelOption): ModelEdit =>
    (models) =>
        has(kind, models, option.id) || optionsOf(kind, models).length >= MAX_OPTIONS[kind]
            ? models
            : { ...models, [OPTIONS_KEY[kind]]: [...optionsOf(kind, models), option] };

export const removeOption =
    (kind: ModelKind, id: string): ModelEdit =>
    (models) => {
        if (!has(kind, models, id) || currentOf(kind, models) === id) return models;
        const actionModels = { ...models.actionModels };
        if (kind === 'chat') {
            for (const action of actionsUsing(models, id)) actionModels[action] = null;
        }
        return {
            ...models,
            actionModels,
            [OPTIONS_KEY[kind]]: optionsOf(kind, models).filter((option) => option.id !== id),
        };
    };

const chooseCurrent =
    (kind: ModelKind, id: string): ModelEdit =>
    (models) =>
        currentOf(kind, models) === id || !has(kind, models, id)
            ? models
            : { ...models, [CURRENT_KEY[kind]]: id };

export const chooseDefault = (id: string): ModelEdit => chooseCurrent('chat', id);
export const chooseEmbedding = (id: string): ModelEdit => chooseCurrent('embedding', id);

/** Null follows the general model. */
export const chooseForAction =
    (action: AiAction, id: string | null): ModelEdit =>
    (models) =>
        models.actionModels[action] === id || (id !== null && !has('chat', models, id))
            ? models
            : { ...models, actionModels: { ...models.actionModels, [action]: id } };

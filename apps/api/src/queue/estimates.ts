import {
    AI_ACTIONS,
    type AiAction,
    type AiTiming,
    type AiTimingsResponse,
    type ContentTaskKind,
    type ModelSettings,
} from '@lp/contracts';
import type { TimingStore } from '../ai/timings';
import type { Estimate } from './view';

type Models = Pick<ModelSettings, 'defaultModel' | 'actionModels' | 'chatOptions'>;

const actionOf = (kind: ContentTaskKind): AiAction => (kind === 'syllabus' ? 'topics' : kind);

/** A `:free` variant, or a model the learner added with both prices at zero. */
export const isFreeModel = (models: Models, model: string): boolean =>
    model.endsWith(':free') ||
    models.chatOptions.some(
        (option) => option.id === model && option.inputPrice === 0 && option.outputPrice === 0,
    );

/** Measured waits, read with the models each user has chosen now. */
export function createEstimates(timings: TimingStore, modelsOf: (userId: string) => Models) {
    const modelFor = (models: Models, action: AiAction) =>
        models.actionModels[action] ?? models.defaultModel;
    const describe = (models: Models, model: string, action: AiAction): AiTiming => ({
        model,
        action,
        isFree: isFreeModel(models, model),
        ...timings.stats(model, action),
    });

    const estimate: Estimate = (userId, kind) => {
        const action = actionOf(kind);
        return timings.stats(modelFor(modelsOf(userId), action), action).medianMs;
    };
    const report = (userId: string): AiTimingsResponse => {
        const models = modelsOf(userId);
        return {
            current: AI_ACTIONS.map((action) => describe(models, modelFor(models, action), action)),
            measured: timings
                .all()
                .map((timing) => ({ ...timing, isFree: isFreeModel(models, timing.model) })),
        };
    };
    return { estimate, timings: report };
}

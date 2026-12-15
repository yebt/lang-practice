import type { ModelSettings, Settings } from '@lp/contracts';
import { api } from '../api';
import { createModelSaver, type ModelSaver, type SaveView } from '../model-saver';
import type { ModelEdit } from '../model-settings';
import { connection } from './connection.svelte';

/**
 * Server settings, only in memory: nothing here is kept on the device.
 * Outlives the screen, so a change that fails after leaving it is still shown on return.
 */
class SettingsState {
    status = $state<'loading' | 'ready' | 'failed'>('loading');
    isLoading = $state(false);
    loadError = $state.raw<unknown>(null);
    apiKey = $state.raw<Settings['apiKey']>({ source: null, lastFour: null });
    modelSave = $state.raw<SaveView | null>(null);
    private saver: ModelSaver | null = null;
    private loading: Promise<void> | null = null;

    open = () => {
        this.status = 'loading';
        return this.load();
    };

    /** Keeps what is on screen until there is an answer. */
    load = (): Promise<void> => {
        this.isLoading = true;
        this.loading ??= this.read().finally(() => {
            this.loading = null;
            this.isLoading = false;
        });
        return this.loading;
    };

    editModels = (edit: ModelEdit) => this.saver?.edit(edit);
    retryModels = () => this.saver?.retry();

    async saveApiKey(apiKey: string) {
        this.applyKey(await api.saveApiKey({ apiKey }));
    }

    async removeApiKey() {
        this.applyKey(await api.removeApiKey());
    }

    private async read() {
        try {
            // A read that overtakes a save would bring back the previous selection.
            await this.saver?.settled();
            const { apiKey, models } = await api.settings();
            this.apiKey = apiKey;
            this.saver ??= createModelSaver(models, this.sendModels, (view) => {
                this.modelSave = view;
            });
            this.saver.reset(models);
            this.status = 'ready';
        } catch (error) {
            this.loadError = error;
            this.status = 'failed';
        }
    }

    /** Only the key: the models of this answer may be older than a change on its way. */
    private applyKey({ apiKey }: Settings) {
        this.apiKey = apiKey;
        void connection.refreshStatus();
    }

    private sendModels = async (selection: ModelSettings): Promise<ModelSettings> => {
        const { models } = await api.saveModels(selection);
        void connection.refreshStatus();
        return models;
    };
}

export const settings = new SettingsState();

import { statusSchema, type Changes, type Status } from '@lp/contracts';
import { api, ApiError } from '../api';
import { dexieStore } from '../storage/database';
import { createSyncClient } from '../sync/sync-client';
import { createSyncScheduler } from '../sync/sync-scheduler';

const STATUS_KEY = 'lp:status';

function readCachedStatus(): Status | null {
    try {
        return statusSchema.parse(JSON.parse(localStorage.getItem(STATUS_KEY) ?? 'null'));
    } catch {
        return null;
    }
}

class Connection {
    /** `offline` is an ordinary state; `failed` means that the server answered with an error. */
    sync = $state<'syncing' | 'synced' | 'offline' | 'failed'>(
        navigator.onLine ? 'syncing' : 'offline',
    );
    private status = $state<Status | null>(readCachedStatus());

    /** The learner can solve this one in Ajustes. */
    isKeyMissing = $derived(this.sync !== 'offline' && this.status?.isAiEnabled === false);

    /** Why AI actions are disabled, or null when they can be used. */
    aiBlockedReason = $derived.by(() => {
        if (this.sync === 'offline') return 'La IA necesita conexión con el servidor.';
        if (!this.status) return 'Comprobando si la IA está disponible.';
        if (this.isKeyMissing) return 'Falta la clave de OpenRouter.';
        return null;
    });

    private client = createSyncClient(dexieStore, api.sync);
    private scheduler = createSyncScheduler(() => this.run());

    start() {
        const check = () => void this.scheduler.now();
        check();
        window.addEventListener('online', check);
        // The browser knows before a sync fails; the server being down is found out by syncing.
        window.addEventListener('offline', () => (this.sync = 'offline'));
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') check();
        });
    }

    afterWrite = () => this.scheduler.afterWrite();
    retry = () => this.scheduler.now();

    /** The server must know the current state before it resolves or generates. */
    syncNow = () => this.run();

    /** AI rows are already on the server. */
    merge = (changes: Changes) => this.client.mergeClean(changes);

    private async run() {
        if (this.sync !== 'offline') this.sync = 'syncing';
        try {
            await this.client.sync();
            this.sync = 'synced';
        } catch (error) {
            const isOffline = error instanceof ApiError && error.code === 'unreachable';
            if (!isOffline) console.error('Sync failed', error);
            this.sync = isOffline ? 'offline' : 'failed';
            throw error;
        }
        void this.refreshStatus();
    }

    async refreshStatus() {
        try {
            this.status = await api.status();
            localStorage.setItem(STATUS_KEY, JSON.stringify(this.status));
        } catch {
            // Keep the last known status; the next sync asks again.
        }
    }
}

export const connection = new Connection();

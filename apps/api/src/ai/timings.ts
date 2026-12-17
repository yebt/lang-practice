import type { Database } from 'bun:sqlite';
import type { AiAction } from '@lp/contracts';

/** Recent calls describe the model as it is now; older ones only add to the count. */
const WINDOW = 50;

export interface TimingSample {
    model: string;
    action: AiAction;
    ms: number;
}

export interface TimingStats {
    count: number;
    medianMs: number | null;
    p90Ms: number | null;
}

/** How long each model really takes per action, so the app can say how long a wait usually is. */
export class TimingStore {
    constructor(private readonly db: Database) {}

    record({ model, action, ms }: TimingSample): void {
        this.db.transaction(() => {
            const row = this.read(model, action);
            const samples = [...(row?.samples ?? []), Math.max(0, Math.round(ms))].slice(-WINDOW);
            this.db
                .query(
                    `insert into ai_timings (model, action, count, samples) values (?, ?, ?, ?)
                     on conflict (model, action) do update
                     set count = excluded.count, samples = excluded.samples`,
                )
                .run(model, action, (row?.count ?? 0) + 1, JSON.stringify(samples));
        })();
    }

    stats(model: string, action: AiAction): TimingStats {
        const row = this.read(model, action);
        return summarize(row?.count ?? 0, row?.samples ?? []);
    }

    all(): (TimingStats & { model: string; action: AiAction })[] {
        return this.db
            .query<{ model: string; action: AiAction; count: number; samples: string }, []>(
                'select model, action, count, samples from ai_timings order by model, action',
            )
            .all()
            .map(({ model, action, count, samples }) => ({
                model,
                action,
                ...summarize(count, JSON.parse(samples)),
            }));
    }

    private read(model: string, action: AiAction): { count: number; samples: number[] } | null {
        const row = this.db
            .query<{ count: number; samples: string }, [string, string]>(
                'select count, samples from ai_timings where model = ? and action = ?',
            )
            .get(model, action);
        return row ? { count: row.count, samples: JSON.parse(row.samples) } : null;
    }
}

function summarize(count: number, samples: number[]): TimingStats {
    const sorted = [...samples].sort((a, b) => a - b);
    return { count, medianMs: quantile(sorted, 0.5), p90Ms: quantile(sorted, 0.9) };
}

/** Linear interpolation between the closest ranks. */
function quantile(sorted: number[], q: number): number | null {
    if (sorted.length === 0) return null;
    const position = (sorted.length - 1) * q;
    const below = sorted[Math.floor(position)]!;
    const above = sorted[Math.ceil(position)]!;
    return Math.round(below + (above - below) * (position - Math.floor(position)));
}

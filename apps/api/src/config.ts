import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

export const REPO_ROOT = resolve(import.meta.dir, '../../..');

const originSchema = z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*:\/\/[^/*\s]+$/, 'must be scheme://host[:port], without wildcards');

const envSchema = z.object({
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('anthropic/claude-haiku-5.5'),
    OPENROUTER_EMBEDDING_MODEL: z.string().default('baai/bge-m3'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_PATH: z.string().default('./data/language-practice.db'),
    /** Extra origins besides the API's own: the Vite dev server, a Capacitor shell. */
    ALLOWED_ORIGINS: z
        .string()
        .default('http://localhost:5173')
        .transform((list) => list.split(',').map((origin) => origin.trim()))
        .pipe(z.array(originSchema)),
});

type EnvSource = Record<string, string | undefined>;

/** The scripts run inside apps/api, where Bun does not find the `.env` of the repository root. */
export function readEnvFile(root = REPO_ROOT): EnvSource {
    const path = join(root, '.env');
    return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(source: EnvSource, root = REPO_ROOT) {
    const filled = Object.entries(source)
        .map(([name, value]) => [name, value?.trim()] as const)
        .filter(([, value]) => value);
    const parsed = envSchema.safeParse(Object.fromEntries(filled));
    if (!parsed.success) {
        throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
    }
    const env = parsed.data;
    return {
        host: env.HOST,
        port: env.PORT,
        databasePath: resolve(root, env.DATABASE_PATH),
        allowedOrigins: env.ALLOWED_ORIGINS,
        webRoot: join(root, 'apps/web/dist'),
        ai: {
            apiKey: env.OPENROUTER_API_KEY ?? null,
            model: env.OPENROUTER_MODEL,
            embeddingModel: env.OPENROUTER_EMBEDDING_MODEL,
        },
    };
}

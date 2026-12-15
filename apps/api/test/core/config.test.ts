import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, readEnvFile } from '../../src/config';
import { withTempDir } from './helpers';

test('defaults bind to loopback, without AI, under the repository root', () => {
    const config = loadConfig({}, '/repo');
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3000);
    expect(config.ai.apiKey).toBeNull();
    expect(config.databasePath).toBe('/repo/data/language-practice.db');
    expect(config.allowedOrigins).toEqual(['http://localhost:5173']);
});

test('an empty key means no key and empty values fall back to defaults', () => {
    const config = loadConfig({ OPENROUTER_API_KEY: '  ', PORT: '', HOST: '' }, '/repo');
    expect(config.ai.apiKey).toBeNull();
    expect(config.port).toBe(3000);
    expect(config.host).toBe('127.0.0.1');
});

test('keeps absolute database paths and splits allowed origins', () => {
    const config = loadConfig(
        { DATABASE_PATH: '/tmp/x.db', ALLOWED_ORIGINS: 'https://localhost, capacitor://localhost' },
        '/repo',
    );
    expect(config.databasePath).toBe('/tmp/x.db');
    expect(config.allowedOrigins).toEqual(['https://localhost', 'capacitor://localhost']);
});

test.each([
    [{ PORT: 'abc' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ ALLOWED_ORIGINS: '*' }, 'ALLOWED_ORIGINS'],
    [{ ALLOWED_ORIGINS: 'https://a.test/path' }, 'ALLOWED_ORIGINS'],
])('rejects %p naming the variable', (env, name) => {
    expect(() => loadConfig(env, '/repo')).toThrow(name);
});

test('reads the env file when present and tolerates its absence', () => {
    withTempDir((dir) => {
        expect(readEnvFile(dir)).toEqual({});
        writeFileSync(join(dir, '.env'), 'PORT=4000\nOPENROUTER_API_KEY=\n');
        expect(readEnvFile(dir)).toEqual({ PORT: '4000', OPENROUTER_API_KEY: '' });
    });
});

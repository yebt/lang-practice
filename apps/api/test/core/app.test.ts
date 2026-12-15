import { describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyChanges, errorResponseSchema, statusSchema } from '@lp/contracts';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { AiError } from '../../src/ai/errors';
import { createTestApp, withTempDir } from './helpers';

const errorOf = async (response: Response) =>
    errorResponseSchema.parse(await response.json()).error;

describe('status', () => {
    test('reports whether AI is available', async () => {
        const off = await createTestApp().app.request('/api/status');
        expect(statusSchema.parse(await off.json())).toEqual({ isAiEnabled: false, model: null });
        const current = { isAiEnabled: true, model: 'x/y' };
        const { app } = createTestApp({ ai: { status: () => current, routes: () => new Hono() } });
        expect(await (await app.request('/api/status')).json()).toEqual(current);
        current.model = 'x/z';
        expect(await (await app.request('/api/status')).json()).toEqual(current);
    });
});

describe('errors', () => {
    const failing = (error: unknown) =>
        createTestApp({
            ai: {
                status: () => ({ isAiEnabled: true, model: 'm' }),
                routes: () =>
                    new Hono().post('/fail', () => {
                        throw error;
                    }),
            },
        }).post('/api/ai/fail', {});

    test('maps AiError to its own code and status', async () => {
        const response = await failing(new AiError('ai_rate_limited', 429, 'Slow down'));
        expect(response.status).toBe(429);
        expect(await errorOf(response)).toEqual({ code: 'ai_rate_limited', message: 'Slow down' });
    });

    test('maps HTTPException', async () => {
        const response = await failing(new HTTPException(404, { message: 'No such topic' }));
        expect(response.status).toBe(404);
        expect(await errorOf(response)).toEqual({ code: 'not_found', message: 'No such topic' });
    });

    test('hides unexpected errors', async () => {
        const log = spyOn(console, 'error').mockImplementation(() => {});
        const response = await failing(new Error('SQLITE secret /home/me'));
        expect(response.status).toBe(500);
        const error = await errorOf(response);
        expect(error.code).toBe('internal');
        expect(error.message).not.toContain('secret');
        expect(log).toHaveBeenCalled();
        log.mockRestore();
    });

    test.each([
        ['malformed JSON', '{"a":'],
        ['a wrong shape', { serverId: 1 }],
    ])('%s is a validation error', async (_name, body) => {
        const response = await createTestApp().post('/api/sync', body);
        expect(response.status).toBe(400);
        expect((await errorOf(response)).code).toBe('validation');
    });

    test('unknown API routes answer JSON 404', async () => {
        const { app } = createTestApp();
        for (const path of ['/api', '/api/nope', '/api/nope/deeper']) {
            const response = await app.request(path);
            expect(response.status).toBe(404);
            expect((await errorOf(response)).code).toBe('not_found');
        }
    });
});

describe('origin rules', () => {
    const body = { serverId: null, cursor: 0, changes: emptyChanges() };
    const statusFor = async (headers: Record<string, string>) =>
        (await createTestApp().post('/api/sync', body, headers)).status;

    test.each([
        ['no origin (curl)', {}, 200],
        ['same origin', { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }, 200],
        [
            'same origin on the LAN',
            { host: '192.168.1.5:3000', origin: 'http://192.168.1.5:3000' },
            200,
        ],
        ['the Vite dev server', { host: '127.0.0.1:3000', origin: 'http://localhost:5173' }, 200],
        ['a foreign site', { host: '127.0.0.1:3000', origin: 'https://evil.test' }, 403],
        ['another local port', { host: 'localhost:3000', origin: 'http://localhost:8080' }, 403],
        ['an opaque origin', { host: 'localhost:3000', origin: 'null' }, 403],
        ['a rebound domain', { host: 'evil.test:3000', origin: 'http://evil.test:3000' }, 403],
        ['a loopback lookalike', { host: '127.0.0.1.evil.test' }, 403],
        ['a malformed host', { host: 'a b' }, 403],
        ['IPv6 loopback', { host: '[::1]:3000', origin: 'http://[::1]:3000' }, 200],
    ])('%s', async (_name, headers, status) => {
        expect(await statusFor(headers as Record<string, string>)).toBe(status);
    });

    test('a rebound domain cannot read either', async () => {
        const { app } = createTestApp();
        const response = await app.request('/api/status', { headers: { host: 'evil.test' } });
        expect(response.status).toBe(403);
    });

    test('CORS headers only for allowed origins', async () => {
        const { app } = createTestApp({ allowedOrigins: ['capacitor://localhost'] });
        const preflight = (origin: string) =>
            app.request('/api/sync', {
                method: 'OPTIONS',
                headers: { origin, 'access-control-request-method': 'POST' },
            });
        const allowed = await preflight('capacitor://localhost');
        expect(allowed.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');
        const foreign = await preflight('https://evil.test');
        expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
    });

    test('allowed origins may use every method of the settings', async () => {
        const { app } = createTestApp();
        for (const method of ['PUT', 'DELETE']) {
            const response = await app.request('/api/settings/api-key', {
                method: 'OPTIONS',
                headers: {
                    origin: 'http://localhost:5173',
                    'access-control-request-method': method,
                },
            });
            expect(response.headers.get('access-control-allow-methods')).toContain(method);
        }
    });

    test('an error answer is still readable by an allowed origin', async () => {
        const { post } = createTestApp({ allowedOrigins: ['https://localhost'] });
        const response = await post('/api/sync', '{', { origin: 'https://localhost' });
        expect(response.status).toBe(400);
        expect(response.headers.get('access-control-allow-origin')).toBe('https://localhost');
    });

    test('the hosts of allowed origins and the configured host are valid hosts', async () => {
        const { app } = createTestApp({ host: 'box.lan', allowedOrigins: ['https://my.app'] });
        for (const host of ['box.lan:3000', 'my.app']) {
            expect((await app.request('/api/status', { headers: { host } })).status).toBe(200);
        }
    });
});

describe('web app', () => {
    const withWeb = (run: (app: Hono, dir: string) => Promise<void>) =>
        withTempDir(async (dir) => {
            const webRoot = join(dir, 'dist');
            mkdirSync(join(webRoot, 'assets'), { recursive: true });
            writeFileSync(join(webRoot, 'index.html'), '<h1>app</h1>');
            writeFileSync(join(webRoot, 'sw.js'), 'self');
            writeFileSync(join(webRoot, 'assets/app-abc123.js'), 'code');
            writeFileSync(join(dir, 'secret.txt'), 'secret');
            await run(createTestApp({ webRoot }).app as unknown as Hono, dir);
        });

    test('serves files with their type and cache policy', () =>
        withWeb(async (app) => {
            const asset = await app.request('/assets/app-abc123.js');
            expect(await asset.text()).toBe('code');
            expect(asset.headers.get('content-type')).toContain('javascript');
            expect(asset.headers.get('cache-control')).toContain('immutable');
            for (const path of ['/', '/index.html', '/sw.js']) {
                const response = await app.request(path);
                expect(response.status).toBe(200);
                expect(response.headers.get('cache-control')).toBe('no-cache');
            }
        }));

    test('falls back to index.html for client routes only', () =>
        withWeb(async (app) => {
            const page = await app.request('/lesson/abc');
            expect(page.status).toBe(200);
            expect(page.headers.get('content-type')).toContain('text/html');
            expect(page.headers.get('cache-control')).toBe('no-cache');
            expect((await app.request('/api/nope')).status).toBe(404);
            expect((await app.request('/lesson/abc', { method: 'POST' })).status).toBe(404);
            // A stale chunk must fail instead of being parsed as HTML.
            expect((await app.request('/assets/gone-1.js')).status).toBe(404);
        }));

    test('never leaves the web root', () =>
        withWeb(async (app) => {
            for (const path of [
                '/../secret.txt',
                '/%2e%2e/secret.txt',
                '/..%2fsecret.txt',
                '/assets/..%2f..%2fsecret.txt',
                '/..%5csecret.txt',
                '//secret.txt',
            ]) {
                const response = await app.request(`http://localhost${path}`);
                expect(await response.text()).not.toContain('secret');
            }
        }));

    test('without a build it answers 404', async () => {
        expect((await createTestApp().app.request('/')).status).toBe(404);
    });
});

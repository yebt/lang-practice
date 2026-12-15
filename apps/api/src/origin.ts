import { isIP } from 'node:net';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Without a login, the browser is the only thing between any website and this API:
 * - Host: a rebound domain resolves to this machine but still sends its own name. Addresses
 *   cannot be rebound, so every IP literal is fine, which keeps LAN use working.
 * - Origin: other sites may not write. Reads are covered by the absence of CORS headers.
 */
export function guardOrigin({ host, allowedOrigins }: { host: string; allowedOrigins: string[] }) {
    const hosts = new Set(['localhost', host, ...allowedOrigins.map((o) => new URL(o).hostname)]);
    const isTrustedHost = (hostname: string) =>
        hosts.has(hostname) || isIP(hostname.replace(/^\[|\]$/g, '')) !== 0;

    return createMiddleware(async (c, next) => {
        const target = parseUrl(`http://${c.req.header('host') ?? new URL(c.req.url).host}`);
        if (!target || !isTrustedHost(target.hostname)) forbid('Host no permitido.');

        const origin = c.req.header('origin');
        if (origin && !SAFE_METHODS.has(c.req.method) && !allowedOrigins.includes(origin)) {
            const source = /^https?:/.test(origin) ? parseUrl(origin) : null;
            if (source?.host !== target?.host) forbid('Origen no permitido.');
        }
        await next();
    });
}

function parseUrl(url: string): URL | null {
    return URL.canParse(url) ? new URL(url) : null;
}

function forbid(message: string): never {
    throw new HTTPException(403, { message });
}

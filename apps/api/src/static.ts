import { join } from 'node:path';
import type { MiddlewareHandler } from 'hono';
import { serveStatic } from 'hono/serve-static';

/** Serves the built web app; `serveStatic` rejects paths that leave the root. */
export function webApp(root: string): MiddlewareHandler[] {
    const assets = join(root, 'assets/');
    const getContent = async (path: string) => {
        const file = Bun.file(path);
        return (await file.exists()) ? file.stream() : null;
    };
    const onFound: NonNullable<Parameters<typeof serveStatic>[0]['onFound']> = (path, c) => {
        // Only files under assets/ carry a content hash in their name.
        const isHashed = path.startsWith(assets);
        c.header('Cache-Control', isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    };
    const index = serveStatic({ root, path: 'index.html', getContent, onFound });
    return [
        serveStatic({ root, getContent, onFound }),
        // A missing chunk must be a 404: as HTML it would be a confusing module error.
        (c, next) => (c.req.path.startsWith('/assets/') ? next() : index(c, next)),
    ];
}

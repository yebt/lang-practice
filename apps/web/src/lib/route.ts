import { generationKindSchema, type GenerationKind } from '@lp/contracts';

export type Route =
    | { screen: 'home' }
    | { screen: 'vocabulary'; topicId: string | null }
    | { screen: 'entry'; entryId: string | null }
    | { screen: 'practice'; lessonId: string }
    | { screen: 'topics' }
    | { screen: 'topic'; topicId: string; kind: GenerationKind }
    | { screen: 'import' }
    | { screen: 'mistakes' }
    | { screen: 'settings' };

/** Hash addresses need no server rewrites, so they also work offline and inside Capacitor. */
export const href = {
    home: '#/',
    vocabulary: (topicId?: string) => `#/vocabulario${topicId ? `?tema=${topicId}` : ''}`,
    newEntry: '#/vocabulario/nueva',
    entry: (id: string) => `#/vocabulario/${id}`,
    practice: (lessonId: string) => `#/practica/${lessonId}`,
    topics: '#/temas',
    topic: (id: string, kind: GenerationKind = 'lesson') => `#/temas/${id}?tipo=${kind}`,
    import: '#/importar',
    mistakes: '#/errores',
    settings: '#/ajustes',
};

export function parseRoute(hash: string): Route {
    const [path = '', search = ''] = hash.replace(/^#\/?/, '').split('?');
    const query = new URLSearchParams(search);
    const [section, rawId] = path.split('/');
    const id = decode(rawId);
    switch (section) {
        case 'vocabulario':
            if (id === null) return { screen: 'vocabulary', topicId: query.get('tema') };
            return { screen: 'entry', entryId: id === 'nueva' ? null : id };
        case 'practica':
            return id === null ? { screen: 'home' } : { screen: 'practice', lessonId: id };
        case 'temas': {
            if (!rawId) return { screen: 'topics' };
            if (id === null) return { screen: 'home' };
            const kind = generationKindSchema.safeParse(query.get('tipo'));
            return { screen: 'topic', topicId: id, kind: kind.success ? kind.data : 'lesson' };
        }
        case 'importar':
            return { screen: 'import' };
        case 'errores':
            return { screen: 'mistakes' };
        case 'ajustes':
            return { screen: 'settings' };
        default:
            return { screen: 'home' };
    }
}

function decode(segment: string | undefined): string | null {
    if (!segment) return null;
    try {
        return decodeURIComponent(segment);
    } catch {
        return null;
    }
}

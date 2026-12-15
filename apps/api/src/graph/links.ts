import type { Changes, NodeType, TableName } from '@lp/contracts';

export const NODE_TABLES = {
    topic: 'topics',
    concept: 'concepts',
    entry: 'entries',
    sense: 'senses',
    exercise: 'exercises',
} as const satisfies Record<NodeType, TableName>;

export interface Link {
    from: readonly [NodeType, string];
    to: readonly [NodeType, string];
    relation: string;
}

type LinkSources = { [T in TableName]?: (row: Changes[T][number]) => Link[] };

/** Graph edges each row contributes: its references, or the row itself for `edges`. */
const LINKS: LinkSources = {
    concepts: (c) => [link(['concept', c.id], 'part_of', ['topic', c.topicId])],
    senses: (s) => [
        link(['sense', s.id], 'sense_of', ['entry', s.entryId]),
        ...s.topicIds.map((id) => link(['sense', s.id], 'about', ['topic', id])),
        ...s.conceptIds.map((id) => link(['sense', s.id], 'covers', ['concept', id])),
    ],
    exercises: (x) => [
        ...x.topicIds.map((id) => link(['exercise', x.id], 'about', ['topic', id])),
        ...x.conceptIds.map((id) => link(['exercise', x.id], 'covers', ['concept', id])),
        ...x.senseIds.map((id) => link(['exercise', x.id], 'practises', ['sense', id])),
    ],
    edges: (e) => [link([e.fromType, e.fromId], e.relation, [e.toType, e.toId])],
};

export function linksOf<T extends TableName>(table: T, row: Changes[T][number]): Link[] {
    return LINKS[table]?.(row) ?? [];
}

function link(from: Link['from'], relation: string, to: Link['to']): Link {
    return { from, to, relation };
}

import type { Database } from 'bun:sqlite';
import type { Changes, GraphResponse, NodeType } from '@lp/contracts';
import { NODE_TABLES } from './links';

const MAX_NODES = 200;

type Edge = GraphResponse['edges'][number];
interface NodeRow {
    type: NodeType;
    id: string;
    depth: number;
    body: string;
}

const tableOf = (type: string) =>
    `case ${type} ${Object.entries(NODE_TABLES)
        .map(([node, table]) => `when '${node}' then '${table}'`)
        .join(' ')} end`;

const isLive = (type: string, id: string) => `exists (
    select 1 from rows r
    where r.table_name = ${tableOf(type)} and r.user_id = $userId and r.id = ${id}
        and r.deleted_at is null)`;

/**
 * Undirected and breadth first. `union` discards repeated (node, depth) pairs, so cycles end
 * with the depth, and a node appears at most once per depth: the row limit below always leaves
 * room for MAX_NODES distinct nodes, the nearest ones.
 */
const NODES_SQL = `
    with recursive walk (type, id, depth) as (
        select $type, $id, 0 where ${isLive('$type', '$id')}
        union
        select l.to_type, l.to_id, w.depth + 1
        from walk w cross join links l
            on l.user_id = $userId and l.from_type = w.type and l.from_id = w.id
        where w.depth < $depth and ${isLive('l.to_type', 'l.to_id')}
        union
        select l.from_type, l.from_id, w.depth + 1
        from walk w cross join links l
            on l.user_id = $userId and l.to_type = w.type and l.to_id = w.id
        where w.depth < $depth and ${isLive('l.from_type', 'l.from_id')}
        limit $maxRows
    ),
    nearest as (
        select type, id, min(depth) as depth from walk
        group by type, id order by 3, type, id limit $maxNodes
    )
    select n.type, n.id, n.depth, r.body
    from nearest n
    join rows r on r.table_name = ${tableOf('n.type')} and r.user_id = $userId and r.id = n.id
    order by n.depth, n.type, n.id`;

const EDGES_SQL = `
    with node as (select value ->> 0 as type, value ->> 1 as id from json_each($nodes))
    select distinct l.from_type as fromType, l.from_id as fromId,
        l.to_type as toType, l.to_id as toId, l.relation
    from node a
    cross join links l on l.user_id = $userId and l.from_type = a.type and l.from_id = a.id
    where (l.to_type, l.to_id) in (select type, id from node)`;

const LABELS: { [T in NodeType]: (row: Changes[(typeof NODE_TABLES)[T]][number]) => string } = {
    topic: (t) => t.name,
    concept: (c) => c.label,
    entry: (e) => e.english,
    sense: (s) => s.translations.join(', '),
    exercise: (x) => x.prompt,
};

/** Null when the start node does not exist or is deleted. */
export function exploreGraph(
    db: Database,
    userId: string,
    start: { type: NodeType; id: string },
    depth: number,
): GraphResponse | null {
    const rows = db.query<NodeRow, Record<string, string | number>>(NODES_SQL).all({
        ...start,
        userId,
        depth,
        maxRows: MAX_NODES * (depth + 1),
        maxNodes: MAX_NODES,
    });
    if (rows.length === 0) return null;
    const edges = db
        .query<Edge, Record<string, string>>(EDGES_SQL)
        .all({ userId, nodes: JSON.stringify(rows.map((n) => [n.type, n.id])) });
    return {
        nodes: rows.map(({ type, id, depth, body }) => ({
            type,
            id,
            label: LABELS[type](JSON.parse(body) as never),
            depth,
        })),
        edges,
    };
}

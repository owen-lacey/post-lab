import type { CanvasNode, ConnectorEdge } from './to-flow';

/** The item IDs in a link's `?item=<id>,<id>` query, or `undefined` when it names none. */
export function parseItemLink(search: string): string[] | undefined {
  const ids = (new URLSearchParams(search).get('item') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
  return ids.length > 0 ? ids : undefined;
}

export interface ResolvedItemLink {
  /** Nodes to fit and select: linked items, and the two ends of linked connectors. */
  nodeIds: string[];
  /** Linked IDs that are on the board as neither an item nor a connector. */
  missing: string[];
}

/** Matches a link's IDs to the board on screen. */
export function resolveItemLink(
  ids: string[],
  nodes: CanvasNode[],
  edges: ConnectorEdge[],
): ResolvedItemLink {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgesById = new Map(edges.map((edge) => [edge.id, edge]));
  const found = new Set<string>();
  const missing: string[] = [];
  for (const id of ids) {
    const edge = edgesById.get(id);
    if (nodeIds.has(id)) found.add(id);
    else if (edge !== undefined) [edge.source, edge.target].forEach((end) => found.add(end));
    else missing.push(id);
  }
  return { nodeIds: [...found], missing };
}

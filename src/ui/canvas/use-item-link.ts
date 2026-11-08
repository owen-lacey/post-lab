import { useNodesInitialized, useReactFlow, type NodeChange } from '@xyflow/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { parseItemLink, resolveItemLink } from './item-link';
import type { CanvasNode, ConnectorEdge } from './to-flow';
import { formatViewportHash } from './viewport-hash';

/**
 * Opens a `?item=<id>,<id>` link: once the nodes are measured, fits the linked items and selects
 * them, then swaps the query for the viewport hash so a refresh stays where the board is (D26).
 * Returns whether the page was opened from a link.
 */
export function useItemLink(
  nodes: CanvasNode[],
  edges: ConnectorEdge[],
  onNodesChange: (changes: NodeChange<CanvasNode>[]) => void,
): boolean {
  const { fitView, getViewport } = useReactFlow<CanvasNode, ConnectorEdge>();
  const initialized = useNodesInitialized();
  const [ids] = useState(() => parseItemLink(window.location.search));
  const opened = useRef(false);

  useEffect(() => {
    if (ids === undefined || !initialized || opened.current) return;
    opened.current = true;
    const { nodeIds, missing } = resolveItemLink(ids, nodes, edges);
    if (missing.length > 0) toast.warning(`Not on the board: ${missing.join(', ')}`);
    onNodesChange(nodeIds.map((id) => ({ type: 'select', id, selected: true })));
    const fitNodes = nodeIds.length > 0 ? nodeIds.map((id) => ({ id })) : undefined;
    void fitView({ nodes: fitNodes, maxZoom: 1 }).then(() => {
      history.replaceState(null, '', window.location.pathname + formatViewportHash(getViewport()));
    });
  }, [ids, initialized, nodes, edges, onNodesChange, fitView, getViewport]);

  return ids !== undefined;
}

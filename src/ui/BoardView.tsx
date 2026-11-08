import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeChange,
  type IsValidConnection,
  type NodeChange,
  type OnConnect,
  type OnDelete,
  type OnNodeDrag,
  type XYPosition,
} from '@xyflow/react';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { newItemId } from '@/lib/ids';
import { cn } from '@/lib/utils';
import type { Board } from '../shared/board';
import type { StrokePoint } from '../shared/strokes-file';
import { useBoard } from './board-context';
import { DrawLayer } from './canvas/DrawLayer';
import { mergeEdges, mergeNodes } from './canvas/merge';
import { newConnector } from './canvas/new-item';
import { edgeTypes, nodeTypes } from './canvas/node-types';
import { frameBoxes, placeDropped, placementChanged } from './canvas/placement';
import { moveStrokes, withoutStrokes } from './canvas/stroke-edits';
import {
  isItemNode,
  isStrokeNode,
  toFlow,
  type CanvasNode,
  type ConnectorEdge,
  type ItemNode,
  type PositionedItem,
} from './canvas/to-flow';
import { useArrivals } from './canvas/use-arrivals';
import { useClipboard } from './canvas/use-clipboard';
import { useDrawing } from './canvas/use-drawing';
import { useImageDrop } from './canvas/use-image-drop';
import { useItemLink } from './canvas/use-item-link';
import { formatViewportHash, parseViewportHash } from './canvas/viewport-hash';
import { ProblemsPanel } from './ProblemsPanel';
import { CreateToolbar, type PendingItem } from './toolbar/CreateToolbar';
import { SelectionPicker } from './toolbar/SelectionPicker';
import { useUndoKeys } from './use-undo-keys';

const isValidConnection: IsValidConnection = (connection) =>
  connection.source !== connection.target;

/**
 * Nodes and edges on screen: rebuilt from the board's items and strokes whenever they change,
 * and changed directly by React Flow while the user selects, drags and resizes.
 */
function useFlowState(board: Board) {
  const flow = useMemo(
    () => toFlow(board.items, board.strokes.strokes),
    [board.items, board.strokes],
  );
  const [shown, setShown] = useState(flow);
  const [nodes, setNodes] = useState(flow.nodes);
  const [edges, setEdges] = useState(flow.edges);
  const [selectIds, setSelectIds] = useState<string[] | undefined>(undefined);

  if (flow !== shown) {
    setShown(flow);
    setNodes(mergeNodes(flow.nodes, nodes, selectIds));
    setEdges(mergeEdges(flow.edges, edges));
    setSelectIds(undefined);
  }

  const onNodesChange = (changes: NodeChange<CanvasNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current));
  };
  const onEdgesChange = (changes: EdgeChange<ConnectorEdge>[]) => {
    setEdges((current) => applyEdgeChanges(changes, current));
  };

  return { nodes, edges, onNodesChange, onEdgesChange, selectOnCreate: setSelectIds };
}

/**
 * The toolbar's pending item and where it lands: centred on the next click on the board, inside
 * the frame under it if there is one. Escape cancels.
 */
function usePlacement(nodes: ItemNode[], onPlace: (item: PositionedItem) => void) {
  const { screenToFlowPosition } = useReactFlow();
  const [pending, setPending] = useState<PendingItem | undefined>(undefined);

  useEffect(() => {
    if (pending === undefined) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPending(undefined);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pending]);

  const place = (event: MouseEvent) => {
    if (pending === undefined) return;
    const centre = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const item = pending.make(newItemId(), centre);
    setPending(undefined);
    onPlace(placeDropped(item, { x: item.x, y: item.y, w: item.w, h: item.h }, frameBoxes(nodes)));
  };

  return { pending, setPending, place };
}

interface CanvasProps {
  repo: string;
  board: Board;
  /** Items that appeared on disk, not yet checked for overlaps (D26). */
  arrived: string[];
  placed: (ids: string[]) => void;
}

function Canvas({ repo, board, arrived, placed }: CanvasProps) {
  const { edit, undo, redo, setEditingId } = useBoard();
  const { nodes, edges, onNodesChange, onEdgesChange, selectOnCreate } = useFlowState(board);
  const itemNodes = nodes.filter(isItemNode);
  const drawTool = useDrawing();
  const [startViewport] = useState(() => parseViewportHash(window.location.hash));
  const linked = useItemLink(nodes, edges, onNodesChange);
  useUndoKeys(undo, redo);
  useArrivals(nodes, arrived, placed);

  /** Where each dragged item landed, moved into or out of a frame; unmoved items are left out. */
  const placeDraggedItems = (dragged: ItemNode[]): PositionedItem[] => {
    const moved = new Map(dragged.map((node) => [node.id, node]));
    const current = itemNodes.map((node) => moved.get(node.id) ?? node);
    const positions = new Map<string, XYPosition>(current.map((node) => [node.id, node.position]));
    const frames = frameBoxes(current);
    return dragged.flatMap((node) => {
      const item = node.data.item;
      const parent = node.parentId === undefined ? undefined : positions.get(node.parentId);
      const box = {
        x: node.position.x + (parent?.x ?? 0),
        y: node.position.y + (parent?.y ?? 0),
        w: item.w,
        h: item.h,
      };
      const placed = placeDropped(item, box, frames);
      return placementChanged(item, placed) ? [placed] : [];
    });
  };

  /** A drag of items and strokes together is one edit. */
  const onNodeDragStop: OnNodeDrag<CanvasNode> = (_event, _node, dragged) => {
    const landed = new Map(dragged.filter(isStrokeNode).map((node) => [node.id, node.position]));
    edit({
      saved: placeDraggedItems(dragged.filter(isItemNode)),
      strokes: landed.size > 0 ? moveStrokes(board.strokes, landed) : undefined,
    });
  };

  /** React Flow hands over a deleted frame's children and every connector to what went. */
  const onDelete: OnDelete<CanvasNode, ConnectorEdge> = (removed) => {
    const strokeIds = new Set(removed.nodes.filter(isStrokeNode).map((node) => node.id));
    const items = [...removed.nodes.filter(isItemNode), ...removed.edges];
    edit({
      deleted: items.map((element) => element.id),
      strokes: strokeIds.size > 0 ? withoutStrokes(board.strokes, strokeIds) : undefined,
    });
  };

  const onConnect: OnConnect = (connection) => {
    edit({ saved: [newConnector(newItemId(), connection.source, connection.target)] });
  };

  /** A new item is selected; one whose text is typed on the board opens for editing. */
  const placement = usePlacement(itemNodes, (item) => {
    selectOnCreate([item.id]);
    edit({ saved: [item] });
    if (item.type !== 'cell' && item.type !== 'link') setEditingId(item.id);
  });

  const imageDrop = useImageDrop(itemNodes, (item) => {
    selectOnCreate([item.id]);
    edit({ saved: [item] });
  });

  useClipboard(nodes, (items) => {
    selectOnCreate(items.map((item) => item.id));
    edit({ saved: items });
  });

  /** Picking an item tool puts the pen down, and the pen cancels a pending item. */
  const pickTool = (pending: PendingItem | undefined) => {
    drawTool.setDrawing(false);
    placement.setPending(pending);
  };
  const setDrawing = (drawing: boolean) => {
    placement.setPending(undefined);
    drawTool.setDrawing(drawing);
  };
  const addStroke = (points: StrokePoint[]) => {
    const stroke = { id: newItemId(), ...drawTool.pen, points };
    edit({ strokes: { strokes: [...board.strokes.strokes, stroke] } });
  };

  return (
    <ReactFlow
      colorMode="dark"
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeDragStop={onNodeDragStop}
      onDelete={onDelete}
      onConnect={onConnect}
      isValidConnection={isValidConnection}
      onDragOver={imageDrop.onDragOver}
      onDrop={imageDrop.onDrop}
      onPaneClick={placement.place}
      onNodeClick={placement.place}
      className={cn(placement.pending && 'flow-surfaces:cursor-crosshair!')}
      onNodeDoubleClick={(_event, node) => {
        setEditingId(node.id);
      }}
      onEdgeDoubleClick={(_event, edge) => {
        setEditingId(edge.id);
      }}
      // Like Excalidraw: scrolling pans in both directions; Cmd (Ctrl elsewhere) + scroll and
      // trackpad pinch zoom. React Flow's `zoomActivationKeyCode` default supplies the key.
      panOnScroll
      deleteKeyCode={['Backspace', 'Delete']}
      zoomOnDoubleClick={false}
      minZoom={0.1}
      defaultViewport={linked ? undefined : startViewport}
      fitView={!linked && startViewport === undefined}
      onMoveEnd={(_event, viewport) => {
        history.replaceState(null, '', formatViewportHash(viewport));
      }}
    >
      <Background />
      {drawTool.drawing && <DrawLayer pen={drawTool.pen} onStroke={addStroke} />}
      <Controls showInteractive={false} />
      <Panel position="top-left">
        <h1 className="font-heading text-lg font-semibold">{repo}</h1>
      </Panel>
      <Panel position="top-center">
        <CreateToolbar
          active={placement.pending?.tool}
          onPick={pickTool}
          drawing={drawTool.drawing}
          onDraw={setDrawing}
        />
      </Panel>
      <Panel position="top-right">
        <ProblemsPanel problems={board.problems} />
      </Panel>
      <Panel position="bottom-center">
        <SelectionPicker
          nodes={nodes}
          strokes={board.strokes}
          pen={drawTool.drawing ? drawTool.pen : undefined}
          onPenChange={drawTool.setPen}
        />
      </Panel>
    </ReactFlow>
  );
}

/** The board: pan, zoom and edit. Every edit is saved to the item's file. */
export function BoardView(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

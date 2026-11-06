import { useEffect } from 'react';
import { useBoard } from '../board-context';
import { placeArrivals, sceneBoxes } from './arrivals';
import { isItemNode, type CanvasNode } from './to-flow';

/**
 * Moves items that appeared on disk off any item they overlap, once every item has been measured
 * (D26). The move is one undoable edit, so Cmd+Z puts them back where they were written.
 */
export function useArrivals(
  nodes: CanvasNode[],
  arrived: string[],
  placed: (ids: string[]) => void,
): void {
  const { edit } = useBoard();

  useEffect(() => {
    if (arrived.length === 0) return;
    const items = nodes.filter(isItemNode);
    const boxes = sceneBoxes(items);
    if (boxes === undefined) return;
    placed(arrived);
    const moved = new Map(placeArrivals(boxes, new Set(arrived)).map((box) => [box.id, box]));
    if (moved.size === 0) return;
    edit({
      saved: items.flatMap((node) => {
        const box = moved.get(node.id);
        return box === undefined ? [] : [{ ...node.data.item, x: box.x, y: box.y }];
      }),
    });
  }, [nodes, arrived, placed, edit]);
}

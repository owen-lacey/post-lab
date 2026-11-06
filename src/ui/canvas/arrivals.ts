import type { XYPosition } from '@xyflow/react';
import { ITEM_GAP } from '../../shared/board';
import type { Box } from './placement';
import type { ItemNode } from './to-flow';

/** An item's box as drawn. Items with the same `scope` (frame ID, or none) share coordinates. */
export interface SceneBox extends Box {
  id: string;
  scope: string | undefined;
}

/** Whether the boxes overlap, or come within `gap` of each other. Touching is not overlapping. */
function overlaps(a: Box, b: Box, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
  );
}

function distance(from: Box, to: XYPosition): number {
  return (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
}

/**
 * The free position nearest to `box`, keeping `ITEM_GAP` from every obstacle. The nearest
 * position has each coordinate either unchanged or `ITEM_GAP` from an obstacle's edge, so only
 * those are tried. Right of the rightmost obstacle is always free.
 */
function nearestFree(box: Box, obstacles: Box[]): XYPosition {
  const xs = [box.x, ...obstacles.flatMap((o) => [o.x + o.w + ITEM_GAP, o.x - ITEM_GAP - box.w])];
  const ys = [box.y, ...obstacles.flatMap((o) => [o.y + o.h + ITEM_GAP, o.y - ITEM_GAP - box.h])];
  const candidates = xs.flatMap((x) => ys.map((y) => ({ x, y })));
  // Equally near: further right, then further down, as a board reads.
  candidates.sort((a, b) => distance(box, a) - distance(box, b) || b.x - a.x || b.y - a.y);
  const free = candidates.find(
    (at) => !obstacles.some((o) => overlaps({ ...box, ...at }, o, ITEM_GAP)),
  );
  if (free === undefined) throw new Error('No free position right of every obstacle.');
  return free;
}

function boundsOf(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** Moves arrivals that hit a settled item together, keeping their layout. */
function shiftGroup(arrivals: SceneBox[], settled: SceneBox[]): SceneBox[] {
  if (!arrivals.some((a) => settled.some((s) => overlaps(a, s)))) return arrivals;
  const bounds = boundsOf(arrivals);
  const to = nearestFree(bounds, settled);
  return arrivals.map((a) => ({ ...a, x: a.x + to.x - bounds.x, y: a.y + to.y - bounds.y }));
}

/** Moves each arrival that still overlaps something, top to bottom, left to right. */
function separate(arrivals: SceneBox[], settled: SceneBox[]): SceneBox[] {
  const ordered = arrivals.toSorted((a, b) => a.y - b.y || a.x - b.x);
  const placed: SceneBox[] = [];
  for (const arrival of ordered) {
    const taken = [...settled, ...placed];
    const hit = taken.some((box) => overlaps(arrival, box));
    placed.push(hit ? { ...arrival, ...nearestFree(arrival, taken) } : arrival);
  }
  return placed;
}

/**
 * Every item's box at its rendered size, which for a cell includes its outputs; none until React
 * Flow has measured every item.
 */
export function sceneBoxes(nodes: ItemNode[]): SceneBox[] | undefined {
  const boxes = nodes.map((node) => {
    const { width, height } = node.measured ?? {};
    if (width === undefined || height === undefined) return undefined;
    return { id: node.id, scope: node.parentId, ...node.position, w: width, h: height };
  });
  return boxes.every((box) => box !== undefined) ? boxes : undefined;
}

/**
 * Where items that appeared on disk go so that they overlap nothing (D26). Each scope (top level,
 * or one frame's children) is placed on its own. Arrivals that hit an item already on the board
 * move as one group to the nearest free space; any arrival that then still overlaps another moves
 * on its own. Returns the arrivals that moved, at whole-pixel positions.
 */
export function placeArrivals(boxes: SceneBox[], arrived: ReadonlySet<string>): SceneBox[] {
  const scopes = Map.groupBy(boxes, (box) => box.scope);
  return [...scopes.values()].flatMap((scope) => {
    const arrivals = scope.filter((box) => arrived.has(box.id));
    if (arrivals.length === 0) return [];
    const settled = scope.filter((box) => !arrived.has(box.id));
    const before = new Map(arrivals.map((box) => [box.id, box]));
    return separate(shiftGroup(arrivals, settled), settled)
      .map((box) => ({ ...box, x: Math.round(box.x), y: Math.round(box.y) }))
      .filter((box) => box.x !== before.get(box.id)?.x || box.y !== before.get(box.id)?.y);
  });
}

import type { XYPosition } from '@xyflow/react';
import { z } from 'zod';
import { noteSchema, shapeSchema, textSchema } from '../../shared/schemas';
import { placeDropped, type FrameBox } from './placement';
import type { CanvasNode, ItemNode, PositionedItem } from './to-flow';

/** The clipboard type a copy is put under (D18). */
export const CLIP_TYPE = 'application/x-post-lab+json';

/**
 * A copied item: its frontmatter and body at an absolute position. Unlike the item schemas these
 * are not strict, so parsing an item drops its `id` and `frame`.
 */
const NOT_COPIED = { frame: true } as const;
const BODY = { body: z.string() };

const clipSchema = z
  .array(
    z.discriminatedUnion('type', [
      z.object(noteSchema.shape).omit(NOT_COPIED).extend(BODY),
      z.object(textSchema.shape).omit(NOT_COPIED).extend(BODY),
      z.object(shapeSchema.shape).omit(NOT_COPIED).extend(BODY),
    ]),
  )
  .min(1);

export type ClipItem = z.infer<typeof clipSchema>[number];

type CopyableNode = Extract<ItemNode, { type: 'note' | 'text' | 'shape' }>;

function isCopyable(node: CanvasNode): node is CopyableNode {
  return node.type === 'note' || node.type === 'text' || node.type === 'shape';
}

/** The item at its absolute position: a frame's child is positioned relative to the frame. */
function absolute(item: CopyableNode['data']['item'], frames: Map<string, XYPosition>) {
  const frame = item.frame === undefined ? undefined : frames.get(item.frame);
  if (frame === undefined) return item;
  return { ...item, x: item.x + frame.x, y: item.y + frame.y };
}

/** The selected notes, text boxes and shapes, as they go on the clipboard; empty when none are. */
export function copiedItems(nodes: CanvasNode[]): ClipItem[] {
  const frames = new Map(
    nodes.filter((node) => node.type === 'frame').map((node) => [node.id, node.position]),
  );
  const items = nodes
    .filter((node) => node.selected === true)
    .filter(isCopyable)
    .map((node) => absolute(node.data.item, frames));
  return items.length === 0 ? [] : clipSchema.parse(items);
}

/** The items on the clipboard, or undefined when it holds something that is not a copy. */
export function parseClip(text: string): ClipItem[] | undefined {
  try {
    const parsed = clipSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The clip's items as new items with IDs from `newId`, the group centred on `centre`, each in the
 * frame under it.
 */
export function pastedItems(
  clip: ClipItem[],
  centre: XYPosition,
  frames: FrameBox[],
  newId: () => string,
): PositionedItem[] {
  const left = Math.min(...clip.map((item) => item.x));
  const top = Math.min(...clip.map((item) => item.y));
  const right = Math.max(...clip.map((item) => item.x + item.w));
  const bottom = Math.max(...clip.map((item) => item.y + item.h));
  const dx = Math.round(centre.x - (left + right) / 2);
  const dy = Math.round(centre.y - (top + bottom) / 2);
  return clip.map((copied) => {
    const item = { ...copied, id: newId() };
    const box = { x: copied.x + dx, y: copied.y + dy, w: copied.w, h: copied.h };
    return placeDropped(item, box, frames);
  });
}

import { describe, expect, it } from 'vitest';
import type { Item } from '../../shared/schemas';
import { copiedItems, parseClip, pastedItems, type ClipItem } from './clipboard';
import { toFlow, type CanvasNode } from './to-flow';

function counter() {
  let next = 0;
  return () => `new${String(++next).padStart(5, '0')}`;
}

const items: Item[] = [
  { type: 'frame', x: 100, y: 200, w: 400, h: 300, id: 'frame001', body: '' },
  {
    type: 'note',
    x: 10,
    y: 20,
    w: 240,
    h: 180,
    z: 2,
    frame: 'frame001',
    color: 'pink',
    size: 'l',
    align: 'left',
    id: 'note0001',
    body: 'Hello',
  },
  {
    type: 'shape',
    x: 600,
    y: 0,
    w: 160,
    h: 120,
    shape: 'diamond',
    color: 'blue',
    id: 'shape001',
    body: 'Decide',
  },
  { type: 'cell', x: 0, y: 900, w: 640, h: 480, command: 'ls', id: 'cell0001', body: '' },
];

function selectedNodes(ids: string[]): CanvasNode[] {
  return toFlow(items, []).nodes.map((node) => ({ ...node, selected: ids.includes(node.id) }));
}

describe('copiedItems', () => {
  it('copies selected notes, text and shapes with their styling, at absolute positions', () => {
    // In draw order: the note has the higher z.
    expect(copiedItems(selectedNodes(['note0001', 'shape001']))).toEqual([
      {
        type: 'shape',
        x: 600,
        y: 0,
        w: 160,
        h: 120,
        shape: 'diamond',
        color: 'blue',
        body: 'Decide',
      },
      {
        type: 'note',
        x: 110,
        y: 220,
        w: 240,
        h: 180,
        z: 2,
        color: 'pink',
        size: 'l',
        align: 'left',
        body: 'Hello',
      },
    ]);
  });

  it('leaves out frames, cells and unselected items', () => {
    expect(copiedItems(selectedNodes(['frame001', 'cell0001']))).toEqual([]);
  });
});

describe('parseClip', () => {
  const clip = copiedItems(selectedNodes(['note0001', 'shape001']));

  it('reads back what a copy wrote', () => {
    expect(parseClip(JSON.stringify(clip))).toEqual(clip);
  });

  it('refuses anything that is not a copy of notes, text or shapes', () => {
    expect(parseClip('not json')).toBeUndefined();
    expect(parseClip('[]')).toBeUndefined();
    expect(parseClip(JSON.stringify([{ ...items[3], id: undefined }]))).toBeUndefined();
    expect(parseClip(JSON.stringify([{ ...clip[0], color: 'teal' }]))).toBeUndefined();
  });
});

describe('pastedItems', () => {
  const clip: ClipItem[] = [
    { type: 'note', x: 0, y: 0, w: 100, h: 100, color: 'green', body: 'a' },
    { type: 'text', x: 200, y: 100, w: 100, h: 50, size: 's', body: 'b' },
  ];

  it('centres the group on the point, keeping its layout and styling, with new IDs', () => {
    const pasted = pastedItems(clip, { x: 1000, y: 1000 }, [], counter());
    expect(pasted).toMatchObject([
      { id: 'new00001', type: 'note', x: 850, y: 925, w: 100, h: 100, color: 'green', body: 'a' },
      { id: 'new00002', type: 'text', x: 1050, y: 1025, w: 100, h: 50, size: 's', body: 'b' },
    ]);
  });

  it('puts an item whose centre lands in a frame inside it', () => {
    const frame = { id: 'frame001', x: 800, y: 900, w: 200, h: 200 };
    const [note, text] = pastedItems(clip, { x: 1000, y: 1000 }, [frame], counter());
    expect(note).toMatchObject({ x: 50, y: 25, frame: 'frame001' });
    expect(text).toMatchObject({ x: 1050, y: 1025, frame: undefined });
  });
});

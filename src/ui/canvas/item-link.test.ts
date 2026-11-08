import { describe, expect, it } from 'vitest';
import type { Item } from '../../shared/schemas';
import { parseItemLink, resolveItemLink } from './item-link';
import { toFlow } from './to-flow';

describe('parseItemLink', () => {
  it.each(['', '?', '?item=', '?item=,%20,', '?other=note0001'])('finds no IDs in %j', (search) => {
    expect(parseItemLink(search)).toBeUndefined();
  });

  it('reads one ID or a comma list, ignoring spaces and empty entries', () => {
    expect(parseItemLink('?item=note0001')).toEqual(['note0001']);
    expect(parseItemLink('?item=note0001,%20frame001,,')).toEqual(['note0001', 'frame001']);
  });
});

describe('resolveItemLink', () => {
  const base = { x: 0, y: 0, w: 100, h: 50, body: '' };
  const items: Item[] = [
    { ...base, id: 'note0001', type: 'note' },
    { ...base, id: 'frame001', type: 'frame' },
    { ...base, id: 'note0002', type: 'note', frame: 'frame001' },
    { id: 'conn0001', type: 'connector', from: 'note0001', to: 'note0002', body: '' },
  ];
  const { nodes, edges } = toFlow(items, []);

  it('keeps items, including ones inside a frame', () => {
    expect(resolveItemLink(['note0002', 'frame001'], nodes, edges)).toEqual({
      nodeIds: ['note0002', 'frame001'],
      missing: [],
    });
  });

  it('turns a connector into the items at its ends, without repeats', () => {
    expect(resolveItemLink(['note0001', 'conn0001'], nodes, edges)).toEqual({
      nodeIds: ['note0001', 'note0002'],
      missing: [],
    });
  });

  it('lists IDs that are not on the board', () => {
    expect(resolveItemLink(['gone0001', 'note0001', 'nonsense'], nodes, edges)).toEqual({
      nodeIds: ['note0001'],
      missing: ['gone0001', 'nonsense'],
    });
  });
});

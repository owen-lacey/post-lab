import { describe, expect, it } from 'vitest';
import type { Board } from '../shared/board';
import type { Item } from '../shared/schemas';
import { applyEvent, initialSyncState, reduceSync, type SyncAction } from './board-state';

const note = (id: string, body = ''): Item => ({ type: 'note', x: 0, y: 0, w: 1, h: 1, id, body });

const board = (items: Item[] = []): Board => ({
  items,
  strokes: { strokes: [] },
  problems: [],
  outputs: {},
  data: {},
});

describe('applyEvent', () => {
  it('replaces a changed item in place and keeps the others', () => {
    const first = note('aaaa0001');
    const before = board([first, note('aaaa0002')]);
    const after = applyEvent(before, { type: 'item', item: note('aaaa0002', 'x') });
    expect(after.items).toEqual([first, note('aaaa0002', 'x')]);
    expect(after.items[0]).toBe(first);
  });

  it('adds new items and removes deleted ones', () => {
    const added = applyEvent(board(), { type: 'item', item: note('aaaa0001') });
    expect(added.items).toEqual([note('aaaa0001')]);
    expect(applyEvent(added, { type: 'item-removed', id: 'aaaa0001' }).items).toEqual([]);
  });

  it('sets and clears a cell’s outputs', () => {
    const files = [{ name: 'a.csv', version: 1 }];
    const set = applyEvent(board(), { type: 'outputs', cellId: 'c', files });
    expect(set.outputs).toEqual({ c: files });
    expect(applyEvent(set, { type: 'outputs', cellId: 'c', files: [] }).outputs).toEqual({});
  });

  it('sets a data item’s file and drops it with the item', () => {
    const file = { ok: true as const, columns: ['a'], rows: [{ a: 1 }] };
    const set = applyEvent(board(), { type: 'data', id: 'd4ta0001', file });
    expect(set.data).toEqual({ d4ta0001: file });
    expect(applyEvent(set, { type: 'item-removed', id: 'd4ta0001' }).data).toEqual({});
  });

  it('replaces problems and strokes', () => {
    const problems = [{ path: 'p', message: 'm' }];
    expect(applyEvent(board(), { type: 'problems', problems }).problems).toBe(problems);
    const strokes = { strokes: [] };
    expect(applyEvent(board(), { type: 'strokes', strokes }).strokes).toBe(strokes);
  });
});

describe('reduceSync', () => {
  it('holds events back during a fetch and replays them on the fetched board', () => {
    const syncing = reduceSync(initialSyncState, { type: 'syncing' });
    const buffered = reduceSync(syncing, {
      type: 'event',
      event: { type: 'item', item: note('aaaa0002') },
      streamed: false,
    });
    expect(buffered.board).toBeUndefined();
    const loaded = reduceSync(buffered, { type: 'loaded', board: board([note('aaaa0001')]) });
    expect(loaded).toEqual({
      board: board([note('aaaa0001'), note('aaaa0002')]),
      pending: undefined,
      arrived: [],
    });
  });

  it('applies events straight away once loaded', () => {
    const loaded = reduceSync(initialSyncState, { type: 'loaded', board: board() });
    const next = reduceSync(loaded, {
      type: 'event',
      event: { type: 'item', item: note('aaaa0001') },
      streamed: false,
    });
    expect(next.board?.items).toEqual([note('aaaa0001')]);
  });

  const streamed = (item: Item): SyncAction => ({
    type: 'event',
    event: { type: 'item', item },
    streamed: true,
  });
  const connector: Item = { type: 'connector', from: 'a', to: 'b', id: 'c0nn0001', body: '' };

  it('notes positioned items that appear on disk until they are placed', () => {
    const loaded = reduceSync(initialSyncState, {
      type: 'loaded',
      board: board([note('old00001')]),
    });
    const arrived = [
      streamed(note('old00001', 'x')),
      streamed(note('new00001')),
      streamed(connector),
    ].reduce(reduceSync, loaded);
    expect(arrived.arrived).toEqual(['new00001']);
    expect(reduceSync(arrived, { type: 'placed', ids: ['new00001'] }).arrived).toEqual([]);
  });

  it('does not note items created in this tab', () => {
    const loaded = reduceSync(initialSyncState, { type: 'loaded', board: board() });
    const local = reduceSync(loaded, {
      type: 'event',
      event: { type: 'item', item: note('new00001') },
      streamed: false,
    });
    expect(local.arrived).toEqual([]);
  });

  it('drops arrived items once they are gone from the board', () => {
    const loaded = reduceSync(initialSyncState, { type: 'loaded', board: board() });
    const arrived = reduceSync(loaded, streamed(note('new00001')));
    const removed = reduceSync(arrived, {
      type: 'event',
      event: { type: 'item-removed', id: 'new00001' },
      streamed: true,
    });
    expect(removed.arrived).toEqual([]);
    const reloaded = reduceSync(reduceSync(arrived, { type: 'syncing' }), {
      type: 'loaded',
      board: board(),
    });
    expect(reloaded.arrived).toEqual([]);
  });
});

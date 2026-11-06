import { describe, expect, it } from 'vitest';
import { ITEM_GAP } from '../../shared/board';
import { placeArrivals, type SceneBox } from './arrivals';

const box = (id: string, x: number, y: number, w = 100, h = 100, scope?: string): SceneBox => ({
  id,
  scope,
  x,
  y,
  w,
  h,
});

const moves = (boxes: SceneBox[], arrived: string[]) =>
  Object.fromEntries(
    placeArrivals(boxes, new Set(arrived)).map((moved) => [moved.id, [moved.x, moved.y]]),
  );

describe('placeArrivals', () => {
  it('leaves an arrival that overlaps nothing where it is, even when close', () => {
    expect(moves([box('a', 0, 0), box('n', 110, 0)], ['n'])).toEqual({});
  });

  it('moves an arrival on top of an item to the nearest free side', () => {
    expect(moves([box('a', 0, 0), box('n', 70, 10)], ['n'])).toEqual({
      n: [100 + ITEM_GAP, 10],
    });
  });

  it('uses rendered sizes, so a grown cell pushes an arrival below it', () => {
    const cell = box('c', 0, 0, 300, 900);
    expect(moves([cell, box('n', 0, 800, 300, 100)], ['n'])).toEqual({
      n: [0, 900 + ITEM_GAP],
    });
  });

  it('moves arrivals that hit an item together, keeping their layout', () => {
    const placed = moves([box('a', 0, 0), box('n1', 50, 0), box('n2', 200, 0)], ['n1', 'n2']);
    expect(placed).toEqual({ n1: [100 + ITEM_GAP, 0], n2: [250 + ITEM_GAP, 0] });
  });

  it('separates arrivals written on top of each other', () => {
    expect(moves([box('n1', 0, 0), box('n2', 0, 0)], ['n1', 'n2'])).toEqual({
      n2: [100 + ITEM_GAP, 0],
    });
  });

  it('only compares items in the same frame', () => {
    const boxes = [box('f', 0, 0, 500, 500), box('a', 0, 0, 100, 100, 'f'), box('n', 300, 200)];
    expect(moves(boxes, ['n'])).toEqual({ n: [500 + ITEM_GAP, 200] });
    const child = box('n', 20, 20, 100, 100, 'f');
    expect(moves([box('f', 0, 0, 500, 500), box('a', 0, 0, 100, 100, 'f'), child], ['n'])).toEqual({
      n: [100 + ITEM_GAP, 20],
    });
  });

  it('never moves items already on the board', () => {
    expect(moves([box('a', 0, 0), box('b', 50, 50)], [])).toEqual({});
  });
});

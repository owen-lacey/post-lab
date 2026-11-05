import { describe, expect, it } from 'vitest';
import { dataPatchSchema, isEditable, parseDataText, withValue } from './data';
import { dataSchema } from './schemas';

const item = (src: string) => ({ type: 'data', x: 0, y: 0, w: 10, h: 10, src });

describe('data item src', () => {
  it('accepts relative .json paths in the repo', () => {
    for (const src of ['data/carols.json', 'carols.json', 'a/.hidden/b.json', '.post-lab.json']) {
      expect(dataSchema.safeParse(item(src)).success, src).toBe(true);
    }
  });

  it('rejects absolute, parent, empty-segment, non-JSON and board or git paths', () => {
    const bad = [
      '/abs.json',
      '../x.json',
      'a/../../x.json',
      'a//b.json',
      './a.json',
      'a/./b.json',
      'x.csv',
      'data/',
      '.post-lab/strokes.json',
      '.POST-LAB/strokes.json',
      '.git/config.json',
    ];
    for (const src of bad) expect(dataSchema.safeParse(item(src)).success, src).toBe(false);
  });
});

describe('parseDataText', () => {
  it('takes columns in first-seen order and keeps values typed', () => {
    expect(parseDataText('[{"a": 1, "b": true}, {"c": null, "a": "x"}]')).toEqual({
      ok: true,
      columns: ['a', 'b', 'c'],
      rows: [
        { a: 1, b: true },
        { c: null, a: 'x' },
      ],
    });
  });

  it('says why invalid JSON or anything but an array of objects cannot be a table', () => {
    expect(parseDataText('[{')).toMatchObject({ ok: false, message: /^Not valid JSON/ });
    for (const text of ['{}', '[1]', '[[]]', '[null]']) {
      expect(parseDataText(text)).toMatchObject({ ok: false, message: /array of objects/ });
    }
  });
});

describe('editable values', () => {
  it('are booleans, finite numbers and single-line strings', () => {
    for (const value of [true, false, 0, -1.5, '', 'one line'])
      expect(isEditable(value)).toBe(true);
    for (const value of [null, {}, [], 'two\nlines', 'cr\r', undefined, Infinity]) {
      expect(isEditable(value)).toBe(false);
    }
  });

  it('patch only between values of one type', () => {
    const patch = (expected: unknown, value: unknown) =>
      dataPatchSchema.safeParse({ row: 0, key: 'k', expected, value }).success;
    expect(patch(false, true)).toBe(true);
    expect(patch(1, 2)).toBe(true);
    expect(patch('a', 'b')).toBe(true);
    expect(patch(false, 'true')).toBe(false);
    expect(patch(1, '1')).toBe(false);
    expect(patch('a', 'b\nc')).toBe(false);
    expect(dataPatchSchema.safeParse({ row: -1, key: 'k', expected: 1, value: 2 }).success).toBe(
      false,
    );
    expect(dataPatchSchema.safeParse({ row: 0, key: 'k', expected: 1 }).success).toBe(false);
  });
});

describe('withValue', () => {
  it('replaces one value and leaves the rest', () => {
    const file = parseDataText('[{"a": 1, "b": false}, {"a": 2}]');
    expect(withValue(file, 0, 'b', true)).toEqual({
      ok: true,
      columns: ['a', 'b'],
      rows: [{ a: 1, b: true }, { a: 2 }],
    });
  });
});

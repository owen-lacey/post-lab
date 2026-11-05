import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { BOARD_DIR, type Board, type Problem } from '../shared/board';
import { decodeItem } from '../shared/item-file';
import { ID_PATTERN, strokesSchema, type Item, type Strokes } from '../shared/schemas';
import type { DataFile } from '../shared/data';
import { readDataFile, resolveDataPath } from './data';
import { compare, isMissing } from './fs-utils';
import { listOutputs } from './outputs';

const ITEM_FILE_NAME = /^([0-9a-z]{8})\.md$/;

interface Loaded<T> {
  value: T;
  problems: Problem[];
}

function itemPath(name: string): string {
  return `${BOARD_DIR}/items/${name}`;
}

/** Lists `items/`. A missing folder is an empty board: git does not keep empty folders. */
async function listItemFiles(boardDir: string) {
  try {
    const entries = await readdir(join(boardDir, 'items'), { withFileTypes: true });
    return entries.sort((a, b) => compare(a.name, b.name));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

async function readItems(boardDir: string): Promise<Loaded<Item[]>> {
  const items: Item[] = [];
  const problems: Problem[] = [];
  for (const entry of await listItemFiles(boardDir)) {
    const id = ITEM_FILE_NAME.exec(entry.name)?.[1];
    if (id === undefined || !entry.isFile()) {
      problems.push({
        path: itemPath(entry.name),
        message: `Item files are named <id>.md, where the ID matches ${ID_PATTERN.source}.`,
      });
      continue;
    }
    const decoded = decodeItem(await readFile(join(boardDir, 'items', entry.name), 'utf8'));
    if (decoded.ok) items.push({ ...decoded.frontmatter, id, body: decoded.body });
    else problems.push({ path: itemPath(entry.name), message: decoded.message });
  }
  return { value: items, problems };
}

function frameProblem(item: Item, byId: Map<string, Item>): string | undefined {
  if (item.type === 'connector' || item.type === 'frame' || item.frame === undefined) {
    return undefined;
  }
  const frame = byId.get(item.frame);
  if (frame === undefined) return `frame: no valid item has the ID ${item.frame}.`;
  if (frame.type !== 'frame') return `frame: ${item.frame} is a ${frame.type}, not a frame.`;
  return undefined;
}

function endpointProblem(key: 'from' | 'to', id: string, byId: Map<string, Item>) {
  const target = byId.get(id);
  if (target === undefined) return `${key}: no valid item has the ID ${id}.`;
  if (target.type === 'connector') return `${key}: ${id} is a connector; connect items instead.`;
  return undefined;
}

function connectorProblem(item: Item, byId: Map<string, Item>): string | undefined {
  if (item.type !== 'connector') return undefined;
  return endpointProblem('from', item.from, byId) ?? endpointProblem('to', item.to, byId);
}

/** Drops items whose check finds a problem, reporting each one. */
function keepValid(
  items: Item[],
  check: (item: Item, byId: Map<string, Item>) => string | undefined,
): Loaded<Item[]> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const kept: Item[] = [];
  const problems: Problem[] = [];
  for (const item of items) {
    const message = check(item, byId);
    if (message === undefined) kept.push(item);
    else problems.push({ path: itemPath(`${item.id}.md`), message });
  }
  return { value: kept, problems };
}

/** Items must reference frames and connector endpoints that are on the board and valid. */
function checkReferences(items: Item[]): Loaded<Item[]> {
  const framed = keepValid(items, frameProblem);
  const connected = keepValid(framed.value, connectorProblem);
  return { value: connected.value, problems: [...framed.problems, ...connected.problems] };
}

interface BoundFile {
  id: string;
  src: string;
  path: string;
}

/** Data items whose `src` resolves somewhere it may not (D20) are dropped and reported. */
async function checkDataPaths(hostRoot: string, items: Item[]) {
  const kept: Item[] = [];
  const problems: Problem[] = [];
  const bound: BoundFile[] = [];
  for (const item of items) {
    if (item.type !== 'data') {
      kept.push(item);
      continue;
    }
    const resolved = await resolveDataPath(hostRoot, item.src);
    if (!resolved.ok) {
      problems.push({ path: itemPath(`${item.id}.md`), message: resolved.message });
      continue;
    }
    kept.push(item);
    bound.push({ id: item.id, src: item.src, path: resolved.path });
  }
  return { value: kept, problems, bound };
}

/** Reads every bound file once, however many data items bind it. */
async function readData(bound: BoundFile[]): Promise<Record<string, DataFile>> {
  const reads = new Map<string, Promise<DataFile>>();
  const entries = bound.map(async ({ id, src, path }) => {
    const read = reads.get(path) ?? readDataFile(path, src);
    reads.set(path, read);
    return [id, await read] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}

/** `strokes.json` is optional: a board without one has no strokes. */
async function readStrokes(boardDir: string): Promise<Loaded<Strokes>> {
  const empty = { strokes: [] };
  let text: string;
  try {
    text = await readFile(join(boardDir, 'strokes.json'), 'utf8');
  } catch (error) {
    if (isMissing(error)) return { value: empty, problems: [] };
    throw error;
  }
  const path = `${BOARD_DIR}/strokes.json`;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { value: empty, problems: [{ path, message: (error as Error).message }] };
  }
  const result = strokesSchema.safeParse(json);
  if (result.success) return { value: result.data, problems: [] };
  return { value: empty, problems: [{ path, message: z.prettifyError(result.error) }] };
}

/** Reads the whole board from disk. Invalid files are left out and listed as problems. */
export async function loadBoard(hostRoot: string): Promise<Board> {
  const boardDir = join(hostRoot, BOARD_DIR);
  const read = await readItems(boardDir);
  // Paths first, so a connector to a dropped data item is reported too.
  const placed = await checkDataPaths(hostRoot, read.value);
  const checked = checkReferences(placed.value);
  const items = checked.value;
  const strokes = await readStrokes(boardDir);
  const problems = [...read.problems, ...placed.problems, ...checked.problems, ...strokes.problems];
  problems.sort((a, b) => compare(a.path, b.path));
  const cellIds = items.filter((item) => item.type === 'cell').map((item) => item.id);
  const outputs = await listOutputs(boardDir, cellIds);
  const kept = new Set(items.map((item) => item.id));
  const data = await readData(placed.bound.filter(({ id }) => kept.has(id)));
  return { items, strokes: strokes.value, problems, outputs, data };
}

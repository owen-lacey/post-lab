import { readFile, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { BOARD_DIR } from '../shared/board';
import { applyEdits, modify } from 'jsonc-parser';
import { parseDataText, type DataFile, type DataPatch } from '../shared/data';
import type { Item } from '../shared/schemas';

export type DataItem = Extract<Item, { type: 'data' }>;

/** Where a data item's `src` leads: the file to read and write, or why it may not be used. */
export type DataPath = { ok: true; path: string } | { ok: false; message: string };

function errorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

/** A missing file, or a path through something that is not a folder: nothing is there yet. */
function isAbsent(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Folders a data file may not resolve into, with the problem each one gives (D20). */
const FORBIDDEN = [
  { dir: BOARD_DIR, message: `src: resolves into ${BOARD_DIR}/` },
  { dir: '.git', message: 'src: resolves into .git/' },
];

/** Checks where `real` lies within the real host root. */
function placeProblem(realRoot: string, real: string): string | undefined {
  const inRepo = relative(realRoot, real);
  if (inRepo === '..' || inRepo.startsWith(`..${sep}`)) {
    return 'src: resolves outside the repo';
  }
  const first = inRepo.split(sep)[0]?.toLowerCase();
  return FORBIDDEN.find(({ dir }) => dir === first)?.message;
}

/**
 * Resolves `src` against the host root. An existing file's real path (symlinks resolved) must lie
 * inside the repo and outside `.post-lab/` and `.git/`; a missing file is not a problem (D20).
 */
export async function resolveDataPath(hostRoot: string, src: string): Promise<DataPath> {
  const path = join(hostRoot, src);
  let real: string;
  try {
    real = await realpath(path);
  } catch (error) {
    if (isAbsent(error)) return { ok: true, path };
    throw error;
  }
  const message = placeProblem(await realpath(hostRoot), real);
  return message === undefined ? { ok: true, path: real } : { ok: false, message };
}

type Read<T> = ({ ok: true } & T) | { ok: false; message: string };

async function readDataText(path: string, src: string): Promise<Read<{ text: string }>> {
  try {
    return { ok: true, text: await readFile(path, 'utf8') };
  } catch (error) {
    if (isAbsent(error)) return { ok: false, message: `No file at ${src}.` };
    if (errorCode(error) === 'EISDIR') return { ok: false, message: `${src} is a folder.` };
    throw error;
  }
}

/** Reads a bound file as a table; a missing file, a folder or bad content is shown in the item. */
export async function readDataFile(path: string, src: string): Promise<DataFile> {
  const read = await readDataText(path, src);
  return read.ok ? parseDataText(read.text) : read;
}

/** The paths to watch for the given items: each data item's file, real or still missing (D23). */
export async function boundPaths(hostRoot: string, items: Item[]): Promise<Set<string>> {
  const resolved = await Promise.all(
    items.flatMap((item) => (item.type === 'data' ? [resolveDataPath(hostRoot, item.src)] : [])),
  );
  return new Set(resolved.flatMap((path) => (path.ok ? [path.path] : [])));
}

/**
 * Replaces one value in the file's text, leaving every other byte as it was (D22). Fails unless
 * the row still has the key with exactly the expected value.
 */
export function applyPatch(text: string, patch: DataPatch): Read<{ text: string; file: DataFile }> {
  const file = parseDataText(text);
  if (!file.ok)
    return { ok: false, message: `The file no longer shows as a table. ${file.message}` };
  const { row, key, expected, value } = patch;
  const record = file.rows[row];
  const where = `Row ${String(row + 1)}`;
  if (record === undefined) return { ok: false, message: `${where} is no longer in the file.` };
  if (!Object.hasOwn(record, key)) return { ok: false, message: `${where} no longer has ${key}.` };
  const found = record[key];
  if (found !== expected) {
    const now = JSON.stringify(found);
    return {
      ok: false,
      message: `${where} ${key} is now ${now}, not ${JSON.stringify(expected)}.`,
    };
  }
  const edited = applyEdits(text, modify(text, [row, key], value, {}));
  return { ok: true, text: edited, file: parseDataText(edited) };
}

/** Reads the bound file and applies the patch to its text. */
export async function patchDataFile(
  path: string,
  src: string,
  patch: DataPatch,
): Promise<Read<{ text: string; file: DataFile }>> {
  const read = await readDataText(path, src);
  return read.ok ? applyPatch(read.text, patch) : read;
}

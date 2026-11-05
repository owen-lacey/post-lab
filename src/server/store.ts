import { unlink, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { watch, type FSWatcher } from 'chokidar';
import writeFileAtomic from 'write-file-atomic';
import { BOARD_DIR, type Board, type BoardEvent } from '../shared/board';
import type { DataPatch } from '../shared/data';
import { decodeItem, serializeItemFile } from '../shared/item-file';
import { strokesSchema, type Item, type ItemFrontmatter, type Strokes } from '../shared/schemas';
import { serializeStrokes } from '../shared/strokes-file';
import { loadBoard } from './board';
import { diffBoards } from './board-diff';
import { boundPaths, patchDataFile, resolveDataPath, type DataItem } from './data';
import { isMissing } from './fs-utils';

/** How long the watcher waits for a burst of file events to settle before re-reading the board. */
const FLUSH_DELAY_MS = 50;

/** How long to wait for the watcher to report the check file before writing it again. */
const WATCH_CHECK_RETRY_MS = 100;

/** Written and removed once at start-up to confirm the watcher is live; never part of the board. */
const WATCH_CHECK_FILE = '.watch-check';

export type BoardListener = (event: BoardEvent) => void;

/** How a `PATCH /api/data/:id` went (D22). */
export type PatchResult = { status: 204 } | { status: 404 | 409; message: string };

/** The board as last read from disk or saved by the UI, kept current by a file watcher (D8). */
export interface BoardStore {
  board: () => Board;
  /**
   * Calls the listener for every change found on disk or made by `amendItem`; returns a function
   * that unsubscribes.
   */
  subscribe: (listener: BoardListener) => () => void;
  /** Writes an item file. The UI already shows the item, so no event echoes it back. */
  putItem: (id: string, frontmatter: ItemFrontmatter, body: string) => Promise<void>;
  /**
   * A change post-lab itself makes to an item: `amend` gets the item as it is now and returns it
   * changed, or undefined to leave it alone. The file is written and subscribers are told.
   */
  amendItem: (id: string, amend: (item: Item) => Item | undefined) => Promise<void>;
  /** Deletes an item file; false when there was no such file. */
  deleteItem: (id: string) => Promise<boolean>;
  /** Writes `strokes.json`. The UI already shows the strokes, so no event echoes them back. */
  putStrokes: (strokes: Strokes) => Promise<void>;
  /**
   * Changes one value in a data item's file. The UI already shows the change, so only other
   * items bound to the same file are told.
   */
  patchData: (id: string, patch: DataPatch) => Promise<PatchResult>;
  close: () => Promise<void>;
}

function withoutItem(board: Board, id: string): Board {
  return { ...board, items: board.items.filter((item) => item.id !== id) };
}

function withItem(board: Board, item: Item): Board {
  const index = board.items.findIndex((existing) => existing.id === item.id);
  if (index === -1) return { ...board, items: [...board.items, item] };
  return { ...board, items: board.items.with(index, item) };
}

/** The item exactly as reading `text` back from disk produces it. */
function itemFromText(id: string, text: string): Item {
  const decoded = decodeItem(text);
  if (!decoded.ok) throw new Error(`Serialized item ${id} does not decode: ${decoded.message}`);
  return { ...decoded.frontmatter, id, body: decoded.body };
}

/** Runs tasks one at a time, in the order they were queued. */
function createQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

/**
 * Resolves once the watcher reports a change to `checkFile`, then removes the file. macOS
 * FSEvents starts its stream asynchronously and drops changes made before it is live, even after
 * chokidar's `ready`, so the file is rewritten until the watcher sees it.
 */
async function confirmWatching(watcher: FSWatcher, checkFile: string): Promise<void> {
  const reported = new Promise<true>((resolve) => {
    const onEvent = (_event: string, path: string) => {
      if (path !== checkFile) return;
      watcher.off('all', onEvent);
      resolve(true);
    };
    watcher.on('all', onEvent);
  });
  for (let attempt = 1; ; attempt++) {
    await writeFile(checkFile, `${String(attempt)}\n`);
    if (await Promise.race([reported, delay(WATCH_CHECK_RETRY_MS, false)])) break;
  }
  await unlink(checkFile);
}

/**
 * Loads the board and watches `.post-lab/`, resolving once every later change will be seen.
 * After any file event the whole board is re-read from disk (the event type is not trusted) and
 * the differences are sent to subscribers. Saves update the in-memory board before writing, so
 * the watcher finds nothing to echo.
 */
export async function openBoardStore(hostRoot: string): Promise<BoardStore> {
  const boardDir = join(hostRoot, BOARD_DIR);
  const assetsDir = join(boardDir, 'assets');
  const guide = join(boardDir, 'README.md');
  const checkFile = join(boardDir, WATCH_CHECK_FILE);
  const listeners = new Set<BoardListener>();
  const exclusive = createQueue();
  let timer: NodeJS.Timeout | undefined;
  let watchedData = new Set<string>();

  const watcher = watch(boardDir, {
    ignoreInitial: true,
    ignored: (path) => path === guide || path === assetsDir || path.startsWith(assetsDir + sep),
  });
  await new Promise<void>((resolve) => watcher.once('ready', resolve));
  await confirmWatching(watcher, checkFile);
  let snapshot: Board;

  /** Watches the files data items bind, and no others (D23). */
  async function watchDataFiles(): Promise<void> {
    const wanted = await boundPaths(hostRoot, snapshot.items);
    const added = [...wanted].filter((path) => !watchedData.has(path));
    const dropped = [...watchedData].filter((path) => !wanted.has(path));
    if (added.length > 0) watcher.add(added);
    if (dropped.length > 0) watcher.unwatch(dropped);
    watchedData = wanted;
  }

  async function flush(): Promise<void> {
    const next = await loadBoard(hostRoot);
    const events = diffBoards(snapshot, next);
    snapshot = next;
    await watchDataFiles();
    for (const event of events) publish(event);
  }

  function scheduleFlush(): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      exclusive(flush).catch((error: unknown) => {
        console.error('post-lab: could not re-read the board:', error);
      });
    }, FLUSH_DELAY_MS);
  }

  watcher.on('all', (_event, path) => {
    if (path !== checkFile) scheduleFlush();
  });
  watcher.on('error', (error) => {
    console.error('post-lab: file watcher failed:', error);
  });
  // Queued, so changes seen while it reads are re-read after it.
  snapshot = await exclusive(() => loadBoard(hostRoot));
  await exclusive(watchDataFiles);

  const itemFile = (id: string) => join(boardDir, 'items', `${id}.md`);

  /** Puts the item into the store, in the form a re-read produces, then writes its file. */
  async function writeItem(id: string, frontmatter: ItemFrontmatter, body: string): Promise<Item> {
    const text = serializeItemFile(frontmatter, body);
    const item = itemFromText(id, text);
    snapshot = withItem(snapshot, item);
    await writeFileAtomic(itemFile(id), text);
    return item;
  }

  function publish(event: BoardEvent): void {
    for (const listener of listeners) listener(event);
  }

  /** Puts the patched file into the store, tells the other items bound to it, then writes it. */
  async function patchData(id: string, patch: DataPatch): Promise<PatchResult> {
    const item = snapshot.items.find(
      (each): each is DataItem => each.id === id && each.type === 'data',
    );
    if (item === undefined) return { status: 404, message: `No data item has the ID ${id}.` };
    const resolved = await resolveDataPath(hostRoot, item.src);
    if (!resolved.ok) return { status: 409, message: resolved.message };
    const patched = await patchDataFile(resolved.path, item.src, patch);
    if (!patched.ok) return { status: 409, message: patched.message };
    const bound = snapshot.items.filter((each) => each.type === 'data' && each.src === item.src);
    const data = { ...snapshot.data };
    for (const each of bound) data[each.id] = patched.file;
    snapshot = { ...snapshot, data };
    for (const each of bound) {
      if (each.id !== id) publish({ type: 'data', id: each.id, file: patched.file });
    }
    await writeFileAtomic(resolved.path, patched.text);
    return { status: 204 };
  }

  return {
    board: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    putItem: (id, frontmatter, body) =>
      exclusive(async () => {
        await writeItem(id, frontmatter, body);
      }),
    amendItem: (id, amend) =>
      exclusive(async () => {
        const current = snapshot.items.find((item) => item.id === id);
        const amended = current === undefined ? undefined : amend(current);
        if (amended === undefined) return;
        // The serializer keeps schema keys only, so `id` and `body` stay out of the frontmatter.
        publish({ type: 'item', item: await writeItem(id, amended, amended.body) });
      }),
    deleteItem: (id) =>
      exclusive(async () => {
        snapshot = withoutItem(snapshot, id);
        try {
          await unlink(itemFile(id));
          return true;
        } catch (error) {
          if (isMissing(error)) return false;
          throw error;
        }
      }),
    putStrokes: (strokes) =>
      exclusive(async () => {
        const text = serializeStrokes(strokes);
        // In the form a re-read produces (rounded), so the watcher finds nothing to echo.
        snapshot = { ...snapshot, strokes: strokesSchema.parse(JSON.parse(text)) };
        await writeFileAtomic(join(boardDir, 'strokes.json'), text);
      }),
    patchData: (id, patch) => exclusive(() => patchData(id, patch)),
    close: async () => {
      clearTimeout(timer);
      listeners.clear();
      await watcher.close();
      await exclusive(() => Promise.resolve());
    },
  };
}

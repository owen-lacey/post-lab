import { useCallback, useLayoutEffect, useRef } from 'react';
import { toast } from 'sonner';
import { deleteRequest, errorMessage, HttpError, patchJson, putJson } from '@/lib/api';
import type { Board, BoardEvent, ItemContent } from '../shared/board';
import { withValue, type DataPatch } from '../shared/data';
import { applyEvent } from './board-state';
import {
  afterRevert,
  dropStep,
  emptyHistory,
  inWriteOrder,
  nextStep,
  pushStep,
  recordStep,
  revert,
  type BoardEdit,
  type DataChange,
  type Direction,
  type History,
} from './history';

export interface Editor {
  /** Shows the edit at once, then writes it to disk; one call is one undo step. */
  edit: (change: BoardEdit) => void;
  /** Reverts the last edit, leaving alone any file that changed since. */
  undo: () => void;
  /** Makes the last undone edit again, leaving alone any file that changed since. */
  redo: () => void;
}

const NOTICE: Record<Direction, string> = {
  undo: 'Some of the change was not undone',
  redo: 'Some of the change was not redone',
};

type OnStale = (data: DataChange) => void;

/** What the server says when a data item is gone or its value changed since (D22). */
function isStale(error: unknown): boolean {
  return error instanceof HttpError && (error.status === 404 || error.status === 409);
}

/**
 * Sends a table edit. Undo and redo pass `onStale`, which takes over when the file no longer
 * holds the value the step expects; any other failure goes to the usual error handling.
 */
async function patchData(data: DataChange, onStale?: OnStale): Promise<void> {
  const patch: DataPatch = {
    row: data.row,
    key: data.key,
    expected: data.before,
    value: data.after,
  };
  try {
    await patchJson(`/api/data/${data.id}`, patch);
  } catch (error) {
    if (onStale === undefined || !isStale(error)) throw error;
    onStale(data);
  }
}

/** The table as the edit leaves it; none when the board does not show the item's file. */
function dataEvent(board: Board, data: DataChange): BoardEvent | undefined {
  const file = board.data[data.id];
  if (file === undefined) return undefined;
  return { type: 'data', id: data.id, file: withValue(file, data.row, data.key, data.after) };
}

/**
 * Saves edits made on the canvas and keeps their undo history (in memory, per tab). Requests go
 * out one at a time, in order, so two quick edits to one item reach the disk in the order they
 * were made. A failed request reloads the board.
 */
export function useEditor(
  board: Board,
  apply: (event: BoardEvent) => void,
  resync: () => void,
): Editor {
  const queue = useRef<Promise<void>>(Promise.resolve());
  const history = useRef<History>(emptyHistory);
  // The board with this tab's edits applied, ahead of the render that shows them.
  const latest = useRef(board);

  useLayoutEffect(() => {
    latest.current = board;
  }, [board]);

  const commit = useCallback(
    (event: BoardEvent | undefined, request: () => Promise<void>) => {
      if (event !== undefined) {
        latest.current = applyEvent(latest.current, event);
        apply(event);
      }
      queue.current = queue.current.then(request).catch((error: unknown) => {
        toast.error('Could not save the change', { description: errorMessage(error) });
        resync();
      });
    },
    [apply, resync],
  );

  const write = useCallback(
    (change: BoardEdit, onStale?: OnStale) => {
      const { saved = [], deleted = [], strokes, data } = inWriteOrder(latest.current, change);
      for (const id of deleted) {
        commit({ type: 'item-removed', id }, () => deleteRequest(`/api/items/${id}`));
      }
      for (const item of saved) {
        const { id, ...content } = item;
        commit({ type: 'item', item }, () =>
          putJson(`/api/items/${id}`, content satisfies ItemContent),
        );
      }
      if (strokes !== undefined) {
        commit({ type: 'strokes', strokes }, () => putJson('/api/strokes', strokes));
      }
      if (data !== undefined) {
        commit(dataEvent(latest.current, data), () => patchData(data, onStale));
      }
    },
    [commit],
  );

  const edit = useCallback(
    (change: BoardEdit) => {
      history.current = pushStep(history.current, recordStep(latest.current, change));
      write(change);
    },
    [write],
  );

  const travel = useCallback(
    (direction: Direction) => {
      const step = nextStep(history.current, direction);
      if (step === undefined) return;
      const { change, applied, skipped } = revert(latest.current, step, direction);
      history.current = afterRevert(history.current, direction, applied);
      const notice = (paths: string[]) => {
        toast.warning(NOTICE[direction], {
          description: `Changed since, so left as it is: ${paths.join(', ')}`,
        });
      };
      write(change, (data) => {
        history.current = dropStep(history.current, applied);
        notice([data.src]);
        resync();
      });
      if (skipped.length > 0) notice(skipped);
    },
    [write, resync],
  );

  const undo = useCallback(() => {
    travel('undo');
  }, [travel]);
  const redo = useCallback(() => {
    travel('redo');
  }, [travel]);

  return { edit, undo, redo };
}

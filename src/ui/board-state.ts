import type { Board, BoardEvent } from '../shared/board';
import type { Item } from '../shared/schemas';

/** A change to the board: from the server's event stream, or an edit made in this tab. */
export interface SyncChange {
  event: BoardEvent;
  streamed: boolean;
}

export interface SyncState {
  board: Board | undefined;
  /** Changes that arrived while a board fetch was in flight, replayed once it lands. */
  pending: SyncChange[] | undefined;
  /**
   * Positioned items that appeared on disk while the board was open, waiting to be checked for
   * overlaps (D26). Items this tab creates are saved without an event, so they never arrive.
   */
  arrived: string[];
}

export type SyncAction =
  | { type: 'syncing' }
  | { type: 'loaded'; board: Board }
  | ({ type: 'event' } & SyncChange)
  | { type: 'placed'; ids: string[] };

export const initialSyncState: SyncState = { board: undefined, pending: undefined, arrived: [] };

function withItem(items: Item[], item: Item): Item[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  return index === -1 ? [...items, item] : items.with(index, item);
}

/** Applies one change to the board. Unchanged items keep their identity. */
export function applyEvent(board: Board, event: BoardEvent): Board {
  switch (event.type) {
    case 'item':
      return { ...board, items: withItem(board.items, event.item) };
    case 'item-removed': {
      const data = Object.entries(board.data).filter(([id]) => id !== event.id);
      return {
        ...board,
        items: board.items.filter((item) => item.id !== event.id),
        data: Object.fromEntries(data),
      };
    }
    case 'strokes':
      return { ...board, strokes: event.strokes };
    case 'outputs': {
      const others = Object.entries(board.outputs).filter(([cellId]) => cellId !== event.cellId);
      const listed = event.files.length === 0 ? [] : [[event.cellId, event.files] as const];
      return { ...board, outputs: Object.fromEntries([...others, ...listed]) };
    }
    case 'data':
      return { ...board, data: { ...board.data, [event.id]: event.file } };
    case 'problems':
      return { ...board, problems: event.problems };
  }
}

/** The positioned item a streamed change adds to the board, if it adds one. */
function arrival(board: Board, { event, streamed }: SyncChange): string | undefined {
  if (!streamed || event.type !== 'item' || event.item.type === 'connector') return undefined;
  const { id } = event.item;
  return board.items.some((item) => item.id === id) ? undefined : id;
}

type Applied = Pick<SyncState, 'arrived'> & { board: Board };

/** Arrived items still on the board. */
function onBoard(board: Board, arrived: string[]): string[] {
  return arrived.filter((id) => board.items.some((item) => item.id === id));
}

/** Applies a change and notes the item it adds; arrived items that it removes are dropped. */
function applyChange({ board, arrived }: Applied, change: SyncChange): Applied {
  const added = arrival(board, change);
  const next = applyEvent(board, change.event);
  const kept = onBoard(next, arrived);
  return { board: next, arrived: added === undefined ? kept : [...kept, added] };
}

/**
 * Board state kept in step with the server: a fetched board plus the events streamed after it.
 * Local edits are applied as changes too, so they are buffered the same way during a fetch.
 */
export function reduceSync(state: SyncState, action: SyncAction): SyncState {
  switch (action.type) {
    case 'syncing':
      return { ...state, pending: [] };
    case 'loaded': {
      const start = { board: action.board, arrived: onBoard(action.board, state.arrived) };
      return { ...(state.pending ?? []).reduce(applyChange, start), pending: undefined };
    }
    case 'event':
      if (state.pending !== undefined) {
        const change = { event: action.event, streamed: action.streamed };
        return { ...state, pending: [...state.pending, change] };
      }
      if (state.board === undefined) return state;
      return { ...state, ...applyChange({ board: state.board, arrived: state.arrived }, action) };
    case 'placed':
      return { ...state, arrived: state.arrived.filter((id) => !action.ids.includes(id)) };
  }
}

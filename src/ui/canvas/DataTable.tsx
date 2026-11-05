import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { isEditable, type DataFile, type EditableValue, type Row } from '../../shared/data';
import { useBoard } from '../board-context';
import { PagedTable } from '../outputs/PagedTable';
import type { ItemOf } from './to-flow';

type Commit = (index: number, key: string, before: EditableValue, after: EditableValue) => void;

/** A number typed into a cell, or undefined when the text is not a finite number. */
function parseNumber(text: string): number | undefined {
  if (text.trim() === '') return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/** Text that turns into an input on click; Enter or blur commits, Escape cancels. */
function InlineValue({
  value,
  onCommit,
}: {
  value: string | number;
  onCommit: (after: string | number) => void;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  if (draft === undefined) {
    return (
      <button
        type="button"
        className="nodrag min-h-4 w-full cursor-text text-left"
        onClick={() => {
          setDraft(String(value));
        }}
      >
        {String(value)}
      </button>
    );
  }
  const parsed = typeof value === 'number' ? parseNumber(draft) : draft;
  const commit = () => {
    if (parsed === undefined) return;
    setDraft(undefined);
    if (parsed !== value) onCommit(parsed);
  };
  return (
    <Input
      autoFocus
      aria-invalid={parsed === undefined}
      className="nodrag h-6 px-1.5 text-xs md:text-xs"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(undefined);
      }}
    />
  );
}

/** How a value that cannot be edited reads: JSON for objects and arrays, nothing when missing. */
function readOnlyText(value: unknown): string {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function DataCell({
  row,
  index,
  column,
  onCommit,
}: {
  row: Row;
  index: number;
  column: string;
  onCommit: Commit;
}) {
  const value = row[column];
  if (typeof value === 'boolean') {
    return (
      <Checkbox
        className="nodrag"
        aria-label={`${column}, row ${String(index + 1)}`}
        checked={value}
        onCheckedChange={(checked) => {
          onCommit(index, column, value, checked === true);
        }}
      />
    );
  }
  if (isEditable(value) && typeof value !== 'boolean') {
    return (
      <InlineValue
        value={value}
        onCommit={(after) => {
          onCommit(index, column, value, after);
        }}
      />
    );
  }
  return <span className="text-muted-foreground">{readOnlyText(value)}</span>;
}

/** Whether the box's content is bigger than the box, kept current as either changes size. */
function useOverflows(box: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>) {
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const outer = box.current;
    const inner = content.current;
    if (outer === null || inner === null) return;
    const observer = new ResizeObserver(() => {
      setOverflows(
        outer.scrollHeight > outer.clientHeight || outer.scrollWidth > outer.clientWidth,
      );
    });
    observer.observe(outer);
    observer.observe(inner);
    return () => {
      observer.disconnect();
    };
  }, [box, content]);
  return overflows;
}

/** The bound file's rows; each edit is one undo step and one write to the file (D22, D24). */
export default function DataTable({
  item,
  file,
}: {
  item: ItemOf<'data'>;
  file: Extract<DataFile, { ok: true }>;
}) {
  const { edit } = useBoard();
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const overflows = useOverflows(box, content);

  const onCommit = useCallback<Commit>(
    (index, key, before, after) => {
      edit({ data: { id: item.id, src: item.src, row: index, key, before, after } });
    },
    [edit, item.id, item.src],
  );
  const renderCell = useCallback(
    (row: Row, index: number, column: string) => (
      <DataCell row={row} index={index} column={column} onCommit={onCommit} />
    ),
    [onCommit],
  );

  return (
    <div
      ref={box}
      className={cn('nodrag nopan min-h-0 flex-1 overflow-auto px-3 pb-3', overflows && 'nowheel')}
      // Double-clicking a value edits it, not the caption.
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
    >
      <div ref={content}>
        <PagedTable columns={file.columns} rows={file.rows} renderCell={renderCell} />
      </div>
    </div>
  );
}

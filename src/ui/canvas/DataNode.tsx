import { Table2 } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useBoard } from '../board-context';
import { OutputError } from '../outputs/OutputError';
import { EditableText, ItemHandles, ItemResizer } from './node-parts';
import type { ItemNodeProps } from './to-flow';

const DataTable = lazy(() => import('./DataTable'));

/** A JSON file from the host repo as a table whose values edit in place (D19). */
export function DataNode({ data: { item }, selected }: ItemNodeProps<'data'>) {
  const file = useBoard().data[item.id];
  return (
    <div className="flex size-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground shadow-sm">
      <ItemHandles />
      <ItemResizer item={item} selected={selected} />
      <div className="flex items-center gap-2 border-b bg-muted px-3 py-2 text-sm">
        <Table2 className="size-4 shrink-0 text-muted-foreground" />
        <code className="truncate font-mono">{item.src}</code>
      </div>
      <div className="px-3 pt-2 text-sm">
        <EditableText item={item} singleLine className="truncate whitespace-pre" />
      </div>
      {file?.ok === false && (
        <div className="p-3">
          <OutputError message={file.message} />
        </div>
      )}
      {file?.ok === true && (
        <Suspense>
          <DataTable item={item} file={file} />
        </Suspense>
      )}
    </div>
  );
}

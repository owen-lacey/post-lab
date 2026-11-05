import {
  createColumnHelper,
  createPaginatedRowModel,
  rowPaginationFeature,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Row } from '../../shared/data';

const PAGE_SIZE = 20;

const features = tableFeatures({
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});
const helper = createColumnHelper<typeof features, Row>();
const initialState = { pagination: { pageIndex: 0, pageSize: PAGE_SIZE } };

export interface PagedTableProps {
  columns: string[];
  rows: Row[];
  /** What a cell shows, given its row, the row's index in `rows` and its column. */
  renderCell: (row: Row, index: number, key: string) => ReactNode;
}

/** Rows as a table, 20 to a page. Changed rows keep the page the table is on. */
export function PagedTable({ columns, rows, renderCell }: PagedTableProps) {
  const tableColumns = useMemo(
    () =>
      helper.columns(
        columns.map((key) =>
          helper.accessor((row) => row[key], {
            id: key,
            header: key,
            cell: ({ row }) => renderCell(row.original, row.index, key),
          }),
        ),
      ),
    [columns, renderCell],
  );
  const table = useTable({
    features,
    columns: tableColumns,
    data: rows,
    initialState,
    autoResetPageIndex: false,
  });
  const { pageIndex } = table.state.pagination;

  return (
    <div className="flex flex-col gap-2">
      <Table className="text-xs">
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead key={header.id}>
                  <table.FlexRender header={header} />
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getAllCells().map((cell) => (
                <TableCell key={cell.id}>
                  <table.FlexRender cell={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {table.getPageCount() > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>
            Page {pageIndex + 1} of {table.getPageCount()} ({table.getRowCount()} rows)
          </span>
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Previous page"
            disabled={!table.getCanPreviousPage()}
            onClick={() => {
              table.previousPage();
            }}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Next page"
            disabled={!table.getCanNextPage()}
            onClick={() => {
              table.nextPage();
            }}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}

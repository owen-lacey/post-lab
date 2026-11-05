import { useMemo } from 'react';
import type { Row } from '../../shared/data';
import { OutputError } from './OutputError';
import { PagedTable } from './PagedTable';
import { csvRows, jsonRows } from './rows';

const PARSERS = { csv: csvRows, json: jsonRows };

/** Output rows hold cell text already. */
const renderText = (row: Row, _index: number, key: string) => row[key] as string;

/** A CSV or JSON output as a paginated table, or why it cannot be one. */
export default function TableOutput({ text, format }: { text: string; format: 'csv' | 'json' }) {
  const result = useMemo(() => PARSERS[format](text), [text, format]);
  if (!result.ok) return <OutputError message={result.message} />;
  return (
    <PagedTable columns={result.value.columns} rows={result.value.rows} renderCell={renderText} />
  );
}

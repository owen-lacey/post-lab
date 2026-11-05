import { z } from 'zod';

export type Row = Record<string, unknown>;

/** A JSON file shown as a table: its columns (keys in first-seen order) and rows, or why not. */
export type DataFile =
  { ok: true; columns: string[]; rows: Row[] } | { ok: false; message: string };

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON text as a table: it must be an array of objects. Columns in first-seen order. */
export function parseDataText(text: string): DataFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: `Not valid JSON: ${(error as Error).message}` };
  }
  if (!Array.isArray(value) || !value.every(isRecord)) {
    return { ok: false, message: 'Shows as a table, so it must be a JSON array of objects.' };
  }
  return { ok: true, columns: [...new Set(value.flatMap(Object.keys))], rows: value };
}

/** Values a table edit can change (D21): booleans, finite numbers and single-line strings. */
export const editableValueSchema = z.union([
  z.boolean(),
  z.number(),
  z.string().regex(/^[^\r\n]*$/, 'must be a single line'),
]);

export type EditableValue = z.infer<typeof editableValueSchema>;

export function isEditable(value: unknown): value is EditableValue {
  return editableValueSchema.safeParse(value).success;
}

/** What `PATCH /api/data/:id` takes (D22). */
export const dataPatchSchema = z
  .strictObject({
    row: z.int().nonnegative(),
    key: z.string(),
    expected: editableValueSchema,
    value: editableValueSchema,
  })
  .refine((patch) => typeof patch.expected === typeof patch.value, {
    message: 'expected and value must have the same type',
    path: ['value'],
  });

export type DataPatch = z.infer<typeof dataPatchSchema>;

/** The file with one value replaced. */
export function withValue(
  file: DataFile,
  row: number,
  key: string,
  value: EditableValue,
): DataFile {
  if (!file.ok) return file;
  const current = file.rows[row];
  if (current === undefined) return file;
  return { ...file, rows: file.rows.with(row, { ...current, [key]: value }) };
}

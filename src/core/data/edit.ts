import Papa from 'papaparse';
import { type Column, type Dataset, newId, type Row, type RowFormat } from './dataset';
import { parseInterval } from './parse';
import { MAX_ROWS, parseDelimited, type TextTable } from './table';

// Everything the data table can do to a dataset. These change the dataset they
// are given, so the caller passes an Immer draft or a copy.

export interface CellRange {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const blankRow = (): Row => ({ id: newId('r'), cells: {} });

/** Columns the user has not named are called this, numbered. */
export const nextColumnName = (columns: readonly Column[]): string => {
  const names = new Set(columns.map((c) => c.name));
  let n = columns.length + 1;
  while (names.has(`Column ${n}`)) n += 1;
  return `Column ${n}`;
};

const ensure = (d: Dataset, row: number, column = 0) => {
  while (d.rows.length <= row) d.rows.push(blankRow());
  while (d.columns.length <= column) d.columns.push({ id: newId('c'), name: nextColumnName(d.columns) });
};

export function setCell(d: Dataset, row: number, column: number, value: string): void {
  ensure(d, value === '' ? Math.min(row, d.rows.length - 1) : row, column);
  const target = d.rows[row];
  const id = d.columns[column]!.id;
  if (!target) return;
  if (value === '') delete target.cells[id];
  else target.cells[id] = value;
}

/**
 * Types a value into a cell. "1.52 (1.20–1.90)" in the estimate column of an
 * interval fills the lower and upper columns too, when they are known.
 */
export function typeCell(d: Dataset, row: number, column: number, value: string, interval?: { estimate: string; low: string; high: string }): void {
  const parts = interval && d.columns[column]?.id === interval.estimate ? parseInterval(value) : null;
  if (!parts) {
    setCell(d, row, column, value);
    return;
  }
  setCell(d, row, column, parts.estimate);
  const place = (id: string, text: string) => {
    const at = d.columns.findIndex((c) => c.id === id);
    if (at >= 0) setCell(d, row, at, text);
  };
  place(interval!.low, parts.low);
  place(interval!.high, parts.high);
}

export const cellAt = (d: Dataset, row: number, column: number): string => d.rows[row]?.cells[d.columns[column]?.id ?? ''] ?? '';

export const readRange = (d: Dataset, r: CellRange): TextTable =>
  Array.from({ length: r.bottom - r.top + 1 }, (_, i) =>
    Array.from({ length: r.right - r.left + 1 }, (_, j) => cellAt(d, r.top + i, r.left + j)));

export function clearRange(d: Dataset, r: CellRange): void {
  for (let row = r.top; row <= Math.min(r.bottom, d.rows.length - 1); row += 1) {
    for (let column = r.left; column <= r.right; column += 1) setCell(d, row, column, '');
  }
  trimEnd(d);
}

/** Blank rows at the end are only visual, so they are not kept. */
export function trimEnd(d: Dataset): void {
  while (d.rows.length && !d.rows.at(-1)!.format && Object.keys(d.rows.at(-1)!.cells).length === 0) d.rows.pop();
}

/** Pastes a block, growing the table as needed. Returns the range it covers. */
export function pasteBlock(
  d: Dataset, pasted: TextTable, at: CellRange, interval?: { estimate: string; low: string; high: string }
): CellRange {
  const block = pasted.slice(0, Math.max(1, MAX_ROWS - at.top));
  const height = block.length;
  const width = Math.max(...block.map((r) => r.length));
  // One copied block fills a larger selection when it fits a whole number of times.
  const rows = at.bottom - at.top + 1;
  const columns = at.right - at.left + 1;
  const downs = rows % height === 0 ? rows / height : 1;
  const acrosses = columns % width === 0 ? columns / width : 1;
  const covered = { top: at.top, left: at.left, bottom: at.top + height * downs - 1, right: at.left + width * acrosses - 1 };
  ensure(d, covered.bottom, covered.right);
  const lowAt = interval ? d.columns.findIndex((c) => c.id === interval.low) : -1;
  const split = lowAt < covered.left || lowAt > covered.right ? interval : undefined;
  for (let r = covered.top; r <= covered.bottom; r += 1) {
    for (let c = covered.left; c <= covered.right; c += 1) {
      typeCell(d, r, c, block[(r - covered.top) % height]![(c - covered.left) % width] ?? '', split);
    }
  }
  trimEnd(d);
  return covered;
}

/** Copies the first row of the range into the rest of it. */
export function fillDown(d: Dataset, r: CellRange): void {
  for (let column = r.left; column <= r.right; column += 1) {
    const value = cellAt(d, r.top, column);
    for (let row = r.top + 1; row <= r.bottom; row += 1) setCell(d, row, column, value);
  }
}

export function insertRows(d: Dataset, at: number, count: number): void {
  ensure(d, at - 1);
  d.rows.splice(at, 0, ...Array.from({ length: count }, blankRow));
}

export function deleteRows(d: Dataset, from: number, to: number): void {
  d.rows.splice(from, to - from + 1);
}

export function duplicateRows(d: Dataset, from: number, to: number): void {
  const copies = d.rows.slice(from, to + 1).map((row): Row => ({ id: newId('r'), cells: { ...row.cells }, ...(row.format ? { format: { ...row.format } } : {}) }));
  d.rows.splice(to + 1, 0, ...copies);
}

/** Moves rows so that they start before the row now at `before`. Returns where they start. */
export function moveRows(d: Dataset, from: number, to: number, before: number): number {
  if (before >= from && before <= to + 1) return from;
  const moved = d.rows.splice(from, to - from + 1);
  const at = before > to ? before - moved.length : before;
  d.rows.splice(at, 0, ...moved);
  return at;
}

export function formatRows(d: Dataset, from: number, to: number, patch: { [K in keyof RowFormat]?: RowFormat[K] | null }): void {
  for (const row of d.rows.slice(from, to + 1)) {
    const next: RowFormat = { ...row.format, ...patch } as RowFormat;
    for (const key of Object.keys(next) as (keyof RowFormat)[]) if (!next[key]) delete next[key];
    if (Object.keys(next).length) row.format = next;
    else delete row.format;
  }
}

export function insertColumn(d: Dataset, at: number, name?: string): string {
  const column = { id: newId('c'), name: name ?? nextColumnName(d.columns) };
  d.columns.splice(at, 0, column);
  return column.id;
}

export function deleteColumn(d: Dataset, id: string): void {
  d.columns = d.columns.filter((c) => c.id !== id);
  for (const row of d.rows) delete row.cells[id];
}

/**
 * Reads text from the clipboard as a block of cells. Only tabs separate cells
 * here: "Smith et al., 2010" is one of them. The shape stays, blank edges
 * included, because the block goes where the user points.
 */
export function parseClipboard(text: string): TextTable {
  const source = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!source) return [];
  const quoted = source.includes('"') && (source.includes('\t') || /^"[\s\S]*\n[\s\S]*"$/.test(source));
  const rows = (quoted ? Papa.parse<string[]>(source, { delimiter: '\t' }).data : source.split('\n').map((l) => l.split('\t')))
    .map((row) => row.map((c) => c.trim()));
  const width = Math.max(...rows.map((r) => r.length));
  return rows.map((row) => Array.from({ length: width }, (_, i) => row[i] ?? ''));
}

/** A whole table copied as comma- or semicolon-separated text, or null. "1,5" is a number, not two cells. */
export function parseListed(text: string): TextTable | null {
  const lines = text.split(/\r\n?|\n/).filter((l) => l.trim());
  if (text.includes('\t') || lines.length < 2 || !lines.every((l) => /[;,]/.test(l)) || lines.every((l) => /^\s*[<>]?[-+]?\d+,\d+\s*$/.test(l))) return null;
  const { rows } = parseDelimited(text);
  return rows[0] && rows[0].length > 1 ? rows : null;
}

export const isEmptyDataset = (d: Dataset): boolean => d.rows.every((row) => Object.values(row.cells).every((v) => !v.trim()));

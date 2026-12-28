import { type ParsedNumber, parseNumber } from './parse';

// Data as the user typed or imported it: every cell stays text, exactly as
// entered, and is read as a number only when a chart needs one. Nothing is
// dropped or guessed on the way in.

export interface Column {
  id: string;
  name: string;
}

/** Per-row appearance, set from the row menu. */
export interface RowFormat {
  color?: string;
  bold?: boolean;
  /** Left out of the figure and of every calculation. */
  excluded?: boolean;
  /** A total the user supplies: drawn as a diamond and never pooled. */
  summary?: boolean;
}

export interface Row {
  id: string;
  cells: Record<string, string>;
  format?: RowFormat;
}

export interface Dataset {
  id: string;
  name: string;
  columns: Column[];
  rows: Row[];
}

let counter = 0;
/** Unique within a project; the random part keeps two sessions apart. */
export const newId = (prefix: string): string => {
  counter += 1;
  return `${prefix}${counter.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
};

/** Headings as names of groups, tests or times: blank ones and repeated ones get a number, because each column stands for itself. */
export function columnNames(columns: readonly Column[]): string[] {
  const names = columns.map((c, i) => c.name.trim() || `Column ${i + 1}`);
  return names.map((name, i) => (names.indexOf(name) === i ? name : `${name} (${names.slice(0, i + 1).filter((n) => n === name).length})`));
}

export type RoleKind = 'text' | 'number' | 'category' | 'event';

/** A part a column can play in a chart, such as "Lower CI". */
export interface RoleDef {
  key: string;
  label: string;
  kind: RoleKind;
  required?: boolean;
  /** Several columns may play this part, e.g. extra text columns. */
  multiple?: boolean;
  /** Normalised header names that mean this role on import. */
  aliases: readonly string[];
  /** Other headings that mean this role, for a column with the right kind of cells that no alias fits. */
  pattern?: RegExp;
  help?: string;
  /**
   * Roles for the ends of an interval typed together with this value: with
   * ['low', 'high'], "1.52 (1.20–1.90)" in this column fills all three.
   */
  interval?: readonly [string, string];
  /** Relative width of the column in the table. */
  width?: 'narrow' | 'normal' | 'wide';
}

/** Role -> ids of the columns that play it. */
export type Mapping = Record<string, string[]>;

export interface RowView {
  id: string;
  /** Position in the full table, from 0. */
  index: number;
  format: RowFormat;
  text: (role: string, nth?: number) => string;
  number: (role: string, nth?: number) => ParsedNumber;
}

/** A dataset seen through a chart's column mapping. */
export interface TableView {
  /** Rows that are neither blank nor excluded. */
  rows: RowView[];
  excludedCount: number;
  has: (role: string) => boolean;
  columns: (role: string) => Column[];
}

const isBlankRow = (row: Row): boolean => Object.values(row.cells).every((v) => !v.trim());

export function viewTable(dataset: Dataset, mapping: Mapping): TableView {
  const byId = new Map(dataset.columns.map((c) => [c.id, c]));
  const roles = new Map(Object.entries(mapping).map(([role, ids]) =>
    [role, ids.map((id) => byId.get(id)).filter((c): c is Column => c !== undefined)]));
  const columns = (role: string) => roles.get(role) ?? [];
  let excludedCount = 0;
  const rows: RowView[] = [];
  dataset.rows.forEach((row, index) => {
    if (isBlankRow(row)) return;
    if (row.format?.excluded) {
      excludedCount += 1;
      return;
    }
    const text = (role: string, nth = 0) => {
      const column = columns(role)[nth];
      return column ? (row.cells[column.id] ?? '').trim() : '';
    };
    rows.push({ id: row.id, index, format: row.format ?? {}, text, number: (role, nth) => parseNumber(text(role, nth)) });
  });
  return { rows, excludedCount, columns, has: (role) => columns(role).length > 0 };
}

/** A new table with one column per role, already mapped. */
export function datasetFromRoles(
  name: string, roles: readonly { role: string; name: string }[], rows: readonly (readonly string[])[]
): { dataset: Dataset; mapping: Mapping } {
  const columns = roles.map((r) => ({ id: newId('c'), name: r.name }));
  const mapping: Mapping = {};
  roles.forEach((r, i) => { (mapping[r.role] ??= []).push(columns[i]!.id); });
  const make = (values: readonly string[]): Row => ({
    id: newId('r'),
    cells: Object.fromEntries(columns.map((c, i) => [c.id, values[i] ?? '']).filter(([, v]) => v !== ''))
  });
  return {
    dataset: { id: newId('d'), name, columns, rows: rows.map(make) },
    mapping
  };
}

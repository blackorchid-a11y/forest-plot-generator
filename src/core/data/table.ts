import Papa from 'papaparse';
import { type Dataset, type Mapping, newId, type RoleDef } from './dataset';
import { type ColumnFacts, columnFacts, isNumeric, normaliseHeader } from './facts';
import { parseInterval } from './parse';

// Turning a file, a sheet or a paste into a dataset with its columns matched
// to a chart. Columns are matched by name; position is a last resort, and the
// caller is told so it can ask the user to check.

export type TextTable = string[][];

/** Limits that keep a mistaken file from freezing the app. */
export const MAX_ROWS = 50000;
export const MAX_COLUMNS = 256;

const clean = (cell: unknown): string => String(cell ?? '').replace(/\u00A0/g, ' ').replace(/\r\n?/g, '\n').trim();

/** Same number of cells in every row, without blank rows and columns at the edges. */
export function tidy(rows: readonly (readonly unknown[])[]): TextTable {
  let table = rows.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLUMNS).map(clean));
  while (table.length && table[0]!.every((c) => !c)) table.shift();
  while (table.length && table.at(-1)!.every((c) => !c)) table.pop();
  const used = table.reduce((widest, row) => {
    const last = row.findLastIndex((c) => c !== '');
    return Math.max(widest, last + 1);
  }, 0);
  table = table.map((row) => Array.from({ length: used }, (_, i) => row[i] ?? ''));
  while (table.length && table[0]!.length > 1 && table.every((row) => !row[0])) table = table.map((row) => row.slice(1));
  return table;
}

/** Reads CSV, semicolon- or tab-separated text, finding the separator itself. */
export function parseDelimited(text: string): { rows: TextTable; problems: number; truncated: boolean } {
  const source = text.replace(/^\uFEFF/, '');
  const result = Papa.parse<string[]>(source, { delimiter: guessDelimiter(source), skipEmptyLines: false });
  const rows = tidy(result.data);
  const truncated = result.data.length > MAX_ROWS && result.data.slice(MAX_ROWS).some((row) => row.some((c) => clean(c)));
  return { rows, truncated, problems: result.errors.filter((e) => e.type === 'Quotes').length };
}

function guessDelimiter(text: string): string {
  // Tabs come from spreadsheets. A semicolon file is a European CSV, whose
  // commas are decimal marks, so it wins whenever it splits rows evenly.
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  const counts = (mark: string) => lines.map((line) => line.replace(/"[^"]*"/g, '').split(mark).length - 1);
  const steady = (mark: string) => {
    const n = counts(mark);
    return n.length > 0 && n[0]! > 0 && n.filter((v) => v === n[0]).length >= n.length * 0.6;
  };
  if (steady('\t')) return '\t';
  if (steady(';')) return ';';
  if (steady(',')) return ',';
  const best = ['\t', ';', ',', '|'].map((mark) => ({ mark, total: counts(mark).reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total)[0]!;
  return best.total > 0 ? best.mark : ',';
}

/** Whether the first row holds column names rather than data. */
export function looksLikeHeader(rows: TextTable, roles: readonly RoleDef[] = []): boolean {
  const first = rows[0];
  if (!first || first.every((c) => !c)) return false;
  if (first.some(isNumeric)) return false;
  const aliases = new Set(roles.flatMap((r) => [...r.aliases, normaliseHeader(r.label)]));
  if (first.filter((c) => c && aliases.has(normaliseHeader(c))).length >= 1 && rows.length > 1) {
    // A first row that repeats a known name is a header, unless every other
    // row looks just like it (a one-column list of words, say).
    return true;
  }
  return rows.slice(1, 30).some((row) => row.some(isNumeric));
}

export interface ColumnMatch {
  /** For each column, the role it plays, or null. */
  roles: (string | null)[];
  /** True when position rather than name decided, so the user should check. */
  guessed: boolean;
}

/** Finds which column plays which role. */
export function matchColumns(headers: readonly string[], body: TextTable, roles: readonly RoleDef[]): ColumnMatch {
  const out: (string | null)[] = headers.map(() => null);
  const facts = headers.map((h, i) => columnFacts(h, body.slice(0, 500).map((row) => row[i] ?? '')));
  const free = (i: number) => out[i] === null;
  const filled = (key: string) => out.includes(key);

  // An exact label match beats an alias, and aliases count in the order given.
  // A heading counts whole first, then without a unit in brackets.
  for (const role of roles) {
    const label = normaliseHeader(role.label);
    const found = facts.findIndex((f, i) => free(i) && f.name !== '' && f.name === label);
    if (found >= 0) out[found] = role.key;
  }
  for (const part of ['name', 'bare'] as const) {
    for (const role of roles) {
      if (filled(role.key) && !role.multiple) continue;
      for (const alias of role.aliases) {
        const found = facts.findIndex((f, i) => free(i) && f[part] === alias);
        if (found < 0) continue;
        out[found] = role.key;
        if (!role.multiple) break;
      }
    }
  }
  // Limits and counts are written too many ways to list.
  for (const role of roles) {
    if (filled(role.key) || !role.pattern) continue;
    const found = facts.findIndex((f, i) => free(i) && (role.kind === 'event' ? f.distinct <= 8 && f.repeats : f.numeric) && role.pattern!.test(f.name));
    if (found >= 0) out[found] = role.key;
  }

  const matched = out.some((r) => r !== null);
  let guessed = false;
  // A named column that means nothing here is something else, so optional
  // roles stay empty once any name was recognised.
  const missing = roles.filter((r) => !filled(r.key) && (r.required || (!matched && r.key === 'subgroup')));
  for (const role of missing) {
    // The first kind of column that is there; a column that only numbers the rows never counts as data.
    const suits: ((f: ColumnFacts) => boolean)[] = role.kind === 'event' ? [(f) => f.twoValues, (f) => f.distinct <= 8 && f.repeats]
      : role.kind === 'number' ? [(f) => f.numeric]
        : role.kind === 'category' ? [(f) => !f.numeric && f.repeats, (f) => !f.numeric, (f) => f.whole && f.repeats && f.distinct <= 12]
          : [(f) => !f.numeric, (f) => f.whole && !f.repeats];
    // A part that several columns can play, such as "one column per group", takes all that fit.
    let found: number;
    do {
      found = -1;
      for (const suit of suits) {
        found = facts.findIndex((f, i) => free(i) && !f.empty && (!f.counter || role.kind === 'text') && suit(f));
        if (found >= 0) break;
      }
      if (found >= 0) {
        out[found] = role.key;
        guessed = true;
      }
    } while (role.multiple && found >= 0);
  }
  return { roles: out, guessed };
}

export interface PreparedTable {
  headers: string[];
  body: TextTable;
  match: ColumnMatch;
  /** Names of the columns that were split into value, lower and upper. */
  split: string[];
}

/** Everything the import preview shows, ready to turn into a dataset. */
export function prepareTable(rows: TextTable, roles: readonly RoleDef[], headerRow: number | null): PreparedTable {
  const width = rows[0]?.length ?? 0;
  let headers = headerRow === null
    ? Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
    : Array.from({ length: width }, (_, i) => rows[headerRow]?.[i]?.replace(/\s+/g, ' ') || `Column ${i + 1}`);
  let body = rows.slice(headerRow === null ? 0 : headerRow + 1).filter((row) => row.some((c) => c));

  // "1.52 (1.20–1.90)" in one column becomes three, when the chart wants
  // the ends of the interval and no column gives them already.
  const split: string[] = [];
  const target = roles.find((r) => r.interval);
  if (target) {
    const before = matchColumns(headers, body, roles).roles;
    const [low, high] = target.interval!;
    if (!before.includes(low) || !before.includes(high)) {
      const at = headers.findIndex((_, i) => {
        const cells = body.map((row) => row[i]!).filter(Boolean);
        return cells.length > 0 && cells.filter((c) => parseInterval(c)).length >= cells.length * 0.6;
      });
      if (at >= 0) {
        const name = headers[at]!;
        const base = name.replace(/\s*[([].*$/, '').trim() || target.label;
        split.push(name);
        headers = [...headers.slice(0, at), base, 'Lower CI', 'Upper CI', ...headers.slice(at + 1)];
        body = body.map((row) => {
          const parts = parseInterval(row[at]!);
          return [...row.slice(0, at), ...(parts ? [parts.estimate, parts.low, parts.high] : [row[at]!, '', '']), ...row.slice(at + 1)];
        });
        const match = matchColumns(headers, body, roles);
        match.roles[at] = target.key;
        match.roles[at + 1] = low;
        match.roles[at + 2] = high;
        match.roles.forEach((r, i) => { if (i !== at && r === target.key) match.roles[i] = null; });
        return { headers, body, match, split };
      }
    }
  }
  return { headers, body, match: matchColumns(headers, body, roles), split };
}

/** Builds the dataset and mapping once the user agrees with the preview. */
export function buildDataset(
  name: string, headers: readonly string[], body: TextTable, columnRoles: readonly (string | null)[]
): { dataset: Dataset; mapping: Mapping } {
  const columns = headers.map((header) => ({ id: newId('c'), name: header }));
  const mapping: Mapping = {};
  columnRoles.forEach((role, i) => { if (role && columns[i]) (mapping[role] ??= []).push(columns[i].id); });
  return {
    dataset: {
      id: newId('d'), name, columns,
      rows: body.map((row) => ({
        id: newId('r'), cells: Object.fromEntries(columns.map((c, i) => [c.id, row[i] ?? '']).filter(([, v]) => v !== ''))
      }))
    },
    mapping
  };
}

/** Text for the clipboard, quoted the way spreadsheets expect. */
export const toDelimited = (rows: TextTable, mark: '\t' | ',' = '\t'): string => rows
  .map((row) => row.map((cell) => (cell.includes(mark) || /["\n\r]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(mark))
  .join('\r\n');

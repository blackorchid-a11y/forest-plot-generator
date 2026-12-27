import { readNumber } from '@core/data/read';
import type { Issue } from '@core/chart/contract';
import { distinct, seriesStyle } from '@core/chart/series';
import { columnNames, type RowView, type TableView } from '@core/data/dataset';
import { sum } from '@core/stats/summary';
import { type CategoriesSpec, PAIR } from './spec';

/** What a table holds, whichever way it was written down. Names are in data order. */
export interface Tally {
  /** Each patient is in one category; false for outcomes that each have their own total. */
  exclusive: boolean;
  categories: string[];
  groups: string[];
  /** By category, then group. */
  counts: number[][];
  totals: number[][];
  /** People measured in every group shown: the category each had there (-2 in a hidden group), and how many had this combination. */
  pairs: { picks: number[]; n: number }[] | null;
  strata: { name: string; counts: number[][] }[] | null;
}

interface Entry {
  category: string;
  group: string;
  count: number;
  stratum: string;
}

const zeros = (rows: number, columns: number): number[][] => Array.from({ length: rows }, () => new Array<number>(columns).fill(0));

/** Reads a number of patients; anything else becomes an issue. With several columns of numbers it is an issue of the row, so that only the wrong cell is marked. */
function readCount(row: RowView, role: string, issues: Issue[], nth?: number): number | null {
  const { value, problem } = readNumber(row, role, { nth, count: true });
  if (value !== null && value >= 0 && Number.isInteger(value)) return value;
  if (problem || value !== null) {
    issues.push({ severity: 'warning', message: `Row ${row.index + 1}: “${row.text(role, nth)}” is not a number of patients.`, rowId: row.id, ...(nth === undefined ? { role } : {}) });
  }
  return null;
}

export function readTally(table: TableView, spec: CategoriesSpec, issues: Issue[]): Tally {
  if (spec.input === 'events') return readEvents(table, issues);
  if (spec.input === 'table') return spec.paired ? readPaired(table, issues) : tally(readTable(table, spec, issues));
  return readLong(table, spec, issues);
}

function tally(entries: readonly Entry[], order?: { categories?: string[]; groups?: string[] }): Tally {
  const categories = order?.categories ?? distinct(entries.map((e) => e.category));
  const groups = order?.groups ?? distinct(entries.map((e) => e.group));
  const [rowOf, columnOf] = [new Map(categories.map((c, i) => [c, i])), new Map(groups.map((g, i) => [g, i]))];
  const count = (own: readonly Entry[]) => {
    const counts = zeros(categories.length, groups.length);
    for (const e of own) counts[rowOf.get(e.category)!]![columnOf.get(e.group)!]! += e.count;
    return counts;
  };
  const counts = count(entries);
  const totals = groups.map((_, j) => sum(counts.map((r) => r[j]!)));
  const strata = distinct(entries.map((e) => e.stratum));
  return {
    exclusive: true, categories, groups, counts, totals: counts.map(() => totals), pairs: null,
    strata: strata.length > 1 ? strata.map((name) => ({ name, counts: count(entries.filter((e) => e.stratum === name)) })) : null
  };
}

/** Rows without a group cannot be compared with the others. */
const withoutGroup = (count: number): Issue =>
  ({ severity: 'warning', message: `${count} ${count === 1 ? 'row has' : 'rows have'} no group and ${count === 1 ? 'is' : 'are'} left out.`, role: 'group' });

/** One row per patient, or one row per combination with its count. */
function readLong(table: TableView, { input, groups: settings }: CategoriesSpec, issues: Issue[]): Tally {
  const groups = table.rows.map((r) => r.text('group'));
  const grouped = groups.some(Boolean);
  const strata = table.rows.map((r) => r.text('stratum') || 'Not given');
  const entries: (Entry & { id: string })[] = [];
  let missing = 0;
  let loose = 0;
  table.rows.forEach((row, i) => {
    const category = row.text('category');
    const count = input === 'raw' ? 1 : readCount(row, 'count', issues);
    if (!category) missing += 1;
    else if (grouped && !groups[i]) loose += 1;
    else if (input !== 'raw' && !row.text('count')) issues.push({ severity: 'warning', message: `Row ${row.index + 1}: the number of patients is missing, so the row is left out.`, rowId: row.id, role: 'count' });
    else if (count !== null) entries.push({ category, group: groups[i]!, count, stratum: strata[i]!, id: row.text('id') });
  });
  if (loose) issues.push(withoutGroup(loose));
  if (entries.length && missing) {
    issues.push({ severity: 'info', message: `${missing} ${missing === 1 ? 'row is' : 'rows are'} left out because the category is missing.` });
  }
  const result = tally(entries);
  if (input === 'raw' && table.has('id') && entries.some((e) => e.id) && result.groups.length > 1) {
    result.pairs = pairUp(entries, result, (group) => seriesStyle(settings, group).hidden, issues);
  }
  return result;
}

/** Follows each patient through the groups. Only those with a result in every group can be compared with themselves. */
function pairUp(
  entries: readonly (Entry & { id: string })[], { categories, groups }: Tally, hidden: (group: string) => boolean, issues: Issue[]
): Tally['pairs'] {
  const start = groups.map((g) => (hidden(g) ? -2 : -1));
  const people = new Map<string, number[]>();
  const repeated = new Set<string>();
  for (const { id, category, group } of entries) {
    if (!id) continue;
    const j = groups.indexOf(group);
    if (start[j] === -2) continue;
    if (!people.has(id)) people.set(id, [...start]);
    const picks = people.get(id)!;
    if (picks[j]! >= 0) repeated.add(id);
    else picks[j] = categories.indexOf(category);
  }
  // A few names in common are different patients with the same number, not a paired study.
  const complete = [...people.values()].filter((p) => !p.includes(-1));
  if (!complete.length || complete.length * 2 < people.size) return null;
  if (repeated.size) {
    issues.push({ severity: 'warning', message: `${[...repeated].slice(0, 3).join(', ')}${repeated.size > 3 ? ` and ${repeated.size - 3} more` : ''} ${repeated.size > 1 ? 'have' : 'has'} more than one row in a group. The paired test uses the first.` });
  }
  const left = people.size - complete.length;
  if (left) issues.push({ severity: 'info', message: `${left} ${left === 1 ? 'patient has' : 'patients have'} no result in every group and ${left === 1 ? 'is' : 'are'} left out of the paired test.` });
  const patterns = new Map<string, { picks: number[]; n: number }>();
  for (const picks of complete) {
    const known = patterns.get(picks.join());
    if (known) known.n += 1; else patterns.set(picks.join(), { picks, n: 1 });
  }
  return [...patterns.values()];
}

/** A group without one of its numbers has no percentages: a blank cell is not a zero. */
function readTable(table: TableView, { transposed }: CategoriesSpec, issues: Issue[]): Entry[] {
  const left = new Set<string>();
  const columns = columnNames(table.columns('count'));
  const filled = columns.map((_, k) => table.rows.some((row) => row.text('count', k)));
  const entries = table.rows.flatMap((row, i) => {
    const name = row.text('label') || `Row ${i + 1}`;
    const some = columns.some((_, k) => row.text('count', k));
    return columns.flatMap((column, k): Entry[] => {
      const wrong: Issue[] = [];
      const count = readCount(row, 'count', wrong, k);
      if (count === null && some && filled[k]) {
        const group = transposed ? name : column;
        left.add(group);
        issues.push({
          severity: 'warning', rowId: row.id, message: wrong[0] ? wrong[0].message.replace(/\.$/, `, so “${group}” is left out.`)
            : `Row ${row.index + 1}: “${group}” has no number for “${transposed ? column : name}”, so its percentages are unknown and it is left out. Type 0 if there were none.`
        });
      }
      return count === null ? [] : [{ category: transposed ? column : name, group: transposed ? name : column, count, stratum: '' }];
    });
  });
  return entries.filter((e) => !left.has(e.group));
}

/** A square table: rows are the first results, columns the second results of the same people. */
function readPaired(table: TableView, issues: Issue[]): Tally {
  const columns = columnNames(table.columns('count'));
  const categories = distinct([...table.rows.map((r) => r.text('label')).filter(Boolean), ...columns]);
  const pairs: NonNullable<Tally['pairs']> = [];
  for (const row of table.rows) {
    const from = categories.indexOf(row.text('label'));
    if (from < 0) continue;
    columns.forEach((column, k) => {
      const n = readCount(row, 'count', issues, k);
      if (n === null && !row.text('count', k)) issues.push({ severity: 'warning', message: `Row ${row.index + 1}: the number for “${column}” is missing and counts as 0.`, rowId: row.id, role: 'count' });
      if (n) pairs.push({ picks: [from, categories.indexOf(column)], n });
    });
  }
  const entries = pairs.flatMap(({ picks, n }) => picks.map((c, j): Entry => ({ category: categories[c]!, group: PAIR[j]!, count: n, stratum: '' })));
  if (table.rows.length && columns.length && categories.length > Math.max(table.rows.length, columns.length)) {
    issues.push({ severity: 'warning', message: 'Rows and columns should have the same names, because both hold the same categories.' });
  }
  return { ...tally(entries, { categories, groups: entries.length ? [...PAIR] : [] }), pairs: pairs.length ? pairs : null };
}

function readEvents(table: TableView, issues: Issue[]): Tally {
  const groups = table.rows.map((r) => r.text('group'));
  const grouped = groups.some(Boolean);
  let loose = 0;
  const entries = table.rows.flatMap((row, i) => {
    const events = readCount(row, 'events', issues);
    const n = readCount(row, 'n', issues);
    if (events === null || n === null) {
      if ((events !== null && !row.text('n')) || (n !== null && !row.text('events'))) {
        issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${n === null ? 'the total' : 'the number with the event'} is missing, so the row is left out.`, rowId: row.id, role: n === null ? 'n' : 'events' });
      }
      return [];
    }
    if (events > n || n === 0) {
      issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${n === 0 ? 'the total is 0' : 'more patients with the event than in total'}.`, rowId: row.id, role: n === 0 ? 'n' : 'events' });
      return [];
    }
    if (grouped && !groups[i]) {
      loose += 1;
      return [];
    }
    return [{ category: row.text('label'), group: groups[i]!, events, n }];
  });
  if (loose) issues.push(withoutGroup(loose));
  const categories = distinct(entries.map((e) => e.category));
  const names = distinct(entries.map((e) => e.group));
  const [counts, totals] = [zeros(categories.length, names.length), zeros(categories.length, names.length)];
  let repeated = 0;
  for (const e of entries) {
    const [i, j] = [categories.indexOf(e.category), names.indexOf(e.group)];
    if (totals[i]![j]) repeated += 1;
    counts[i]![j]! += e.events;
    totals[i]![j]! += e.n;
  }
  if (repeated) issues.push({ severity: 'info', message: 'Rows with the same outcome and group are added together.' });
  return { exclusive: false, categories, groups: names, counts, totals, pairs: null, strata: null };
}

import type { Issue } from '@core/chart/contract';
import { distinct, resolveSeries, type SeriesSettings } from '@core/chart/series';
import type { RowView, TableView } from '@core/data/dataset';
import { typedDecimals } from '@core/data/parse';
import type { Moments } from '@core/stats/compare';
import { tQuantile } from '@core/stats/distributions';
import { DEFAULT_STYLE } from '@core/style';
import type { GroupsSpec } from './spec';

// From the table to one list of values, or one mean and SD, for every group.

export interface Observation {
  value: number;
  /** Who was measured; '' when the table does not say. */
  id: string;
}

export interface Cell {
  group: string;
  /** '' without subgroups. */
  subgroup: string;
  values: Observation[];
  /** A mean typed in, with n and SD where they are known. */
  typed: Moments | null;
}

export interface GroupsData {
  /** Everything found, in the order of the table. */
  allGroups: string[];
  allSubgroups: string[];
  /** What is shown, in the order wanted. */
  groups: string[];
  subgroups: string[];
  /** Every group with every subgroup: subgroups run fastest. */
  cells: Cell[];
  /** The table names the subjects. */
  hasIds: boolean;
  /** Most decimals typed in a value. */
  decimals: number;
}

export const visible = (names: readonly string[], settings: SeriesSettings): string[] =>
  resolveSeries(names, settings, DEFAULT_STYLE).filter((s) => !s.hidden).map((s) => s.name);

export function readGroups(table: TableView, spec: GroupsSpec, issues: Issue[]): GroupsData {
  const cells = new Map<string, Cell>();
  const groups: string[] = [];
  const subgroups: string[] = [];
  const clustered = table.has('subgroup');
  const log = spec.y.scale === 'log';
  let decimals = 0;
  const complain = (row: RowView, message: string, role?: string) =>
    issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${message}`, rowId: row.id, role });
  const cellOf = (group: string, subgroup: string): Cell => {
    const key = JSON.stringify([group, subgroup]);
    let cell = cells.get(key);
    if (!cell) {
      cell = { group, subgroup, values: [], typed: null };
      cells.set(key, cell);
    }
    return cell;
  };
  /** The value of a cell of the table, or null when it is blank or no use. */
  const read = (row: RowView, role: string, nth = 0, flag: string | undefined = role): number | null => {
    const typed = row.number(role, nth);
    if (typed.bad) complain(row, `“${row.text(role, nth)}” is not a number.`, flag);
    if (typed.bound) {
      complain(row, `“${row.text(role, nth)}” is a limit and not a value, so it is left out.`, flag);
      return null;
    }
    if (typed.value !== null) decimals = Math.max(decimals, typedDecimals(row.text(role, nth)));
    return typed.value;
  };
  const positive = (row: RowView, value: number, role?: string): boolean => {
    if (!log || value > 0) return true;
    complain(row, `${value} cannot be shown on a logarithmic axis, so it is left out.`, role);
    return false;
  };

  if (spec.input === 'wide') {
    // Every column is a group, even while it is empty.
    table.columns('value').forEach((c) => groups.push(c.name));
  }
  for (const row of table.rows) {
    const subgroup = clustered ? row.text('subgroup') : '';
    if (spec.input === 'wide') {
      const id = row.text('id') || `row ${row.index + 1}`;
      const names = table.columns('value').map((c) => c.name);
      const values = names.map((_, nth) => read(row, 'value', nth, undefined));
      if (values.every((v) => v === null)) continue;
      if (clustered && !subgroup) {
        complain(row, 'has no subgroup, so it is left out.', 'subgroup');
        continue;
      }
      subgroups.push(subgroup);
      values.forEach((value, i) => {
        if (value !== null && positive(row, value)) cellOf(names[i]!, subgroup).values.push({ value, id });
      });
      continue;
    }
    const group = row.text('group');
    const value = read(row, spec.input === 'summary' ? 'mean' : 'value');
    if (value === null) {
      if (group && spec.input === 'summary' && !row.number('mean').bad) complain(row, 'has no mean.', 'mean');
      continue;
    }
    if (!group || (clustered && !subgroup)) {
      complain(row, `has no ${group ? 'subgroup' : 'group'}, so it is left out.`, group ? 'subgroup' : 'group');
      continue;
    }
    if (!positive(row, value, spec.input === 'summary' ? 'mean' : 'value')) continue;
    if (spec.input === 'summary') {
      const cell = cellOf(group, subgroup);
      if (cell.typed) {
        complain(row, `${[group, subgroup].filter(Boolean).join(', ')} is already in the table, so this row is left out.`, 'group');
        continue;
      }
      cell.typed = readMoments(row, value, spec, read, complain);
    } else cellOf(group, subgroup).values.push({ value, id: row.text('id') });
    groups.push(group);
    subgroups.push(subgroup);
  }

  const allGroups = distinct(groups);
  const allSubgroups = clustered ? distinct(subgroups) : [''];
  const shown = visible(allGroups, spec.groups);
  const shownSub = clustered ? visible(allSubgroups, spec.subgroups) : [''];
  return {
    allGroups, allSubgroups, groups: shown, subgroups: shownSub, decimals, hasIds: spec.input !== 'summary' && table.has('id'),
    cells: shown.flatMap((group) => shownSub.map((subgroup) => cells.get(JSON.stringify([group, subgroup])) ?? { group, subgroup, values: [], typed: null }))
  };
}

function readMoments(
  row: RowView, mean: number, spec: GroupsSpec, read: (row: RowView, role: string) => number | null,
  complain: (row: RowView, message: string, role?: string) => void
): Moments {
  const out: Moments = { n: NaN, mean, sd: NaN };
  const n = read(row, 'n');
  if (n !== null) {
    if (n >= 1 && Number.isInteger(n)) out.n = n;
    else complain(row, 'N has to be a whole number of 1 or more.', 'n');
  }
  if (spec.spread === 'ci') {
    const low = read(row, 'low');
    const high = read(row, 'high');
    if (low === null || high === null) return out;
    if (!(low <= mean && mean <= high)) {
      complain(row, 'the mean has to lie between the lower and upper limit.', 'mean');
      return out;
    }
    // The other way round from a t interval, which is how a mean's interval is made.
    if (out.n > 1) out.sd = ((high - low) / 2 / tQuantile((1 + spec.level) / 2, out.n - 1)) * Math.sqrt(out.n);
    if (Math.abs(high - mean - (mean - low)) > (high - low) * 0.1) {
      complain(row, 'the mean is not in the middle of its interval, so the SD calculated from it is rough.', 'low');
    }
    return out;
  }
  const spread = read(row, spec.spread);
  if (spread === null) return out;
  if (spread < 0) complain(row, `${spec.spread.toUpperCase()} cannot be below 0.`, spec.spread);
  else out.sd = spec.spread === 'sd' ? spread : spread * Math.sqrt(out.n);
  return out;
}

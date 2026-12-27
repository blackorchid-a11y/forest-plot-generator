import { isFilled, Reader, visible } from '@charts/shared/reading';
import type { Issue } from '@core/chart/contract';
import { distinct } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import type { Moments } from '@core/stats/compare';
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

export function readGroups(table: TableView, spec: GroupsSpec, issues: Issue[]): GroupsData {
  const cells = new Map<string, Cell>();
  const groups: string[] = [];
  const subgroups: string[] = [];
  const clustered = isFilled(table, 'subgroup');
  const reader = new Reader(issues, spec.y.scale === 'log');
  const cellOf = (group: string, subgroup: string): Cell => {
    const key = JSON.stringify([group, subgroup]);
    let cell = cells.get(key);
    if (!cell) {
      cell = { group, subgroup, values: [], typed: null };
      cells.set(key, cell);
    }
    return cell;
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
      const values = names.map((_, nth) => reader.number(row, 'value', nth, undefined));
      if (values.every((v) => v === null)) continue;
      if (clustered && !subgroup) {
        reader.complain(row, 'has no subgroup, so it is left out.', 'subgroup');
        continue;
      }
      subgroups.push(subgroup);
      values.forEach((value, i) => {
        if (value !== null && reader.fits(row, value)) cellOf(names[i]!, subgroup).values.push({ value, id });
      });
      continue;
    }
    const group = row.text('group');
    const value = reader.number(row, spec.input === 'summary' ? 'mean' : 'value');
    if (value === null) {
      if (group && spec.input === 'summary' && !row.number('mean').bad) reader.complain(row, 'has no mean.', 'mean');
      continue;
    }
    if (!group || (clustered && !subgroup)) {
      reader.complain(row, `has no ${group ? 'subgroup' : 'group'}, so it is left out.`, group ? 'subgroup' : 'group');
      continue;
    }
    if (!reader.fits(row, value, spec.input === 'summary' ? 'mean' : 'value')) continue;
    if (spec.input === 'summary') {
      const cell = cellOf(group, subgroup);
      if (cell.typed) {
        reader.complain(row, `${[group, subgroup].filter(Boolean).join(', ')} is already in the table, so this row is left out.`, 'group');
        continue;
      }
      cell.typed = reader.moments(row, value, spec.spread, spec.level);
    } else cellOf(group, subgroup).values.push({ value, id: row.text('id') });
    groups.push(group);
    subgroups.push(subgroup);
  }

  const allGroups = distinct(groups);
  const allSubgroups = clustered ? distinct(subgroups) : [''];
  const shown = visible(allGroups, spec.groups);
  const shownSub = clustered ? visible(allSubgroups, spec.subgroups) : [''];
  return {
    allGroups, allSubgroups, groups: shown, subgroups: shownSub, decimals: reader.decimals, hasIds: spec.input !== 'summary' && isFilled(table, 'id'),
    cells: shown.flatMap((group) => shownSub.map((subgroup) => cells.get(JSON.stringify([group, subgroup])) ?? { group, subgroup, values: [], typed: null }))
  };
}

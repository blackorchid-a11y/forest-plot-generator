import type { Issue } from '@core/chart/contract';
import { mean } from '@core/stats/summary';
import type { Cell, GroupsData } from './data';
import type { GroupsSpec } from './spec';

// Which values belong to the same subject, and so which factors vary within
// subjects. A name found in several groups makes the groups paired.

export interface Subject {
  id: string;
  /** Their value in every cell, null where they were not measured. */
  values: (number | null)[];
}

export interface Pairing {
  /** The same subjects were measured in every group. */
  groups: boolean;
  /** The same subjects were measured in every subgroup of a group. */
  subgroups: boolean;
  subjects: Subject[];
}

const UNPAIRED: Pairing = { groups: false, subgroups: false, subjects: [] };

/** Whether at least half of the subjects seen in one `level` of a factor turn up in several. */
function repeats(cells: readonly Cell[], level: (c: Cell) => string, other: (c: Cell) => string): boolean {
  const seen = new Map<string, Set<string>>();
  for (const cell of cells) {
    for (const { id } of cell.values) {
      if (!id) continue;
      const key = JSON.stringify([id, other(cell)]);
      let levels = seen.get(key);
      if (!levels) seen.set(key, (levels = new Set()));
      levels.add(level(cell));
    }
  }
  const several = [...seen.values()].filter((s) => s.size > 1).length;
  return several > 0 && several >= seen.size / 2;
}

export function findPairs(data: GroupsData, spec: GroupsSpec, issues: Issue[]): Pairing {
  if (spec.input === 'summary' || spec.paired === 'no') return UNPAIRED;
  const wanted = spec.paired === 'yes' || spec.display === 'lines';
  if (!data.hasIds && !(spec.input === 'wide' && wanted)) {
    if (wanted) {
      issues.push({
        severity: 'warning',
        message: 'To connect or pair values the graph has to know who is who: choose the column that names the subjects.'
      });
    }
    return UNPAIRED;
  }
  const groups = repeats(data.cells, (c) => c.group, (c) => c.subgroup);
  const subgroups = repeats(data.cells, (c) => c.subgroup, (c) => c.group);
  if (!groups && !subgroups) {
    if (wanted && data.groups.length > 1) {
      issues.push({ severity: 'warning', message: 'Hardly any subject was measured in more than one group, so the groups are compared as independent.' });
    }
    if (spec.test !== 'none' && data.cells.some((c) => { const ids = c.values.map((v) => v.id).filter(Boolean); return new Set(ids).size < ids.length; })) {
      issues.push({ severity: 'warning', message: 'Some subjects have several values in one group. The tests count every value as a different subject, so P is too small; use one value per subject, such as the mean.' });
    }
    return UNPAIRED;
  }
  // Without pairs across a factor, the same name in two of its levels is two people.
  const found = new Map<string, number[][]>();
  data.cells.forEach((cell, at) => {
    for (const { id, value } of cell.values) {
      if (!id) continue;
      const key = JSON.stringify([id, groups ? '' : cell.group, subgroups ? '' : cell.subgroup]);
      let values = found.get(key);
      if (!values) found.set(key, (values = data.cells.map(() => [])));
      values[at]!.push(value);
    }
  });
  const subjects = [...found].map(([key, values]): Subject => ({
    id: (JSON.parse(key) as string[])[0]!, values: values.map((v) => (v.length ? mean(v) : null))
  }));
  if ([...found.values()].some((s) => s.some((v) => v.length > 1))) {
    issues.push({ severity: 'warning', message: 'Some subjects have several values in the same group. Their average is used in the paired comparison.' });
  }
  return { groups, subgroups, subjects };
}

/** Subjects with a value in each of these cells, and those values. */
export const completeRows = (subjects: readonly Subject[], cells: readonly number[]): number[][] =>
  subjects.map((s) => cells.map((c) => s.values[c]!)).filter((row) => row.every((v) => v !== null));

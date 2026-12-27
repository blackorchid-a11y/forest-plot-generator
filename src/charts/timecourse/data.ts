import { isFilled, Reader, visible } from '@charts/shared/reading';
import type { Issue } from '@core/chart/contract';
import { distinct } from '@core/chart/series';
import { columnNames, type TableView } from '@core/data/dataset';
import type { Moments } from '@core/stats/compare';
import { mean } from '@core/stats/summary';
import type { TimeSpec } from './spec';
import { type Course, readTimes } from './times';

// From the table to every subject's course, or to one mean per group and time.

export interface Subject {
  id: string;
  /** Place in the list of groups. */
  group: number;
  /** One value per time, null where not measured. */
  values: (number | null)[];
}

export interface TimeData {
  allGroups: string[];
  groups: string[];
  course: Course;
  /** Empty for published means. */
  subjects: Subject[];
  /** [group][time] */
  typed: (Moments | null)[][] | null;
  /** Whether values of one subject can be followed over time. */
  followed: boolean;
  /** Most of the subjects were measured in every group. */
  crossover: boolean;
  decimals: number;
}

/** The name of the only group when the table has no groups. */
export const ONE_GROUP = '';

export function readCourse(table: TableView, spec: TimeSpec, issues: Issue[]): TimeData {
  const reader = new Reader(issues, spec.y.scale === 'log');
  const grouped = isFilled(table, 'group');
  const wide = spec.input === 'wide';
  const summary = spec.input === 'summary';
  const entries: { group: string; time: string; id: string; value: number; typed: Moments | null }[] = [];
  const groupNames: string[] = [];
  const timeNames: string[] = wide ? columnNames(table.columns('value')) : [];
  let blank = false;

  for (const row of table.rows) {
    const group = grouped ? row.text('group') : ONE_GROUP;
    if (wide) {
      const values = timeNames.map((_, nth) => reader.number(row, 'value', nth, undefined));
      if (values.every((v) => v === null)) continue;
      if (grouped && !group) {
        reader.complain(row, 'has no group, so it is left out.', 'group');
        continue;
      }
      groupNames.push(group);
      const id = row.text('id') || `row ${row.index + 1}`;
      values.forEach((value, i) => {
        if (value !== null && reader.fits(row, value)) entries.push({ group, time: timeNames[i]!, id, value, typed: null });
      });
      continue;
    }
    const role = summary ? 'mean' : 'value';
    const time = row.text('time');
    const value = reader.number(row, role);
    if (value === null) {
      // A time without a value still belongs on the axis.
      if (time && group && !row.number(role).bad) timeNames.push(time);
      continue;
    }
    if (!time || (grouped && !group)) {
      reader.complain(row, `has no ${time ? 'group' : 'time'}, so it is left out.`, time ? 'group' : 'time');
      continue;
    }
    if (!reader.fits(row, value, role)) continue;
    const id = row.text('id');
    if (!id) blank = true;
    timeNames.push(time);
    groupNames.push(group);
    if (summary && entries.some((e) => e.group === group && e.time === time)) {
      reader.complain(row, `${[group, time].filter(Boolean).join(', ')} is already in the table, so this row is left out.`, 'time');
      continue;
    }
    entries.push({ group, time, id, value, typed: summary ? reader.moments(row, value, spec.spread, spec.level) : null });
  }

  const allGroups = distinct(groupNames);
  const groups = visible(allGroups, spec.groups);
  // Times that were only typed as headings of empty columns are not shown.
  const measured = new Set(entries.map((e) => e.time));
  const course = readTimes(distinct(timeNames).filter((t) => measured.has(t)));
  const place = new Map(course.times.map((t, i) => [t.name, i]));
  const at = new Map(groups.map((g, i) => [g, i]));
  const followed = wide || (!summary && isFilled(table, 'id'));
  const data: TimeData = {
    allGroups, groups, course, subjects: [], typed: summary ? groups.map(() => course.times.map(() => null)) : null, followed, crossover: false,
    decimals: reader.decimals
  };

  const values = new Map<string, number[][]>();
  entries.forEach((e, i) => {
    const group = at.get(e.group);
    if (group === undefined) return;
    if (data.typed) {
      data.typed[group]![place.get(e.time)!] = e.typed;
      return;
    }
    // Without names every value is a subject of its own.
    const key = JSON.stringify([group, followed && e.id ? e.id : `#${i}`]);
    let own = values.get(key);
    if (!own) values.set(key, (own = course.times.map(() => [])));
    own[place.get(e.time)!]!.push(e.value);
  });
  let repeated = 0;
  data.subjects = [...values].map(([key, own]) => {
    const [group, id] = JSON.parse(key) as [number, string];
    if (own.some((v) => v.length > 1)) repeated += 1;
    return { id, group, values: own.map((v) => (v.length ? mean(v) : null)) };
  });
  if (repeated) {
    issues.push({ severity: 'warning', message: `${repeated} ${repeated === 1 ? 'subject has' : 'subjects have'} several values at one time. Their average is used.` });
  }
  if (followed && blank && !wide) issues.push({ severity: 'warning', message: 'Rows without a subject count in the means but cannot be followed over time.' });
  data.crossover = followed && isCrossover(data);
  return data;
}

/** Whether at least half of the subjects appear in several groups. */
function isCrossover({ subjects, groups }: TimeData): boolean {
  if (groups.length < 2) return false;
  const seen = new Map<string, Set<number>>();
  for (const { id, group } of subjects) seen.set(id, (seen.get(id) ?? new Set()).add(group));
  const several = [...seen.values()].filter((s) => s.size > 1).length;
  return several > 0 && several >= seen.size / 2;
}

/** Place of the time that changes are counted from. */
export const baselineOf = ({ course }: Pick<TimeData, 'course'>, spec: TimeSpec): number =>
  Math.max(0, course.times.findIndex((t) => t.name === spec.baseline));

/** Every value as a change from the same subject's baseline. */
export function changes(data: TimeData, spec: TimeSpec, issues: Issue[]): TimeData {
  if (spec.change === 'none') return data;
  if (!data.followed) {
    issues.push({
      severity: 'warning',
      message: data.typed ? 'Changes from baseline need the individual values, so the means are shown as they are.'
        : 'Changes from baseline need a column with the subjects, so the values are shown as they are.'
    });
    return data;
  }
  const from = baselineOf(data, spec);
  const usable = data.subjects.filter((s) => s.values[from] !== null && (spec.change === 'difference' || s.values[from] !== 0));
  const dropped = data.subjects.length - usable.length;
  if (dropped) {
    issues.push({
      severity: 'warning',
      message: `${dropped} ${dropped === 1 ? 'subject has' : 'subjects have'} no baseline${spec.change === 'percent' ? ' other than 0' : ''} to count a change from and ${
        dropped === 1 ? 'is' : 'are'} left out.`
    });
  }
  return {
    ...data, decimals: spec.change === 'percent' ? Math.max(1, Math.min(data.decimals, 1)) : data.decimals,
    subjects: usable.map((s) => {
      const base = s.values[from]!;
      return { ...s, values: s.values.map((v) => (v === null ? null : spec.change === 'percent' ? ((v - base) / Math.abs(base)) * 100 : tidy(v - base))) };
    })
  };
}

/** Takes the rounding noise out of a difference such as 0.3 − 0.1. */
const tidy = (v: number): number => Number(v.toPrecision(12));

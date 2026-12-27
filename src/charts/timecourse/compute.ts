import { type CellSummary, type Centre, NEEDS_VALUES, summariseCell, valueDecimals } from '@charts/shared/centre';
import type { BaseResult, Issue } from '@core/chart/contract';
import type { TableView } from '@core/data/dataset';
import { analyseCourse, noAnalysis, type TimeAnalysis } from './analysis';
import { baselineOf, changes, readCourse, type TimeData } from './data';
import type { TimeSpec } from './spec';
import { axisPlace } from './times';

/** A shaded part of the axis; null is its end. In a course spread evenly, places count the times from 0. */
export interface Period {
  from: number | null;
  to: number | null;
  label: string;
  color: string | null;
  index: number;
}

export interface TimeResult extends BaseResult, TimeData {
  /** [group][time] */
  cells: CellSummary[][];
  centre: Centre;
  /** Statistics use logarithms, so means are geometric and comparisons are ratios. */
  geometric: boolean;
  /** 'none' as well when changes were asked for but cannot be worked out. */
  change: TimeSpec['change'];
  /** Changes are drawn on a linear axis, as they can be negative. */
  scale: 'linear' | 'log';
  baseline: number;
  /** Spread the times evenly instead of true to scale. */
  even: boolean;
  /** Place of every time on the axis: the time itself, or its number when they are spread evenly. */
  places: number[];
  periods: Period[];
  /** Headings of the columns, which serve as titles. */
  valueName: string;
  timeName: string;
  groupName: string;
  analysis: TimeAnalysis;
  valueDecimals: number;
}

export function timeCompute(table: TableView, spec: TimeSpec): TimeResult {
  const issues: Issue[] = [];
  const scale = spec.change === 'none' ? spec.y.scale : 'linear';
  const own: TimeSpec = scale === spec.y.scale ? spec : { ...spec, y: { ...spec.y, scale } };
  const read = readCourse(table, own, issues);
  const data = changes(read, own, issues);
  const raw = spec.input !== 'summary';
  const geometric = raw && scale === 'log' && spec.geometric;
  const centre = !raw && NEEDS_VALUES.includes(spec.centre) ? 'meanSem' : spec.centre === 'none' && !(raw && spec.subjects) ? 'mean' : spec.centre;
  const result: TimeResult = {
    ...data, issues, centre, geometric, scale, cells: [], places: [], periods: [], change: data === read ? 'none' : spec.change, baseline: baselineOf(data, spec),
    even: spec.spacing === 'even' || !data.course.measurable || (spec.spacing === 'auto' && !data.course.numeric),
    valueName: spec.input === 'wide' ? '' : table.columns(raw ? 'value' : 'mean')[0]?.name ?? '',
    timeName: table.columns('time')[0]?.name ?? '', groupName: table.columns('group')[0]?.name || 'Group', analysis: noAnalysis(), valueDecimals: 1
  };
  const anything = data.typed ? data.typed.some((g) => g.some(Boolean)) : data.subjects.length > 0;
  if (!anything) {
    result.empty = !table.rows.length ? 'Type or paste your data in the table below, or import a file.'
      : !data.groups.length && data.allGroups.length ? 'All groups are hidden. Show one again in the settings.'
        : raw && spec.input === 'long' && !table.has('time') ? 'Choose the column with the times. If every time has a column of its own, set “I have” to “A column for each time”.'
          : 'No row has the numbers this graph needs yet. The table below marks what is missing.';
    return result;
  }
  if (spec.spacing === 'scale' && !data.course.measurable) {
    issues.push({ severity: 'info', message: 'The distances between these times are not known, so they are spaced evenly. Names such as “Week 4” or plain numbers can be drawn true to scale.' });
  }

  result.places = data.course.times.map((t, i) => (result.even ? i : t.at!));
  result.periods = periodsOf(result, spec);

  result.cells = data.groups.map((_, g) => data.course.times.map((__, t) => summariseCell(
    data.subjects.filter((s) => s.group === g && s.values[t] !== null).map((s) => s.values[t]!), data.typed?.[g]?.[t] ?? null,
    { geometric, centre, level: spec.level }
  )));
  result.analysis = analyseCourse(data, read, own, geometric, issues);
  result.valueDecimals = spec.decimals ?? valueDecimals(result.cells.flat().map((c) => c.moments?.sd ?? NaN), data.decimals);
  remark(result, spec);
  return result;
}

function periodsOf(result: TimeResult, spec: TimeSpec): Period[] {
  return spec.periods.flatMap((p, index): Period[] => {
    if (!p.from.trim() && !p.to.trim()) return [];
    const [from, to] = [p.from, p.to].map((text) => (text.trim() ? axisPlace(text, result.course, result.even) : null)) as [number | null, number | null];
    const unknown = [[p.from, from], [p.to, to]].find(([text, at]) => (text as string).trim() && at === null);
    const name = p.label.trim() ? `The shaded period “${p.label.trim()}”` : 'A shaded period';
    if (unknown) {
      result.issues.push({ severity: 'warning', message: `${name} is not drawn: “${unknown[0]}” is not a time on this axis.` });
      return [];
    }
    if (from !== null && to !== null && from > to) {
      result.issues.push({ severity: 'warning', message: `${name} is not drawn, because it ends before it starts.` });
      return [];
    }
    return [{ from, to, label: p.label.trim(), color: p.color, index }];
  });
}

/** Things a careful reader would want to be told. */
function remark(result: TimeResult, spec: TimeSpec): void {
  const { analysis, cells, groups, course } = result;
  const note = (message: string) => result.issues.push({ severity: 'info', message });
  if (analysis.paired && spec.paired === 'auto') {
    note('The same subjects appear in several groups, so groups are compared within subjects. If these are different people with the same number, change “Same subjects”.');
  }
  const { overall } = analysis;
  if (overall?.incomplete && !overall.terms.length) {
    note(`${overall.incomplete} of ${overall.incomplete + overall.used} subjects ${overall.incomplete === 1 ? 'was' : 'were'} not measured every time, and repeated-measures analysis of variance needs complete data. ${
      'Choose “Leave out incomplete subjects” in the tests, or use a mixed model in a statistics program.'}`);
  }
  const bare = cells.flatMap((row, g) => row.map((c, t) => ({ c, name: [groups[g], course.times[t]!.name].filter(Boolean).join(', ') })))
    .filter(({ c }) => c.moments && spec.input === 'summary' && (Number.isNaN(c.n) || Number.isNaN(c.moments.sd)));
  if (bare.length) {
    note(`${bare.slice(0, 4).map((b) => b.name).join('; ')}${bare.length > 4 ? ` and ${bare.length - 4} more` : ''}: N${
      spec.spread === 'ci' ? ' and both limits are' : ` and ${spec.spread.toUpperCase()} are`} needed for error bars and tests.`);
  }
}

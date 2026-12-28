import { readNumber } from '@core/data/read';
import type { BaseResult, Issue } from '@core/chart/contract';
import { distinct, nameGroups, seriesStyle } from '@core/chart/series';
import type { TableView } from '@core/data/dataset';
import { parseNumber } from '@core/data/parse';
import { type CorrelationTest, correlationTest, partialCorrelation } from '@core/stats/correlation';
import { compareLines, type LineComparison } from '@core/stats/regression';
import { type Curve, fitCurve } from './fit';
import type { ScatterSpec } from './spec';

export interface ScatterPoint {
  id: string;
  label: string;
  group: string;
  x: number;
  y: number;
  size: number | null;
}

/** Points analysed together: one group, or all of them. */
export interface PointSet {
  /** Null for all points together. */
  group: string | null;
  n: number;
  correlation: CorrelationTest | null;
  curve: Curve | null;
  /** Range of x that the points cover. */
  from: number;
  to: number;
}

export interface ScatterResult extends BaseResult {
  points: ScatterPoint[];
  groups: string[];
  /** What is drawn and written in the figure. */
  sets: PointSet[];
  /** All points together, when `sets` are the groups. */
  overall: PointSet | null;
  /** Whether the straight lines of the groups differ. */
  comparison: LineComparison | null;
  partial: { test: CorrelationTest; names: string[] } | null;
  /** Correlation and lines are worked out on the logarithms where the axis is logarithmic. */
  logX: boolean;
  logY: boolean;
  names: { x: string; y: string; size: string };
  weighted: boolean;
  refX: number[];
  refY: number[];
}

/** Numbers typed with spaces or semicolons between them. */
export const readList = (value: string): number[] =>
  value.split(/[;\s]+|,\s+/).filter(Boolean).map((v) => parseNumber(v).value).filter((v) => v !== null);

/** To the scale of the analysis and back. */
export const forward = (log: boolean) => (log ? Math.log10 : (v: number) => v);
export const backward = (log: boolean) => (log ? (v: number) => 10 ** v : (v: number) => v);

export function scatterCompute(table: TableView, spec: ScatterSpec): ScatterResult {
  const issues: Issue[] = [];
  const name = (role: string, fallback: string) => table.columns(role)[0]?.name.trim() || fallback;
  const logX = spec.x.scale === 'log';
  const logY = (spec.equal ? spec.x : spec.y).scale === 'log';
  const bySize = table.has('size') && table.rows.some((row) => row.text('size'));

  const points: ScatterPoint[] = [];
  const left = { missing: 0, log: 0, size: 0 };
  const names = nameGroups(table.rows.map((row) => row.text('group')));
  for (const [i, row] of table.rows.entries()) {
    const read = (role: string) => {
      const cell = readNumber(row, role);
      if (cell.problem) issues.push({ severity: 'warning', message: `Row ${row.index + 1}: ${cell.problem}`, rowId: row.id, role });
      return cell.value;
    };
    const [x, y] = [read('x'), read('y')];
    if (x === null || y === null) {
      left.missing += 1;
      continue;
    }
    const size = bySize ? read('size') : null;
    if ((logX && x <= 0) || (logY && y <= 0)) left.log += 1;
    else if (bySize && !(size !== null && size > 0)) left.size += 1;
    else points.push({ id: row.id, label: row.text('label'), group: names[i]!, x, y, size });
  }
  const rows = (count: number) => `${count} ${count === 1 ? 'row is' : 'rows are'} left out because`;
  if (points.length && left.missing) issues.push({ severity: 'info', message: `${rows(left.missing)} x or y is missing.` });
  if (left.log) issues.push({ severity: 'warning', message: `${rows(left.log)} a logarithmic axis cannot show values of 0 or below.` });
  if (left.size) issues.push({ severity: 'warning', message: `${rows(left.size)} the size is missing or not above 0.` });

  const groups = distinct(points.map((p) => p.group));
  const visible = points.filter((p) => groups.length < 2 || !seriesStyle(spec.groups, p.group).hidden);
  const result: ScatterResult = {
    issues, points: visible, groups, sets: [], overall: null, comparison: null, partial: null, logX, logY,
    names: { x: name('x', 'X'), y: name('y', 'Y'), size: bySize ? name('size', 'Size') : '' },
    weighted: spec.weighted && bySize && ['linear', 'quadratic', 'cubic'].includes(spec.fit), refX: readList(spec.refX), refY: readList(spec.refY)
  };
  if (!visible.length) {
    result.empty = points.length ? 'Every group is hidden. Show at least one.'
      : left.log ? 'A logarithmic axis cannot show values of 0 or below. Choose a linear scale for this axis.'
        : table.rows.length ? 'No row has both an x and a y value yet.' : 'Type or paste one point per row in the table below: x, y and, if you like, a group.';
    return result;
  }

  const [fx, fy] = [forward(logX), forward(logY)];
  const analyse = (group: string | null): PointSet => {
    const own = group === null ? visible : visible.filter((p) => p.group === group);
    const x = own.map((p) => fx(p.x));
    const y = own.map((p) => fy(p.y));
    return {
      group, n: own.length, from: x.reduce((a, b) => Math.min(a, b), Infinity), to: x.reduce((a, b) => Math.max(a, b), -Infinity),
      correlation: spec.correlation === 'none' ? null : correlationTest(x, y, spec.correlation, spec.level),
      curve: spec.fit === 'none' ? null : fitCurve(x, y, result.weighted ? own.map((p) => p.size!) : undefined, spec.fit, spec)
    };
  };
  const shown = distinct(visible.map((p) => p.group));
  if (shown.length > 1 && spec.perGroup) {
    result.sets = shown.map(analyse);
    result.overall = analyse(null);
    if (spec.fit === 'linear') {
      result.comparison = compareLines(shown.map((g) => {
        const own = visible.filter((p) => p.group === g);
        return { x: own.map((p) => fx(p.x)), y: own.map((p) => fy(p.y)), ...(result.weighted ? { weights: own.map((p) => p.size!) } : {}) };
      }));
    }
  } else result.sets = [analyse(null)];
  if (shown.length > 1 && spec.correlation !== 'none') {
    const slope = (own: readonly ScatterPoint[]) => (own.length < 3 ? 0 : Math.sign(correlationTest(own.map((p) => fx(p.x)), own.map((p) => fy(p.y)), 'pearson', spec.level)?.r ?? 0));
    const together = slope(visible);
    if (together && shown.every((g) => slope(visible.filter((p) => p.group === g)) === -together)) {
      issues.push({ severity: 'warning', message: 'Within every group the relation runs the other way than in all points together. Report the groups separately.' });
    }
  }

  if (spec.fit !== 'none') {
    const without = result.sets.filter((s) => !s.curve);
    if (without.length === result.sets.length) issues.push({ severity: 'info', message: 'This line needs more points at different x values.' });
    else if (without.length) issues.push({ severity: 'info', message: `No line for ${without.map((s) => s.group).join(', ')}: too few points at different x values.` });
  }

  const covariates = table.columns('covariate').map((c) => c.name);
  if (covariates.length) {
    const byId = new Map(table.rows.map((row) => [row.id, row]));
    const full = visible.flatMap((p) => {
      const values = covariates.map((_, i) => readNumber(byId.get(p.id)!, 'covariate', { nth: i }).value);
      return values.includes(null) ? [] : [{ x: fx(p.x), y: fy(p.y), values: values as number[] }];
    });
    const test = partialCorrelation(full.map((p) => p.x), full.map((p) => p.y), covariates.map((_, i) => full.map((p) => p.values[i]!)), spec.level);
    if (test) result.partial = { test, names: covariates };
    else issues.push({ severity: 'info', message: 'A partial correlation needs more rows with every column to adjust for filled in.' });
  }
  return result;
}

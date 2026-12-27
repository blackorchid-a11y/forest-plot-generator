import type { BaseResult, Issue } from '@core/chart/contract';
import type { TableView } from '@core/data/dataset';
import { type Moments, momentsOf } from '@core/stats/compare';
import { kernelDensity, ruleOfThumb, sheatherJones } from '@core/stats/density';
import { shapiroWilk } from '@core/stats/shapiro';
import { ascending, type Interval, meanInterval, quantile } from '@core/stats/summary';
import { type Analysis, analyse, noAnalysis } from './analysis';
import { type Cell, type GroupsData, readGroups } from './data';
import { findPairs, type Pairing } from './pairing';
import type { Centre, Display, GroupsSpec } from './spec';

export interface Box {
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
  outliers: number[];
}

export interface Violin {
  at: number[];
  density: number[];
  bandwidth: number;
}

export interface CellResult extends Cell {
  n: number;
  /** On the scale of the values; null when nothing is known. */
  moments: Moments | null;
  interval: Interval | null;
  /** Geometric mean, geometric SD (a factor) and interval. */
  geometric: { mean: number; sd: number; low: number; high: number } | null;
  /** Smallest, quartiles and largest. */
  five: readonly [number, number, number, number, number] | null;
  /** What the figure shows: a centre and, unless there is no spread, error bars. */
  shown: { value: number; low: number | null; high: number | null } | null;
  box: Box | null;
  violin: Violin | null;
  normality: { w: number; p: number } | null;
}

export interface GroupsResult extends BaseResult, Omit<GroupsData, 'cells'> {
  cells: CellResult[];
  clustered: boolean;
  /** Heading of the column with the values, which serves as the title of the axis. */
  valueName: string;
  /** What the two factors are called: the headings of their columns. */
  factors: { groups: string; subgroups: string };
  /** What is drawn, which can be simpler than what was asked for. */
  display: Display;
  centre: Centre;
  /** Statistics use logarithms, so means are geometric and comparisons are ratios. */
  geometric: boolean;
  pairing: Pairing;
  analysis: Analysis;
  /** Decimals for values, and for the spread of values. */
  valueDecimals: number;
}

const NAMES: Record<Display, string> = {
  bar: 'A bar chart', box: 'A box plot', violin: 'A violin plot', dots: 'A dot plot', mean: 'A plot of means', lines: 'A before-and-after plot'
};
/** Centres that need the individual values. */
const NEEDS_VALUES: Centre[] = ['medianIqr', 'medianRange', 'median'];

export function groupsCompute(table: TableView, spec: GroupsSpec): GroupsResult {
  const issues: Issue[] = [];
  const data = readGroups(table, spec, issues);
  const raw = spec.input !== 'summary';
  const geometric = raw && spec.y.scale === 'log' && spec.geometric;
  let { display, centre } = spec;
  if (!raw && ['box', 'violin', 'dots', 'lines'].includes(display)) {
    issues.push({ severity: 'warning', message: `${NAMES[display]} needs the individual values, so means are shown instead.` });
    display = display === 'dots' || display === 'lines' ? 'mean' : 'bar';
  }
  if (!raw && NEEDS_VALUES.includes(centre)) centre = 'meanSd';
  if ((display === 'bar' || display === 'mean') && centre === 'none') centre = 'mean';

  const result: GroupsResult = {
    ...data, issues, display, centre, geometric, clustered: table.has('subgroup'),
    valueName: spec.input === 'wide' ? '' : table.columns(raw ? 'value' : 'mean')[0]?.name ?? '',
    factors: { groups: table.columns('group')[0]?.name || 'Group', subgroups: table.columns('subgroup')[0]?.name || 'Subgroup' }, cells: [], pairing: { groups: false, subgroups: false, subjects: [] },
    analysis: noAnalysis(), valueDecimals: 1
  };
  if (!data.cells.some((c) => c.values.length || c.typed)) {
    const nothing = !table.rows.length;
    result.empty = nothing ? 'Type or paste your data in the table below, or import a file.'
      : !table.has('group') && spec.input !== 'wide' ? 'Choose the column that holds the groups. If every group has a column of its own, set “I have” to “A column for each group”.'
        : 'No row has the numbers this graph needs yet. The table below marks what is missing.';
    return result;
  }

  result.pairing = findPairs(data, spec, issues);
  if (display === 'lines' && !result.pairing.groups && !result.pairing.subgroups) result.display = 'dots';
  result.cells = data.cells.map((cell) => summarise(cell, spec, result));
  result.analysis = analyse(data, result.pairing, spec, geometric, issues);
  result.valueDecimals = spec.decimals ?? valueDecimals(result);
  remark(result, spec);
  return result;
}

function summarise(cell: Cell, spec: GroupsSpec, { geometric, display, centre }: GroupsResult): CellResult {
  const values = cell.values.map((v) => v.value);
  const out: CellResult = {
    ...cell, n: cell.typed ? cell.typed.n : values.length, moments: cell.typed, interval: null, geometric: null, five: null, shown: null, box: null,
    violin: null, normality: null
  };
  if (values.length) out.moments = momentsOf(values);
  const m = out.moments;
  if (!m) return out;
  if (m.n > 1 && m.sd >= 0) out.interval = meanInterval(m.mean, m.sd, m.n, spec.level);

  const log = spec.y.scale === 'log';
  const f = log ? Math.log : (v: number) => v;
  const back = log ? Math.exp : (v: number) => v;
  let sorted: number[] = [];
  if (values.length) {
    sorted = ascending(values.map(f));
    const logs = geometric ? momentsOf(sorted) : null;
    if (logs) {
      const { low, high } = meanInterval(logs.mean, logs.sd, logs.n, spec.level);
      out.geometric = { mean: Math.exp(logs.mean), sd: Math.exp(logs.sd), low: Math.exp(low), high: Math.exp(high) };
    }
    out.five = [0, 0.25, 0.5, 0.75, 1].map((p) => quantile(values, p)) as unknown as CellResult['five'];
    out.normality = shapiroWilk(geometric ? sorted : values);
  }
  out.shown = centreOf(out, centre);
  // Quartiles and curves are worked out on the scale of the axis, so that they look right on it.
  if (display === 'box' || (display === 'violin' && spec.inner !== 'none')) out.box = boxOf(sorted, spec.whiskers, back);
  if (display === 'violin') out.violin = violinOf(sorted, spec, back);
  return out;
}

function centreOf(cell: CellResult, centre: Centre): CellResult['shown'] {
  const { moments: m, geometric: g, five, interval } = cell;
  if (!m || centre === 'none') return null;
  if (centre === 'median' || centre === 'medianIqr' || centre === 'medianRange') {
    if (!five) return null;
    const [low, high] = centre === 'median' ? [null, null] : centre === 'medianIqr' ? [five[1], five[3]] : [five[0], five[4]];
    return { value: five[2], low, high };
  }
  const value = g ? g.mean : m.mean;
  if (centre === 'mean' || !(m.n > 1 || m.sd >= 0) || Number.isNaN(m.sd)) return { value, low: null, high: null };
  if (centre === 'meanCi') return { value, low: g ? g.low : interval?.low ?? null, high: g ? g.high : interval?.high ?? null };
  const by = centre === 'meanSem' ? 1 / Math.sqrt(m.n) : 1;
  if (Number.isNaN(by)) return { value, low: null, high: null };
  return g ? { value, low: g.mean / g.sd ** by, high: g.mean * g.sd ** by } : { value, low: m.mean - m.sd * by, high: m.mean + m.sd * by };
}

function boxOf(sorted: readonly number[], whiskers: GroupsSpec['whiskers'], back: (v: number) => number): Box | null {
  if (!sorted.length) return null;
  const [q1, median, q3] = [0.25, 0.5, 0.75].map((p) => quantile(sorted, p)) as [number, number, number];
  let low = sorted[0]!;
  let high = sorted.at(-1)!;
  if (whiskers === 'p5') [low, high] = [quantile(sorted, 0.05), quantile(sorted, 0.95)];
  if (whiskers === 'tukey') {
    const reach = 1.5 * (q3 - q1) * (1 + 1e-12);
    low = sorted.find((v) => v >= q1 - reach)!;
    high = sorted.findLast((v) => v <= q3 + reach)!;
    // With interpolated quartiles the last value within reach can lie inside the box.
    low = Math.min(low, q1);
    high = Math.max(high, q3);
  }
  return { low: back(low), q1: back(q1), median: back(median), q3: back(q3), high: back(high), outliers: sorted.filter((v) => v < low || v > high).map(back) };
}

const GRID = 128;

function violinOf(sorted: readonly number[], spec: GroupsSpec, back: (v: number) => number): Violin | null {
  if (sorted.length < 3 || sorted[0] === sorted.at(-1)) return null;
  const rule = (spec.bandwidth === 'sj' ? sheatherJones(sorted) : null) ?? ruleOfThumb(sorted);
  const bandwidth = rule * spec.smoothing;
  const beyond = spec.trim ? 0 : bandwidth * 3;
  const from = sorted[0]! - beyond;
  const to = sorted.at(-1)! + beyond;
  const at = Array.from({ length: GRID }, (_, i) => from + ((to - from) * i) / (GRID - 1));
  return { at: at.map(back), density: kernelDensity(sorted, bandwidth, at), bandwidth };
}

/** One decimal more than was typed, but no more than three figures of the spread. */
function valueDecimals(result: GroupsResult): number {
  const spreads = result.cells.map((c) => c.moments?.sd ?? NaN).filter((v) => v > 0);
  const useful = spreads.length ? 2 - Math.floor(Math.log10(Math.min(...spreads))) : 2;
  return Math.max(0, Math.min(6, useful, result.decimals + 1));
}

/** Things a careful reader would want to be told. */
function remark(result: GroupsResult, spec: GroupsSpec): void {
  const name = (c: Cell) => [c.group, c.subgroup].filter(Boolean).join(', ');
  const note = (severity: Issue['severity'], message: string) => result.issues.push({ severity, message });
  const single = result.cells.filter((c) => c.n === 1);
  if (single.length) {
    note('info', `${single.map(name).join('; ')}: a single value has no spread, so there are no error bars${result.cells.length > 1 ? ' and it says little in a comparison' : ''}.`);
  }
  const bare = result.cells.filter((c) => c.typed && (Number.isNaN(c.typed.n) || Number.isNaN(c.typed.sd)));
  if (bare.length) note('info', `${bare.map(name).join('; ')}: N${spec.spread === 'ci' ? ' and both limits are' : ` and ${spec.spread.toUpperCase()} are`} needed for error bars and tests.`);
  if (result.display === 'violin') {
    const few = result.cells.filter((c) => c.n > 0 && !c.violin);
    if (few.length) note('info', `${few.map(name).join('; ')}: too few different values for a violin, so the values are shown as dots.`);
  }
  const dropped = result.analysis.complete?.dropped ?? 0;
  if (dropped) note('info', `${dropped} ${dropped === 1 ? 'subject was' : 'subjects were'} not measured every time and ${dropped === 1 ? 'is' : 'are'} left out of the paired tests.`);
}

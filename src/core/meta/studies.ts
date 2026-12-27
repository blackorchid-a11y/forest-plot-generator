import type { RowView } from '../data/dataset';
import { typedDecimals } from '../data/parse';
import { readNumber } from '../data/read';
import { normalQuantile, normalTwoSided } from '../stats/distributions';
import {
  type Effect, effectFromCounts, effectFromInterval, effectFromMeans, isRatio, type PoolingMethod, type TwoByTwo, type TwoMeans
} from '../stats/meta';

// Reading studies from the data table: forest and funnel plots share the kinds
// of input, the effect measures and what they are called.

export const STUDY_INPUTS = ['estimates', 'se', 'counts', 'means'] as const;
export type StudyInput = (typeof STUDY_INPUTS)[number];

export const MEASURES = ['OR', 'RR', 'HR', 'IRR', 'RD', 'PETO', 'MD', 'SMD', 'BETA', 'CUSTOM_RATIO', 'CUSTOM_DIFF'] as const;
export type Measure = (typeof MEASURES)[number];

export const METHODS = ['reml', 'dl', 'pm', 'fixed', 'mh', 'peto'] as const satisfies readonly PoolingMethod[];

export const isRatioMeasure = (measure: Measure): boolean =>
  measure === 'CUSTOM_RATIO' || (measure !== 'BETA' && measure !== 'CUSTOM_DIFF' && isRatio(measure));

export const MEASURE_NAMES: Record<Measure, { short: string; long: string }> = {
  OR: { short: 'OR', long: 'Odds ratio' },
  RR: { short: 'RR', long: 'Risk ratio' },
  HR: { short: 'HR', long: 'Hazard ratio' },
  IRR: { short: 'IRR', long: 'Incidence rate ratio' },
  RD: { short: 'RD', long: 'Risk difference' },
  PETO: { short: 'Peto OR', long: 'Peto odds ratio' },
  MD: { short: 'MD', long: 'Mean difference' },
  SMD: { short: 'SMD', long: 'Standardised mean difference' },
  BETA: { short: '*β*', long: 'Regression coefficient' },
  CUSTOM_RATIO: { short: 'Ratio', long: 'Ratio' },
  CUSTOM_DIFF: { short: 'Difference', long: 'Difference' }
};

const FOR_ESTIMATES: Measure[] = ['OR', 'RR', 'HR', 'IRR', 'RD', 'MD', 'SMD', 'BETA', 'CUSTOM_RATIO', 'CUSTOM_DIFF'];
/** Measures that make sense for each kind of input. */
export const MEASURES_FOR: Record<StudyInput, Measure[]> = {
  estimates: FOR_ESTIMATES, se: FOR_ESTIMATES, counts: ['OR', 'RR', 'RD', 'PETO'], means: ['MD', 'SMD']
};

interface Named {
  measure: Measure;
  measureLabel: string;
}
export const measureShort = (spec: Named): string => spec.measureLabel.trim() || MEASURE_NAMES[spec.measure].short;
export const measureLong = (spec: Named): string => spec.measureLabel.trim() || MEASURE_NAMES[spec.measure].long;

/** An estimate on the scale it is shown on (ratios not logged). */
export interface EstimateInterval {
  value: number;
  low: number;
  high: number;
}

export interface StudyNumbers {
  /** Null when the row's numbers cannot be used. */
  interval: EstimateInterval | null;
  effect: Effect | null;
  /** The group that the others are compared with, typed as "1 (reference)". */
  reference: boolean;
  p: number | null;
  pBound: '<' | '>' | null;
  /** Participants. */
  n: number | null;
  counts: TwoByTwo | null;
  means: TwoMeans | null;
}

export interface StudyOptions {
  input: StudyInput;
  measure: Measure;
  level: number;
  /** Level of the intervals in the table, when it is not the same. */
  typedLevel?: number;
  /** With standard errors: ratios are typed as their logarithms. */
  logged?: boolean;
}

export const zFor = (level: number): number => normalQuantile((1 + level) / 2);

/** "1.00 (ref)", "Reference", or the value of no effect without an interval. */
function isReference(row: RowView, ratio: boolean): boolean {
  const text = row.text('estimate');
  if (row.text('low') || row.text('high')) return /^\D*ref/i.test(row.text('low') || row.text('high')) && /^\s*[01]?([.,]0+)?\s*$/.test(text);
  if (/^\s*[01]?([.,·]0+)?\s*[([]?\s*ref(erence|\.)?(\s*(group|category))?\s*[)\]]?\s*$/i.test(text)) return true;
  return row.number('estimate').value === (ratio ? 1 : 0);
}

/** Whether an interval is so uneven around its estimate that a digit is probably wrong. Rounding is allowed for. */
function lopsided(row: RowView, { value, low, high }: EstimateInterval, ratio: boolean): boolean {
  const f = ratio ? Math.log : (x: number) => x;
  const slack = (role: string) => 0.5 * 10 ** -typedDecimals(row.text(role));
  const side = (a: number, b: number, more: number, limit = 0) => Math.max(limit, f(Math.max(b + more, Number.MIN_VALUE)) - f(Math.max(a - more, Number.MIN_VALUE)));
  const error = Math.max(slack('estimate'), slack('low'), slack('high'));
  const [below, above] = [f(value) - f(low), f(high) - f(value)];
  if (below > above * 2.5) return side(low, value, -error) > side(value, high, error) * 2;
  return above > below * 2.5 && side(value, high, -error) > side(low, value, error) * 2;
}

/** Reads one row. What cannot be used is reported through `complain` and left null. */
export function readStudy(
  row: RowView, { input, measure, level, typedLevel = level, logged = false }: StudyOptions, complain: (message: string, role?: string) => void
): StudyNumbers {
  const ratio = isRatioMeasure(measure);
  const out: StudyNumbers = { interval: null, effect: null, reference: false, p: null, pBound: null, n: null, counts: null, means: null };
  const read = (role: string): number | null => {
    const cell = readNumber(row, role, { count: /^[en][12]?$/.test(role) });
    if (cell.problem) complain(cell.problem, role);
    return cell.value;
  };

  if (input === 'counts') {
    const [e1, n1, e2, n2] = ['e1', 'n1', 'e2', 'n2'].map(read);
    if (e1 === null || n1 === null || e2 === null || n2 === null) {
      if ([e1, n1, e2, n2].some((v) => v !== null)) complain('needs events and totals for both groups.');
      return out;
    }
    const counts = { e1: e1!, n1: n1!, e2: e2!, n2: n2! };
    if (counts.e1 > counts.n1 || counts.e2 > counts.n2) {
      complain('has more events than participants.', counts.e1 > counts.n1 ? 'e1' : 'e2');
      return out;
    }
    if (Object.values(counts).some((v) => v < 0 || !Number.isInteger(v)) || counts.n1 === 0 || counts.n2 === 0) {
      complain('needs whole numbers, with totals above 0.');
      return out;
    }
    out.counts = counts;
    out.n = counts.n1 + counts.n2;
    out.effect = effectFromCounts(counts, measure as 'OR' | 'RR' | 'RD' | 'PETO');
    if (!out.effect) complain(`has ${counts.e1 + counts.e2 === 0 ? 'no events in either group' : 'events in everybody'}, so it gives no estimate and does not count in a pooled result.`);
  } else if (input === 'means') {
    const values = ['m1', 'sd1', 'n1', 'm2', 'sd2', 'n2'].map(read);
    if (values.some((v) => v === null)) {
      if (values.some((v) => v !== null)) complain('needs mean, SD and N for both groups.');
      return out;
    }
    const [m1, sd1, n1, m2, sd2, n2] = values as [number, number, number, number, number, number];
    out.means = { m1, sd1, n1, m2, sd2, n2 };
    out.n = n1 + n2;
    out.effect = effectFromMeans(out.means, measure as 'MD' | 'SMD');
    if (!out.effect) complain('needs at least 2 participants per group and an SD above 0.');
  } else if (input === 'se') {
    const [value, se] = [read('estimate'), read('se')];
    out.n = read('n');
    if (value === null || se === null) {
      if (value !== null || se !== null) complain('needs an estimate and its standard error.');
      return out;
    }
    if (se <= 0) {
      complain('a standard error has to be above 0.', 'se');
      return out;
    }
    if (ratio && !logged && value <= 0) {
      complain('a ratio has to be above 0.', 'estimate');
      return out;
    }
    out.effect = { y: ratio && !logged ? Math.log(value) : value, v: se * se };
  } else {
    out.n = read('n');
    if (isReference(row, ratio)) {
      out.reference = true;
      return out;
    }
    const [value, low, high] = [read('estimate'), read('low'), read('high')];
    const p = row.number('p');
    if (p.bad) complain(`P value “${row.text('p')}” is not a number.`, 'p');
    out.p = p.value;
    out.pBound = p.bound;
    if (value === null || low === null || high === null) {
      if (value !== null || low !== null || high !== null) complain('needs an estimate and both ends of the interval.');
      return out;
    }
    if (ratio && (value <= 0 || low <= 0 || high <= 0)) {
      complain('a ratio and its interval have to be above 0.');
      return out;
    }
    if (low > high || value < low || value > high) {
      complain('the estimate has to lie between the lower and upper limit.');
      return out;
    }
    out.effect = effectFromInterval(value, low, high, ratio, typedLevel);
    const at = (v: number) => (ratio ? Math.exp(v) : v);
    const half = out.effect ? zFor(level) * Math.sqrt(out.effect.v) : NaN;
    // As typed, unless another level is to be shown.
    out.interval = typedLevel === level || !out.effect ? { value, low, high } : { value, low: at(out.effect.y - half), high: at(out.effect.y + half) };
    if (lopsided(row, { value, low, high }, ratio)) complain(`the estimate ${row.text('estimate')} is far from the middle of its interval, ${row.text('low')} to ${row.text('high')}. Check for a typing error.`);
    if (out.p === null && out.effect) out.p = normalTwoSided(out.effect.y / Math.sqrt(out.effect.v));
    return out;
  }
  if (out.effect) {
    // Intervals from raw data use the same level as the rest of the figure.
    const { y, v } = out.effect;
    const f = ratio ? Math.exp : (x: number) => x;
    const half = zFor(level) * Math.sqrt(v);
    out.interval = { value: f(y), low: f(y - half), high: f(y + half) };
    out.p = normalTwoSided(y / Math.sqrt(v));
  }
  return out;
}

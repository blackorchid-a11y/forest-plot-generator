import { type Moments, momentsOf } from '@core/stats/compare';
import { ascending, type Interval, meanInterval, quantile } from '@core/stats/summary';

// The middle of a group and the spread around it, as graphs of means and
// medians show them, from single values or from a published mean and SD.

/** What is shown for a group: its centre and the error bars around it. */
export const CENTRES = ['meanSd', 'meanSem', 'meanCi', 'mean', 'medianIqr', 'medianRange', 'median', 'none'] as const;
export type Centre = (typeof CENTRES)[number];
/** Centres that need the individual values. */
export const NEEDS_VALUES: readonly Centre[] = ['medianIqr', 'medianRange', 'median'];

/** For a figure legend; # stands for the confidence level. */
const CENTRE_TEXT: Record<Centre, string> = {
  meanSd: 'mean and standard deviation', meanSem: 'mean and standard error', meanCi: 'mean and # confidence interval', mean: 'mean',
  medianIqr: 'median and interquartile range', medianRange: 'median and range', median: 'median', none: ''
};
export const centreText = (centre: Centre, geometric: boolean, level: number): string =>
  CENTRE_TEXT[centre].replace('#', `${Math.round(level * 100)}%`).replace(/^mean/, geometric ? 'geometric mean' : 'mean');

export interface CellSummary {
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
}

export function summariseCell(
  values: readonly number[], typed: Moments | null, { geometric, centre, level }: { geometric: boolean; centre: Centre; level: number }
): CellSummary {
  const m = typed ?? (values.length ? momentsOf(values) : null);
  const out: CellSummary = { n: typed ? typed.n : values.length, moments: m, interval: null, geometric: null, five: null, shown: null };
  if (!m) return out;
  if (m.n > 1 && m.sd >= 0) out.interval = meanInterval(m.mean, m.sd, m.n, level);
  if (values.length) {
    if (geometric) {
      const logs = momentsOf(values.map(Math.log));
      const { low, high } = meanInterval(logs.mean, logs.sd, logs.n, level);
      out.geometric = { mean: Math.exp(logs.mean), sd: Math.exp(logs.sd), low: Math.exp(low), high: Math.exp(high) };
    }
    const sorted = ascending(values);
    out.five = [sorted[0]!, quantile(sorted, 0.25), quantile(sorted, 0.5), quantile(sorted, 0.75), sorted.at(-1)!];
  }
  out.shown = centreOf(out, centre);
  return out;
}

function centreOf({ moments: m, geometric: g, five, interval }: CellSummary, centre: Centre): CellSummary['shown'] {
  if (!m || centre === 'none') return null;
  if (centre === 'median' || centre === 'medianIqr' || centre === 'medianRange') {
    if (!five) return null;
    const [low, high] = centre === 'median' ? [null, null] : centre === 'medianIqr' ? [five[1], five[3]] : [five[0], five[4]];
    return { value: five[2], low, high };
  }
  const value = g ? g.mean : m.mean;
  const by = centre === 'meanSem' ? 1 / Math.sqrt(m.n) : 1;
  if (centre === 'mean' || Number.isNaN(m.sd) || Number.isNaN(by)) return { value, low: null, high: null };
  if (centre === 'meanCi') return { value, low: g ? g.low : interval?.low ?? null, high: g ? g.high : interval?.high ?? null };
  return g ? { value, low: g.mean / g.sd ** by, high: g.mean * g.sd ** by } : { value, low: m.mean - m.sd * by, high: m.mean + m.sd * by };
}

/** Decimals for values: one more than was typed, but no more than three figures of the spread. */
export function valueDecimals(spreads: readonly number[], typed: number): number {
  const known = spreads.filter((v) => v > 0);
  const useful = known.length ? 2 - Math.floor(Math.log10(Math.min(...known))) : 2;
  return Math.max(0, Math.min(6, useful, typed + 1));
}

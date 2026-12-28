import { normalQuantile } from './distributions';
import { exactInterval, wilson } from './proportion';
import type { Interval } from './summary';

// How well a test with a yes/no result finds a disease, from the four counts
// of its 2 × 2 table.

export interface TestCounts {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

/** NaN limits mean that the interval is not defined, as with an empty cell. */
export interface Measured extends Interval {
  value: number;
}

export interface Accuracy {
  sensitivity: Measured;
  specificity: Measured;
  /** Predictive values as in these patients, or at the prevalence given. */
  ppv: Measured;
  npv: Measured;
  accuracy: Measured;
  lrPositive: Measured;
  lrNegative: Measured;
  oddsRatio: Measured;
  youden: number;
}

export interface AccuracyOptions {
  level: number;
  interval: 'wilson' | 'exact';
  /** Share of patients with the disease where the test will be used. */
  prevalence?: number | null;
}

export function testAccuracy({ tp, fp, fn, tn }: TestCounts, { level, interval, prevalence = null }: AccuracyOptions): Accuracy {
  const z = normalQuantile((1 + level) / 2);
  const share = (x: number, n: number): Measured => ({ value: n > 0 ? x / n : NaN, ...(interval === 'wilson' ? wilson : exactInterval)(x, n, level) });
  // Ratios have a symmetrical interval on the log scale, unless a count is 0.
  const ratio = (value: number, variance: number): Measured => {
    const factor = Math.exp(z * Math.sqrt(variance));
    return Number.isFinite(variance) && variance >= 0 ? { value, low: value / factor, high: value * factor } : { value, low: NaN, high: NaN };
  };
  const cases = tp + fn;
  const controls = fp + tn;
  const sensitivity = share(tp, cases);
  const specificity = share(tn, controls);
  const lrPositive = ratio(sensitivity.value / (fp / controls), 1 / tp - 1 / cases + 1 / fp - 1 / controls);
  const lrNegative = ratio((fn / cases) / specificity.value, 1 / fn - 1 / cases + 1 / tn - 1 / controls);
  // Bayes' theorem on the odds. Carrying the limits of the likelihood ratios
  // over gives the logit interval of Mercaldo, Lau and Zhou (2007).
  const after = (odds: number, lr: Measured, positive: boolean): Measured => {
    const chance = (x: number) => (positive ? (x === Infinity ? 1 : (x * odds) / (1 + x * odds)) : 1 / (1 + x * odds));
    const [a, b] = [chance(lr.low), chance(lr.high)];
    return { value: chance(lr.value), low: positive ? a : b, high: positive ? b : a };
  };
  const typed = prevalence !== null && prevalence > 0 && prevalence < 1;
  const odds = typed ? prevalence / (1 - prevalence) : NaN;
  return {
    sensitivity, specificity, lrPositive, lrNegative,
    ppv: typed ? after(odds, lrPositive, true) : share(tp, tp + fp),
    npv: typed ? after(odds, lrNegative, false) : share(tn, tn + fn),
    accuracy: share(tp + tn, cases + controls),
    oddsRatio: ratio((tp * tn) / (fp * fn), 1 / tp + 1 / fp + 1 / fn + 1 / tn),
    youden: sensitivity.value + specificity.value - 1
  };
}

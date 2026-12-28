import type { Estimate, LimitOptions, Limits } from './agreement';
import { chiSquareQuantile, normalQuantile } from './distributions';
import { deviance, mean, meanInterval, sum, variance } from './summary';

// Limits of agreement when each subject was measured several times (Bland and
// Altman, J Biopharm Stat 2007;17:571-582). Treating the measurements as if
// they came from different people would make the limits too narrow.
// Intervals are those of Zou, Stat Methods Med Res 2013;22:630-642.

/** Variation of repeated measurements within subjects. */
export interface Within {
  variance: number;
  df: number;
}

export function withinSubjects(groups: readonly (readonly number[])[]): Within {
  const df = sum(groups.map((g) => g.length - 1));
  return { variance: df > 0 ? sum(groups.map(deviance)) / df : NaN, df };
}

export interface RepeatedLimits extends Limits {
  subjects: number;
  measurements: number;
}

/** One independent part of the variance of a difference. */
interface Part {
  weight: number;
  variance: number;
  df: number;
}

function assemble(bias: Estimate, biasSe: number, all: readonly Part[], { coverage, level }: LimitOptions): Limits {
  const parts = all.filter((p) => p.weight > 0 && p.df > 0);
  const total = sum(parts.map((p) => p.weight * p.variance));
  const tail = (1 - level) / 2;
  const reach = (p: number) => Math.sqrt(sum(parts.map((q) => (q.weight * q.variance * (1 - q.df / chiSquareQuantile(p, q.df))) ** 2)));
  const s = Math.sqrt(total);
  const sLow = Math.sqrt(Math.max(0, total - reach(1 - tail)));
  const sHigh = Math.sqrt(total + reach(tail));
  const z = normalQuantile((1 + coverage) / 2);
  const slack = normalQuantile(1 - tail) * biasSe;
  const near = Math.hypot(slack, z * (s - sLow));
  const far = Math.hypot(slack, z * (sHigh - s));
  return {
    bias, sd: s,
    lower: { value: bias.value - z * s, low: bias.value - z * s - far, high: bias.value - z * s + near },
    upper: { value: bias.value + z * s, low: bias.value + z * s - near, high: bias.value + z * s + far }
  };
}

const biasOf = (means: readonly number[], level: number): { bias: Estimate; se: number } => {
  const value = mean(means);
  const spread = Math.sqrt(variance(means));
  return { bias: { value, ...meanInterval(value, spread, means.length, level) }, se: spread / Math.sqrt(means.length) };
};

export interface VaryingLimits extends RepeatedLimits {
  /** Variance of the differences within and between subjects. */
  within: number;
  between: number;
}

/**
 * The true value changes between measurements, and the two methods were used
 * at the same moments: every pair gives a difference. `differences` holds those
 * of each subject. The bias is the mean of the subjects' means, so that nobody
 * counts more for having been measured more often.
 */
export function varyingLimits(differences: readonly (readonly number[])[], options: LimitOptions): VaryingLimits | null {
  const n = differences.length;
  const sizes = differences.map((g) => g.length);
  const total = sum(sizes);
  if (n < 2 || total === n) return null;
  const { bias, se } = biasOf(differences.map((g) => mean(g)), options.level);
  const grand = sum(differences.map(sum)) / total;
  const msb = sum(differences.map((g) => g.length * (mean(g) - grand) ** 2)) / (n - 1);
  const within = withinSubjects(differences);
  const size = (total ** 2 - sum(sizes.map((m) => m * m))) / ((n - 1) * total);
  return {
    // The sum of both variances, left as it is when the one between subjects comes out below 0.
    ...assemble(bias, se, [{ weight: 1 / size, variance: msb, df: n - 1 }, { weight: 1 - 1 / size, ...within }], options),
    within: within.variance, between: Math.max(0, (msb - within.variance) / size), subjects: n, measurements: total
  };
}

export interface ConstantLimits extends RepeatedLimits {
  sdOfMeans: number;
  withinA: Within;
  withinB: Within;
}

/**
 * The true value stays the same while each method measures it several times, not
 * necessarily in pairs. The limits are for one measurement by each method.
 */
export function constantLimits(a: readonly (readonly number[])[], b: readonly (readonly number[])[], options: LimitOptions): ConstantLimits | null {
  const n = a.length;
  const measurements = sum([...a, ...b].map((g) => g.length));
  if (n < 2 || measurements === 2 * n) return null;
  const means = a.map((g, i) => mean(g) - mean(b[i]!));
  const { bias, se } = biasOf(means, options.level);
  const [withinA, withinB] = [withinSubjects(a), withinSubjects(b)];
  const lost = (groups: readonly (readonly number[])[]) => 1 - mean(groups.map((g) => 1 / g.length));
  return {
    ...assemble(bias, se, [{ weight: 1, variance: variance(means), df: n - 1 }, { weight: lost(a), ...withinA }, { weight: lost(b), ...withinB }], options),
    sdOfMeans: Math.sqrt(variance(means)), withinA, withinB, subjects: n, measurements
  };
}

/** 1.96·√2 times the SD within subjects: two measurements by one method differ by less in 95% of cases. */
export function repeatability({ variance: v, df }: Within, { coverage, level }: LimitOptions): Estimate {
  const value = normalQuantile((1 + coverage) / 2) * Math.sqrt(2 * v);
  const scale = (p: number) => value * Math.sqrt(df / chiSquareQuantile(p, df));
  return df > 0 ? { value, low: scale((1 + level) / 2), high: scale((1 - level) / 2) } : { value: NaN, low: NaN, high: NaN };
}

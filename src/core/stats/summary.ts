import { chiSquareQuantile, tQuantile } from './distributions';

// Descriptive statistics that several graphs share. Empty input gives NaN,
// never an exception.

export const sum = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0);
export const mean = (x: readonly number[]): number => sum(x) / x.length;

/** Sum of squared deviations from the mean. */
export function deviance(x: readonly number[]): number {
  const m = mean(x);
  return sum(x.map((v) => (v - m) ** 2));
}

/** Sample variance (n − 1). */
export const variance = (x: readonly number[]): number => (x.length > 1 ? deviance(x) / (x.length - 1) : NaN);
export const sd = (x: readonly number[]): number => Math.sqrt(variance(x));

export const ascending = (x: readonly number[]): number[] => [...x].sort((a, b) => a - b);

/** Quantile by linear interpolation: R's default (type 7), also Excel's QUARTILE.INC. */
export function quantile(x: readonly number[], p: number): number {
  if (!x.length) return NaN;
  const sorted = ascending(x);
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  const next = sorted[Math.min(low + 1, sorted.length - 1)]!;
  return sorted[low]! + (at - low) * (next - sorted[low]!);
}
export const median = (x: readonly number[]): number => quantile(x, 0.5);

export interface Interval {
  low: number;
  high: number;
}

/** Confidence interval of a mean, from the t distribution. */
export function meanInterval(m: number, s: number, n: number, level = 0.95): Interval {
  const half = n > 1 ? tQuantile((1 + level) / 2, n - 1) * (s / Math.sqrt(n)) : NaN;
  return { low: m - half, high: m + half };
}

/** Confidence interval of a standard deviation, from the chi-square distribution. */
export const sdInterval = (s: number, n: number, level = 0.95): Interval => ({
  low: s * Math.sqrt((n - 1) / chiSquareQuantile((1 + level) / 2, n - 1)),
  high: s * Math.sqrt((n - 1) / chiSquareQuantile((1 - level) / 2, n - 1))
});

/** Ranks from 1, ties sharing their average, with the size of every tied group. */
export function rank(x: readonly number[]): { ranks: number[]; ties: number[] } {
  const order = x.map((_, i) => i).sort((a, b) => x[a]! - x[b]!);
  const ranks = new Array<number>(x.length);
  const ties: number[] = [];
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && x[order[j + 1]!] === x[order[i]!]) j += 1;
    for (let k = i; k <= j; k += 1) ranks[order[k]!] = (i + j) / 2 + 1;
    if (j > i) ties.push(j - i + 1);
    i = j + 1;
  }
  return { ranks, ties };
}

/** Pearson's correlation coefficient. */
export function correlation(x: readonly number[], y: readonly number[]): number {
  const mx = mean(x);
  const my = mean(y);
  const r = sum(x.map((v, i) => (v - mx) * (y[i]! - my))) / Math.sqrt(deviance(x) * deviance(y));
  return Math.max(-1, Math.min(1, r));
}

/** Holm's step-down adjustment; NaN entries are left alone and not counted. */
export function holm(p: readonly number[]): number[] {
  const order = p.map((_, i) => i).filter((i) => !Number.isNaN(p[i]!)).sort((a, b) => p[a]! - p[b]!);
  const out = [...p];
  let highest = 0;
  order.forEach((i, k) => {
    highest = Math.max(highest, Math.min(1, p[i]! * (order.length - k)));
    out[i] = highest;
  });
  return out;
}

/** Bonferroni's adjustment, for as many tests as there are P values. */
export function bonferroni(p: readonly number[]): number[] {
  const tests = p.filter((v) => !Number.isNaN(v)).length;
  return p.map((v) => Math.min(1, v * tests));
}

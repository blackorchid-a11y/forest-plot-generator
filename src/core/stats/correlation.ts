import { normalQuantile, normalTwoSided, normalUpper, tTwoSided } from './distributions';
import { invertSymmetric, multiply } from './linear';
import { correlation, mean, rank } from './summary';

// Correlation coefficients with tests and intervals. P values follow cor.test
// in R, including when it uses the exact distribution.

export type CorrelationMethod = 'pearson' | 'spearman' | 'kendall';

export interface CorrelationTest {
  method: CorrelationMethod;
  /** Pearson's r, Spearman's rho or Kendall's tau-b. */
  r: number;
  n: number;
  p: number;
  /** NaN when there are too few points for an interval. */
  low: number;
  high: number;
  /** Whether P comes from the exact distribution of the coefficient. */
  exact: boolean;
  /** Pearson only. */
  t?: number;
  df?: number;
}

/** Interval on Fisher's z scale, where a correlation is close to normal. */
function fisherInterval(r: number, se: number, level: number): { low: number; high: number } {
  if (!Number.isFinite(se)) return { low: NaN, high: NaN };
  if (Math.abs(r) >= 1) return { low: r, high: r };
  const half = normalQuantile((1 + level) / 2) * se;
  const z = Math.atanh(r);
  return { low: Math.tanh(z - half), high: Math.tanh(z + half) };
}

const inverseRoot = (x: number): number => (x > 0 ? 1 / Math.sqrt(x) : NaN);

/** Pairs in the wrong order, counted while merge sorting (n log n). Equal values are not inversions. */
export function countInversions(values: Float64Array): number {
  let from = values;
  let to: Float64Array = new Float64Array(values.length);
  let count = 0;
  for (let size = 1; size < from.length; size *= 2) {
    for (let start = 0; start < from.length; start += 2 * size) {
      const middle = Math.min(start + size, from.length);
      const end = Math.min(start + 2 * size, from.length);
      let i = start;
      let j = middle;
      for (let k = start; k < end; k += 1) {
        if (i < middle && (j >= end || from[i]! <= from[j]!)) to[k] = from[i++]!;
        else {
          count += middle - i;
          to[k] = from[j++]!;
        }
      }
    }
    [from, to] = [to, from];
  }
  return count;
}

const constant = (x: readonly number[]): boolean => x.every((v) => v === x[0]);

/** Tests whether two variables are correlated. Null with fewer than 3 points or a variable that never changes. */
export function correlationTest(x: readonly number[], y: readonly number[], method: CorrelationMethod, level = 0.95): CorrelationTest | null {
  if (x.length < 3 || constant(x) || constant(y)) return null;
  return method === 'pearson' ? pearson(x, y, level) : method === 'spearman' ? spearman(x, y, level) : kendall(x, y, level);
}

const tOf = (r: number, df: number): number => r * Math.sqrt(df / (1 - r * r));

function pearson(x: readonly number[], y: readonly number[], level: number): CorrelationTest {
  const n = x.length;
  const r = correlation(x, y);
  const df = n - 2;
  const t = tOf(r, df);
  return { method: 'pearson', r, n, t, df, p: Math.abs(r) === 1 ? 0 : tTwoSided(t, df), exact: false, ...fisherInterval(r, inverseRoot(n - 3), level) };
}

function spearman(x: readonly number[], y: readonly number[], level: number): CorrelationTest {
  const n = x.length;
  const a = rank(x);
  const b = rank(y);
  const r = correlation(a.ranks, b.ranks);
  const exact = !a.ties.length && !b.ties.length && n < 1290;
  let p = Math.abs(r) === 1 ? 0 : tTwoSided(tOf(r, n - 2), n - 2);
  if (exact) {
    const s = Math.round(((n ** 3 - n) * (1 - r)) / 6);
    const upper = s > (n ** 3 - n) / 6;
    const tail = upper ? spearmanUpper(s, n) : 1 - spearmanUpper(s + 2, n);
    // The series R uses from 10 points up can fall to 0 for a strong
    // correlation; the t approximation then says more than "P = 0".
    if (tail > 1e-9) p = Math.min(1, 2 * tail);
  }
  // Standard error by Bonett and Wright (2000).
  return { method: 'spearman', r, n, p, exact, ...fisherInterval(r, Math.sqrt(1 + (r * r) / 2) * inverseRoot(n - 3), level) };
}

const spearmanCounts = new Map<number, number[]>();

/** How many orders of n ranks give each sum of squared differences, built up position by position. */
function squaredDifferenceCounts(n: number): number[] {
  const known = spearmanCounts.get(n);
  if (known) return known;
  const largest = (n ** 3 - n) / 3;
  const bySet: number[][] = Array.from({ length: 1 << n }, () => []);
  bySet[0] = [1];
  for (let set = 0; set < 1 << n; set += 1) {
    const position = set.toString(2).replace(/0/g, '').length;
    bySet[set]!.forEach((ways, total) => {
      if (!ways) return;
      for (let value = 0; value < n; value += 1) {
        if (set & (1 << value)) continue;
        const next = bySet[set | (1 << value)]!;
        const sum = total + (position - value) ** 2;
        next[sum] = (next[sum] ?? 0) + ways;
      }
    });
  }
  const counts = Array.from({ length: largest + 1 }, (_, s) => bySet[(1 << n) - 1]![s] ?? 0);
  spearmanCounts.set(n, counts);
  return counts;
}

/** P(sum of squared rank differences >= s): exact up to 9 points, then R's Edgeworth series (AS 89). */
function spearmanUpper(s: number, n: number): number {
  if (s <= 0) return 1;
  if (s > (n ** 3 - n) / 3) return 0;
  if (n <= 9) {
    const counts = squaredDifferenceCounts(n);
    const total = counts.reduce((a, c) => a + c, 0);
    return counts.reduce((a, c, i) => (i >= s ? a + c : a), 0) / total;
  }
  const b = 1 / n;
  const x = ((6 * (s - 1) * b) / (n * n - 1) - 1) * Math.sqrt(1 / b - 1);
  const y = x * x;
  const u = x * b * (0.2274 + b * (0.2531 + 0.1745 * b) + y * (-0.0758 + b * (0.1033 + 0.3932 * b)
    - y * b * (0.0879 + 0.0151 * b - y * (0.0072 - 0.0831 * b + y * b * (0.0131 - 4.6e-4 * y)))));
  return Math.min(1, Math.max(0, u / Math.exp(y / 2) + normalUpper(x)));
}

const pairsOf = (ties: readonly number[]): number => ties.reduce((a, t) => a + (t * (t - 1)) / 2, 0);

function kendall(x: readonly number[], y: readonly number[], level: number): CorrelationTest {
  const n = x.length;
  // Knight's method: sort by x, then count the swaps that sorting by y needs.
  const order = x.map((_, i) => i).sort((a, b) => x[a]! - x[b]! || y[a]! - y[b]!);
  const xTies = rank(x).ties;
  const yTies = rank(y).ties;
  let both = 0;
  for (let i = 1, run = 1; i < n; i += 1) {
    run = x[order[i]!] === x[order[i - 1]!] && y[order[i]!] === y[order[i - 1]!] ? run + 1 : 1;
    both += run - 1;
  }
  const all = (n * (n - 1)) / 2;
  const untiedX = all - pairsOf(xTies);
  const untiedY = all - pairsOf(yTies);
  const s = untiedX + untiedY - all + both - 2 * countInversions(Float64Array.from(order, (i) => y[i]!));
  const r = Math.max(-1, Math.min(1, s / Math.sqrt(untiedX * untiedY)));
  const exact = n < 50 && !xTies.length && !yTies.length;
  let p: number;
  if (exact) {
    const concordant = Math.round(((r + 1) * all) / 2);
    p = Math.min(1, 2 * Math.min(kendallCdf(concordant, n), 1 - kendallCdf(concordant - 1, n)));
  } else {
    const sum = (ties: readonly number[], f: (t: number) => number) => ties.reduce((a, t) => a + f(t), 0);
    const two = (t: number) => t * (t - 1);
    const spread = (t: number) => t * (t - 1) * (2 * t + 5);
    const three = (t: number) => t * (t - 1) * (t - 2);
    const v = (spread(n) - sum(xTies, spread) - sum(yTies, spread)) / 18 + (sum(xTies, two) * sum(yTies, two)) / (2 * n * (n - 1))
      + (n > 2 ? (sum(xTies, three) * sum(yTies, three)) / (9 * n * (n - 1) * (n - 2)) : 0);
    p = normalTwoSided(s / Math.sqrt(v));
  }
  // Standard error by Fieller, Hartley and Pearson (1957).
  return { method: 'kendall', r, n, p, exact, ...fisherInterval(r, Math.sqrt(0.437) * inverseRoot(n - 4), level) };
}

/** P(at most q concordant pairs) among n untied points. */
function kendallCdf(q: number, n: number): number {
  let share = [1];
  for (let size = 2; size <= n; size += 1) {
    const next = new Array<number>(share.length + size - 1).fill(0);
    share.forEach((value, i) => {
      for (let j = 0; j < size; j += 1) next[i + j]! += value / size;
    });
    share = next;
  }
  return share.reduce((a, value, i) => (i <= q ? a + value : a), 0);
}

/**
 * Correlation of x and y at equal values of the covariates: what is left of each
 * after a linear regression on them. Rank all of them first for Spearman's version.
 */
export function partialCorrelation(
  x: readonly number[], y: readonly number[], covariates: readonly (readonly number[])[], level = 0.95
): CorrelationTest | null {
  const n = x.length;
  const df = n - 2 - covariates.length;
  if (df < 1) return null;
  const scaled = covariates.map((z) => {
    const m = mean(z);
    const spread = Math.max(...z.map((v) => Math.abs(v - m))) || 1;
    return z.map((v) => (v - m) / spread);
  });
  const design = x.map((_, i) => [1, ...scaled.map((z) => z[i]!)]);
  const inverse = invertSymmetric([0, ...covariates].map((_, i) => [0, ...covariates].map((__, j) => design.reduce((s, row) => s + row[i]! * row[j]!, 0))));
  if (!inverse) return null;
  const residuals = (v: readonly number[]) => {
    const m = mean(v);
    const b = multiply(inverse, [0, ...covariates].map((_, j) => design.reduce((s, row, i) => s + row[j]! * (v[i]! - m), 0)));
    return v.map((value, i) => value - m - design[i]!.reduce((s, d, j) => s + d * b[j]!, 0));
  };
  const r = correlation(residuals(x), residuals(y));
  if (!Number.isFinite(r)) return null;
  const t = tOf(r, df);
  return { method: 'pearson', r, n, t, df, p: Math.abs(r) === 1 ? 0 : tTwoSided(t, df), exact: false, ...fisherInterval(r, inverseRoot(df - 1), level) };
}

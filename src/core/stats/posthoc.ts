import type { Moments } from './compare';
import { oneWayAnova, testDifference } from './compare';
import {
  averageOverSd, findRoot, integrate, normalPdf, normalTwoSided, quickNormalCdf, tabulate, tTwoSided, tukeyQuantile, tukeyUpper
} from './distributions';
import type { Friedman, KruskalWallis } from './ranks';
import { bonferroni, holm } from './summary';

// Which groups differ, once there are three or more. Differences are b − a.

export interface PairTest {
  a: number;
  b: number;
  /** Null for rank tests, which compare ranks and not values. */
  difference: number | null;
  low: number | null;
  high: number | null;
  /** t, q or z, as the method has it. */
  statistic: number;
  df: number | null;
  /** Adjusted for the number of comparisons. */
  p: number;
}

export type Pair = readonly [number, number];

export const allPairs = (k: number): Pair[] =>
  Array.from({ length: k }, (_, a) => Array.from({ length: k - a - 1 }, (__, i): Pair => [a, a + i + 1])).flat();

export const againstControl = (k: number, control: number): Pair[] =>
  Array.from({ length: k }, (_, i) => i).filter((i) => i !== control).map((i): Pair => [control, i]);

const range = (a: Moments, b: Moments, se: number, k: number, df: number, level: number, pair: Pair): PairTest | null => {
  const difference = b.mean - a.mean;
  if (!(se > 0) || !(df > 0)) return null;
  const q = Math.abs(difference) / se;
  const half = tukeyQuantile(level, k, df) * se;
  return { a: pair[0], b: pair[1], difference, low: difference - half, high: difference + half, statistic: q, df, p: tukeyUpper(q, k, df) };
};

/** Tukey's honestly significant difference; Kramer's version when group sizes differ (TukeyHSD). */
export function tukey(groups: readonly Moments[], level = 0.95, pairs = allPairs(groups.length)): (PairTest | null)[] {
  const anova = oneWayAnova(groups);
  if (!anova) return pairs.map(() => null);
  const critical = tukeyQuantile(level, groups.length, anova.df2);
  return pairs.map(([a, b]) => {
    const difference = groups[b]!.mean - groups[a]!.mean;
    const se = Math.sqrt((anova.mse / 2) * (1 / groups[a]!.n + 1 / groups[b]!.n));
    const q = Math.abs(difference) / se;
    return { a, b, difference, low: difference - critical * se, high: difference + critical * se, statistic: q, df: anova.df2, p: tukeyUpper(q, groups.length, anova.df2) };
  });
}

/** Games and Howell's version for unequal SDs, the partner of Welch's ANOVA. */
export const gamesHowell = (groups: readonly Moments[], level = 0.95, pairs = allPairs(groups.length)): (PairTest | null)[] =>
  pairs.map((pair) => {
    const a = groups[pair[0]]!;
    const b = groups[pair[1]]!;
    if (a.n < 2 || b.n < 2) return null;
    const u = a.sd ** 2 / a.n;
    const v = b.sd ** 2 / b.n;
    return range(a, b, Math.sqrt((u + v) / 2), groups.length, (u + v) ** 2 / (u ** 2 / (a.n - 1) + v ** 2 / (b.n - 1)), level, pair);
  });

/**
 * P(max |T| > t) for comparisons with one control, by the integral that
 * defines it: the correlations are products of one number per group, so one
 * integral over the control's mean and one over the pooled SD are enough.
 */
export function dunnettUpper(sizes: readonly number[], control: number, df: number): (t: number) => number {
  const lambda = sizes.filter((_, i) => i !== control).map((n) => Math.sqrt(n / (n + sizes[control]!)));
  const inside = (u: number) => integrate((z) => {
    let product = normalPdf(z);
    for (const l of lambda) {
      const s = Math.sqrt(1 - l * l);
      product *= quickNormalCdf((u + l * z) / s) - quickNormalCdf((l * z - u) / s);
    }
    return product;
  }, -9, 9, 6);
  const table = tabulate(inside, END);
  const at = (u: number) => (u >= END ? 0 : 1 - table(u));
  return (t) => (t > 0 ? Math.min(1, Math.max(0, averageOverSd((s) => at(t * s), df, 0, END / t))) : 1);
}
const END = 11;

/** Dunnett's test of every group against one control. */
export function dunnett(groups: readonly Moments[], control: number, level = 0.95): (PairTest | null)[] {
  const anova = oneWayAnova(groups);
  const pairs = againstControl(groups.length, control);
  if (!anova) return pairs.map(() => null);
  const upper = dunnettUpper(groups.map((g) => g.n), control, anova.df2);
  let high = 4;
  while (upper(high) > 1 - level) high *= 2;
  const critical = findRoot((t) => upper(t) - (1 - level), 0, high, 1e-9);
  return pairs.map(([a, b]) => {
    const difference = groups[b]!.mean - groups[a]!.mean;
    const se = Math.sqrt(anova.mse * (1 / groups[a]!.n + 1 / groups[b]!.n));
    const t = difference / se;
    return { a, b, difference, low: difference - critical * se, high: difference + critical * se, statistic: t, df: anova.df2, p: upper(Math.abs(t)) };
  });
}

export type Adjustment = 'holm' | 'bonferroni' | 'none';

export const adjust = (p: readonly number[], how: Adjustment): number[] =>
  (how === 'holm' ? holm(p) : how === 'bonferroni' ? bonferroni(p) : [...p]);

/**
 * t tests that share the pooled variance of an ANOVA (pairwise.t.test). With
 * Bonferroni the intervals are widened to match; Holm has no simple interval,
 * so they stay at the plain level.
 */
export function pooledT(
  groups: readonly Moments[], mse: number, df: number, pairs: readonly Pair[], how: Adjustment, level = 0.95
): (PairTest | null)[] {
  const own = how === 'bonferroni' && pairs.length ? 1 - (1 - level) / pairs.length : level;
  const tests = pairs.map(([a, b]) => testDifference(groups[b]!.mean - groups[a]!.mean, Math.sqrt(mse * (1 / groups[a]!.n + 1 / groups[b]!.n)), df, own));
  const p = adjust(tests.map((t) => t?.p ?? NaN), how);
  return tests.map((t, i) => t && { a: pairs[i]![0], b: pairs[i]![1], difference: t.difference, low: t.low, high: t.high, statistic: t.t, df, p: p[i]! });
}

const rankPair = ([a, b]: Pair, statistic: number, df: number | null, p: number): PairTest =>
  ({ a, b, difference: null, low: null, high: null, statistic, df, p });

/** Dunn's test after Kruskal–Wallis, with its correction for ties. */
export function dunn(test: KruskalWallis, sizes: readonly number[], pairs: readonly Pair[], how: Adjustment): PairTest[] {
  const N = sizes.reduce((a, b) => a + b, 0);
  const variance = (N * (N + 1)) / 12 - test.tieTerm / (12 * (N - 1));
  const z = pairs.map(([a, b]) => (test.meanRanks[b]! - test.meanRanks[a]!) / Math.sqrt(variance * (1 / sizes[a]! + 1 / sizes[b]!)));
  const p = adjust(z.map(normalTwoSided), how);
  return pairs.map((pair, i) => rankPair(pair, z[i]!, null, p[i]!));
}

/** Nemenyi's test after Friedman's: like Tukey's, on mean ranks. */
export function nemenyi(test: Friedman, pairs: readonly Pair[]): PairTest[] {
  const k = test.meanRanks.length;
  const se = Math.sqrt((k * (k + 1)) / (12 * test.rows));
  return pairs.map((pair) => {
    const q = Math.abs(test.meanRanks[pair[1]]! - test.meanRanks[pair[0]]!) / se;
    return rankPair(pair, q, null, tukeyUpper(q, k, Infinity));
  });
}

/** Conover's test after Friedman's: t tests on rank sums. */
export function conover(test: Friedman, pairs: readonly Pair[], how: Adjustment): (PairTest | null)[] {
  const { rows: n, squares } = test;
  const k = test.meanRanks.length;
  const df = (n - 1) * (k - 1);
  const totals = test.meanRanks.map((r) => r * n);
  const se = Math.sqrt((2 * (n * squares - totals.reduce((a, t) => a + t * t, 0))) / df);
  if (!(se > 0)) return pairs.map(() => null);
  const t = pairs.map(([a, b]) => (totals[b]! - totals[a]!) / se);
  const p = adjust(t.map((v) => tTwoSided(v, df)), how);
  return pairs.map((pair, i) => rankPair(pair, t[i]!, df, p[i]!));
}

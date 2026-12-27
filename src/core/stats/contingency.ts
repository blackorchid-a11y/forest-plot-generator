import { chiSquareUpper, logChoose, normalQuantile, normalTwoSided } from './distributions';
import { fisherTest, STEP_LIMIT } from './fisher';
import { wilson } from './proportion';
import { holm, type Interval, sum } from './summary';

// Tests and effect sizes for tables of counts. Rows are the categories of the
// outcome, columns the groups. Results match base R and DescTools.

export type Counts = readonly (readonly number[])[];

export interface ChiSquareTest {
  statistic: number;
  df: number;
  p: number;
}

export const columnSums = (t: Counts): number[] => (t[0] ?? []).map((_, j) => sum(t.map((r) => r[j]!)));

/** Without rows and columns that are all zero, which say nothing about an association. */
export function dropEmpty(t: Counts): number[][] {
  const columns = columnSums(t);
  return t.filter((r) => sum(r) > 0).map((r) => r.filter((_, j) => columns[j]! > 0));
}

export function expectedCounts(t: Counts): number[][] {
  const columns = columnSums(t);
  const n = sum(columns);
  return t.map((r) => columns.map((c) => (sum(r) * c) / n));
}

const usable = (t: number[][]): boolean => t.length > 1 && (t[0]?.length ?? 0) > 1;

/** Pearson's chi-square test, optionally with Yates's correction (2×2 only), as chisq.test. */
export function chiSquareTest(counts: Counts, { yates = false } = {}): ChiSquareTest | null {
  const t = dropEmpty(counts);
  if (!usable(t)) return null;
  const expected = expectedCounts(t);
  const small = t.length === 2 && t[0]!.length === 2;
  const correction = yates && small ? Math.min(0.5, ...t.flatMap((r, i) => r.map((o, j) => Math.abs(o - expected[i]![j]!)))) : 0;
  const statistic = sum(t.flatMap((r, i) => r.map((o, j) => (Math.abs(o - expected[i]![j]!) - correction) ** 2 / expected[i]![j]!)));
  const df = (t.length - 1) * (t[0]!.length - 1);
  return { statistic, df, p: chiSquareUpper(statistic, df) };
}

export interface ExpectedCheck {
  smallest: number;
  /** Share of cells with fewer than 5 expected. */
  below5: number;
  /** Cochran's rule: chi-square is fine when no expected count is under 1 and at most a fifth under 5 (none in a 2×2 table). */
  enough: boolean;
}

export function checkExpected(counts: Counts): ExpectedCheck {
  const cells = expectedCounts(dropEmpty(counts)).flat();
  if (!cells.length) return { smallest: 0, below5: 1, enough: false };
  const smallest = Math.min(...cells);
  const below5 = cells.filter((c) => c < 5).length / cells.length;
  return { smallest, below5, enough: cells.length <= 4 ? smallest >= 5 : smallest >= 1 && below5 <= 0.2 };
}

/** Cramér's V, from 0 (no association) to 1. */
export function cramersV(counts: Counts): number {
  const t = dropEmpty(counts);
  const test = chiSquareTest(t);
  return test ? Math.sqrt(test.statistic / (sum(t.flat()) * (Math.min(t.length, t[0]!.length) - 1))) : NaN;
}

/** Cochran-Armitage test for a trend of a proportion over ordered groups. */
export function trendTest(events: readonly number[], totals: readonly number[], scores = events.map((_, i) => i + 1)): { z: number; p: number } | null {
  const n = sum(totals);
  const p = sum(events) / n;
  const centre = sum(totals.map((t, i) => t * scores[i]!)) / n;
  const spread = sum(totals.map((t, i) => t * (scores[i]! - centre) ** 2));
  if (!(p > 0 && p < 1) || !(spread > 0)) return null;
  const z = sum(events.map((e, i) => (e - totals[i]! * p) * (scores[i]! - centre))) / Math.sqrt(p * (1 - p) * spread);
  return { z, p: normalTwoSided(z) };
}

/** Linear-by-linear association (Mantel-Haenszel): a trend across two ordered variables. */
export function linearTest(t: Counts, rowScores = t.map((_, i) => i + 1), columnScores = (t[0] ?? []).map((_, i) => i + 1)): (ChiSquareTest & { r: number }) | null {
  const n = sum(t.flat());
  const total = (f: (row: number, column: number) => number) => sum(t.flatMap((r, i) => r.map((c, j) => c * f(rowScores[i]!, columnScores[j]!))));
  const a = total((r) => r) / n;
  const b = total((_, c) => c) / n;
  const r = total((x, y) => (x - a) * (y - b)) / Math.sqrt(total((x) => (x - a) ** 2) * total((_, y) => (y - b) ** 2));
  if (!Number.isFinite(r)) return null;
  const statistic = (n - 1) * r * r;
  return { r, statistic, df: 1, p: chiSquareUpper(statistic, 1) };
}

/** Kruskal-Wallis test of ordered categories between groups; with two groups, the Wilcoxon-Mann-Whitney test. */
export function orderedTest(counts: Counts): ChiSquareTest | null {
  const t = dropEmpty(counts);
  if (!usable(t)) return null;
  const n = sum(t.flat());
  let before = 0;
  let ties = 0;
  const rankSums = t[0]!.map(() => 0);
  for (const row of t) {
    const size = sum(row);
    row.forEach((c, j) => { rankSums[j]! += c * (before + (size + 1) / 2); });
    ties += size ** 3 - size;
    before += size;
  }
  const columns = columnSums(t);
  const h = (12 / (n * (n + 1))) * sum(rankSums.map((r, j) => (r * r) / columns[j]!)) - 3 * (n + 1);
  const statistic = Math.max(0, h / (1 - ties / (n ** 3 - n)));
  return { statistic, df: columns.length - 1, p: chiSquareUpper(statistic, columns.length - 1) };
}

// ------------------------------------------------------------------- paired

export interface McNemarTest extends ChiSquareTest {
  /** Pairs whose two results differ, one way and the other (2×2 only). */
  discordant: [number, number] | null;
  /** Exact binomial P (2×2 only). */
  exact: number | null;
}

/** McNemar's test for paired results; for more than two categories, Bowker's test of symmetry. */
export function mcnemarTest(t: Counts, { corrected = false } = {}): McNemarTest | null {
  const k = t.length;
  let statistic = 0;
  // Like mcnemar.test, every pair of categories counts, also one without discordant results.
  let df = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const [b, c] = [t[i]![j]!, t[j]![i]!];
      df += 1;
      if (b + c > 0) statistic += (Math.abs(b - c) - (corrected && k === 2 && b !== c ? 1 : 0)) ** 2 / (b + c);
    }
  }
  if (!df) return null;
  const pair: [number, number] | null = k === 2 ? [t[0]![1]!, t[1]![0]!] : null;
  return { statistic, df, p: chiSquareUpper(statistic, df), discordant: pair, exact: pair && binomialHalf(pair[0], pair[0] + pair[1]) };
}

/** Two-sided exact P for x successes in n fair tosses. */
function binomialHalf(x: number, n: number): number {
  let tail = 0;
  for (let i = 0; i <= Math.min(x, n - x); i += 1) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

/** Cochran's Q: yes/no results of the same patients under three or more conditions. */
export function cochranQ(rows: readonly (readonly boolean[])[]): ChiSquareTest | null {
  const k = rows[0]?.length ?? 0;
  if (k < 2 || !rows.length) return null;
  const columns = Array.from({ length: k }, (_, j) => rows.filter((r) => r[j]).length);
  const totals = rows.map((r) => r.filter(Boolean).length);
  const n = sum(columns);
  const below = k * n - sum(totals.map((v) => v * v));
  if (!(below > 0)) return null;
  const statistic = ((k - 1) * (k * sum(columns.map((c) => c * c)) - n * n)) / below;
  return { statistic, df: k - 1, p: chiSquareUpper(statistic, k - 1) };
}

// --------------------------------------------------------------- stratified

export interface StratifiedTest extends ChiSquareTest {
  or: number;
  low: number;
  high: number;
}

/** Cochran-Mantel-Haenszel test and common odds ratio over 2×2 tables, as mantelhaen.test. */
export function mantelHaenszelTest(tables: readonly Counts[], { corrected = false, level = 0.95 } = {}): StratifiedTest | null {
  let [difference, variance, r, s, pr, mixed, qs] = [0, 0, 0, 0, 0, 0, 0];
  for (const t of tables) {
    const [[a, b], [c, d]] = t as [[number, number], [number, number]];
    const n = a + b + c + d;
    if (n < 2) continue;
    const [row1, row2, column1, column2] = [a + b, c + d, a + c, b + d];
    difference += a - (row1 * column1) / n;
    variance += (row1 * row2 * column1 * column2) / (n * n * (n - 1));
    const [ad, bc] = [(a * d) / n, (b * c) / n];
    r += ad;
    s += bc;
    pr += ((a + d) / n) * ad;
    mixed += ((a + d) / n) * bc + ((b + c) / n) * ad;
    qs += ((b + c) / n) * bc;
  }
  if (!(variance > 0)) return null;
  const statistic = (Math.abs(difference) - (corrected ? Math.min(0.5, Math.abs(difference)) : 0)) ** 2 / variance;
  const or = r / s;
  const se = Math.sqrt(pr / (2 * r * r) + mixed / (2 * r * s) + qs / (2 * s * s));
  const z = normalQuantile((1 + level) / 2);
  return { statistic, df: 1, p: chiSquareUpper(statistic, 1), or, low: or * Math.exp(-z * se), high: or * Math.exp(z * se) };
}

// ------------------------------------------------------------ effect sizes

export interface Ratio extends Interval {
  value: number;
}

export interface TwoGroupEffects {
  /** Difference of the two proportions, with Newcombe's score interval. */
  difference: Ratio;
  /** Null when an empty cell leaves the ratio undefined. */
  riskRatio: Ratio | null;
  oddsRatio: Ratio | null;
}

/** Compares events/n in two groups (first against second). */
export function twoGroupEffects(e1: number, n1: number, e2: number, n2: number, level = 0.95): TwoGroupEffects {
  const [p1, p2] = [e1 / n1, e2 / n2];
  const [a, b] = [wilson(e1, n1, level), wilson(e2, n2, level)];
  const value = p1 - p2;
  const z = normalQuantile((1 + level) / 2);
  const ratio = (estimate: number, se: number): Ratio | null => (Number.isFinite(se) && estimate > 0
    ? { value: estimate, low: estimate * Math.exp(-z * se), high: estimate * Math.exp(z * se) } : null);
  return {
    difference: { value, low: value - Math.hypot(p1 - a.low, b.high - p2), high: value + Math.hypot(a.high - p1, p2 - b.low) },
    riskRatio: e1 && e2 ? ratio(p1 / p2, Math.sqrt(1 / e1 - 1 / n1 + 1 / e2 - 1 / n2)) : null,
    oddsRatio: e1 && e2 && e1 < n1 && e2 < n2
      ? ratio((e1 * (n2 - e2)) / (e2 * (n1 - e1)), Math.sqrt(1 / e1 + 1 / (n1 - e1) + 1 / e2 + 1 / (n2 - e2))) : null
  };
}

// ---------------------------------------------------------------- pairwise

export interface PairTest {
  a: number;
  b: number;
  p: number;
  /** After Holm's adjustment for the number of pairs. */
  adjusted: number;
  /** Standard error of P, when Fisher's test had to be simulated. */
  error?: number;
}

/** Compares every two groups with the same test and adjusts by Holm's method. */
export function pairwiseTests(counts: Counts, test: 'chi' | 'fisher' | 'ordered'): PairTest[] {
  const k = counts[0]?.length ?? 0;
  const pairs: Omit<PairTest, 'adjusted'>[] = [];
  for (let a = 0; a < k; a += 1) {
    for (let b = a + 1; b < k; b += 1) {
      const t = counts.map((r) => [r[a]!, r[b]!]);
      if (test === 'fisher') {
        // There can be many pairs, so each gets a part of the time of a single test.
        const f = fisherTest(t, STEP_LIMIT / 4);
        pairs.push({ a, b, p: f?.p ?? NaN, ...(f?.simulated ? { error: f.simulated.error } : {}) });
      } else pairs.push({ a, b, p: (test === 'chi' ? chiSquareTest : orderedTest)(t)?.p ?? NaN });
    }
  }
  const adjusted = holm(pairs.map((x) => x.p));
  return pairs.map((x, i) => ({ ...x, adjusted: adjusted[i]! }));
}

/** Scores for ordered names: their own numbers when all are numbers ("0", "1", ... "6"), else 1, 2, 3... */
export function orderScores(names: readonly string[]): number[] {
  const values = names.map((n) => (/^\s*-?\d+([.,]\d+)?\s*$/.test(n) ? Number(n.replace(',', '.')) : NaN));
  return values.every(Number.isFinite) && new Set(values).size === values.length ? values : names.map((_, i) => i + 1);
}


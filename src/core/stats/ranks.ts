import { chiSquareUpper, normalQuantile, normalTwoSided } from './distributions';
import { rank, sum } from './summary';

// Rank tests. They agree with R's wilcox.test, kruskal.test and friedman.test.
// Exact P values are used for small samples without ties and the normal
// approximation with corrections for ties and continuity otherwise, as in R
// before 4.6, SPSS and Prism (newer versions of R are exact with ties too).

export interface ShiftTest {
  /** U or V, for the first sample. */
  statistic: number;
  p: number;
  /** Hodges–Lehmann estimate: the median of all pairwise differences (or averages). */
  shift: number;
  /** Null when so few values cannot give an interval at this level. */
  low: number | null;
  high: number | null;
  exact: boolean;
}

const EXACT_BELOW = 50;
const cubed = (ties: readonly number[]): number => sum(ties.map((t) => t ** 3 - t));

/** Running totals of the chances of each value of the statistic. */
type Lower = Float64Array;
const uTables = new Map<string, Lower>();
const vTables = new Map<number, Lower>();

function cumulate(counts: Float64Array): Lower {
  const total = counts.reduce((a, b) => a + b, 0);
  let running = 0;
  return counts.map((c) => (running += c) / total);
}

/** P(U ≤ u) for samples of m and n, by adding one possible rank at a time. */
export function mannWhitneyLower(m: number, n: number): Lower {
  const [a, b] = m < n ? [m, n] : [n, m];
  const key = `${a},${b}`;
  let table = uTables.get(key);
  if (!table) {
    // counts[j][u]: ways to choose j of the ranks so far with statistic u.
    const counts = Array.from({ length: a + 1 }, () => new Float64Array(a * b + 1));
    counts[0]![0] = 1;
    for (let r = 1; r <= a + b; r += 1) {
      for (let j = Math.min(a, r); j >= 1; j -= 1) {
        const step = r - j;
        if (step > b) continue;
        const from = counts[j - 1]!;
        const into = counts[j]!;
        for (let u = (j - 1) * Math.min(b, step); u >= 0; u -= 1) into[u + step]! += from[u]!;
      }
    }
    table = cumulate(counts[a]!);
    uTables.set(key, table);
  }
  return table;
}

/** P(V ≤ v) for n differences. */
export function signedRankLower(n: number): Lower {
  let table = vTables.get(n);
  if (!table) {
    const counts = new Float64Array((n * (n + 1)) / 2 + 1);
    counts[0] = 1;
    for (let r = 1; r <= n; r += 1) for (let v = (r * (r + 1)) / 2; v >= r; v -= 1) counts[v]! += counts[v - r]!;
    table = cumulate(counts);
    vTables.set(n, table);
  }
  return table;
}

/** The k-th smallest of many values, found by counting how many lie below a guess. */
function selectKth(countBelow: (d: number) => number, k: number, from: number, to: number): number {
  let low = from;
  let high = to;
  if (countBelow(low) >= k) return low;
  // Halving ends at the value itself, except near 0, where it would go on for ever.
  const nothing = Math.max(Math.abs(from), Math.abs(to)) * 1e-14;
  while (Math.max(Math.abs(low), Math.abs(high)) > nothing) {
    const middle = (low + high) / 2;
    if (middle <= low || middle >= high) return Number(high.toPrecision(14));
    if (countBelow(middle) >= k) high = middle; else low = middle;
  }
  return 0;
}

/** Estimate and interval from the ordered values that `kth` gives, of which there are `total`. */
function shiftInterval(kth: (k: number) => number, total: number, rankLow: number): Pick<ShiftTest, 'shift' | 'low' | 'high'> {
  const shift = (kth(Math.ceil(total / 2)) + kth(Math.floor(total / 2) + 1)) / 2;
  if (rankLow < 1) return { shift, low: null, high: null };
  return { shift, low: kth(rankLow), high: kth(total - rankLow + 1) };
}

/** Rank of the lower limit from an exact distribution, as wilcox.test counts it. */
function exactRank(lower: Lower, level: number): number {
  const tail = (1 - level) / 2;
  const at = lower.findIndex((p) => p > tail + 1e-14);
  return at < 0 ? 0 : at;
}

/** Mann–Whitney U test (Wilcoxon rank-sum) of x against y; the shift is x − y. */
export function mannWhitney(x: readonly number[], y: readonly number[], level = 0.95): ShiftTest | null {
  const m = x.length;
  const n = y.length;
  if (!m || !n) return null;
  const { ranks, ties } = rank([...x, ...y]);
  const u = sum(ranks.slice(0, m)) - (m * (m + 1)) / 2;
  const total = m * n;
  const exact = m < EXACT_BELOW && n < EXACT_BELOW && !ties.length;
  const a = [...x].sort((p, q) => p - q);
  const b = [...y].sort((p, q) => p - q);
  const kth = (k: number) => selectKth((d) => {
    let count = 0;
    let j = 0;
    // Differences below d belong to the y values from x − d upwards.
    for (const v of a) {
      while (j < n && v - b[j]! > d) j += 1;
      count += n - j;
    }
    return count;
  }, k, a[0]! - b[n - 1]!, a[m - 1]! - b[0]!);
  if (exact) {
    const lower = mannWhitneyLower(m, n);
    return { statistic: u, exact, p: Math.min(1, 2 * lower[Math.min(u, total - u)]!), ...shiftInterval(kth, total, exactRank(lower, level)) };
  }
  const N = m + n;
  const spread = (t: readonly number[]) => Math.sqrt((total / 12) * (N + 1 - cubed(t) / (N * (N - 1))));
  const s = spread(ties);
  if (!(s > 0)) return null;
  const gap = u - total / 2;
  // For the interval one sample slides past the other, so only ties within a sample count.
  const within = spread([...rank(x).ties, ...rank(y).ties]);
  const rankLow = Math.ceil(total / 2 - 0.5 - normalQuantile((1 + level) / 2) * within - 1e-9);
  return { statistic: u, exact, p: Math.min(1, normalTwoSided(Math.max(0, Math.abs(gap) - 0.5) / s)), ...shiftInterval(kth, total, rankLow) };
}

/** Differences of pairs without the noise of binary fractions, so that equal ones tie. */
export const pairDifferences = (x: readonly number[], y: readonly number[]): number[] => x.map((v, i) => {
  const d = v - y[i]!;
  const scale = Math.max(Math.abs(v), Math.abs(y[i]!));
  return Math.abs(d) < scale * 1e-13 ? 0 : Number(d.toPrecision(12));
});

/**
 * Wilcoxon signed-rank test on differences. Zeros are left out of the test, as
 * Wilcoxon did, but not of the estimate and its interval (as in R 4.6).
 */
export function signedRank(differences: readonly number[], level = 0.95): ShiftTest | null {
  const d = [...differences].sort((a, b) => a - b);
  const changed = d.filter((v) => v !== 0);
  const n = d.length;
  const m = changed.length;
  if (!m) return null;
  const { ranks, ties } = rank(changed.map(Math.abs));
  const v = sum(ranks.filter((_, i) => changed[i]! > 0));
  const total = (n * (n + 1)) / 2;
  const exact = n < EXACT_BELOW && m === n && !ties.length;
  const kth = (k: number) => selectKth((guess) => {
    let count = 0;
    let j = n - 1;
    for (let i = 0; i < n; i += 1) {
      while (j >= i && (d[i]! + d[j]!) / 2 > guess) j -= 1;
      if (j < i) break;
      count += j - i + 1;
    }
    return count;
  }, k, d[0]!, d[n - 1]!);
  if (exact) {
    const lower = signedRankLower(n);
    return { statistic: v, exact, p: Math.min(1, 2 * lower[Math.min(v, total - v)]!), ...shiftInterval(kth, total, exactRank(lower, level)) };
  }
  const spread = (count: number, t: readonly number[]) => Math.sqrt((count * (count + 1) * (2 * count + 1)) / 24 - cubed(t) / 48);
  const gap = Math.abs(v - (m * (m + 1)) / 4);
  const rankLow = Math.ceil(total / 2 - 0.5 - normalQuantile((1 + level) / 2) * spread(n, rank(d).ties) - 1e-9);
  return { statistic: v, exact, p: Math.min(1, normalTwoSided(Math.max(0, gap - 0.5) / spread(m, ties))), ...shiftInterval(kth, total, rankLow) };
}

export interface RankAnova {
  chi2: number;
  df: number;
  p: number;
  /** ε² after Kruskal–Wallis, Kendall's W after Friedman: 0 is none, 1 is complete. */
  effect: number;
  /** Mean rank of each group. */
  meanRanks: number[];
}

export interface KruskalWallis extends RankAnova {
  /** Σ(t³ − t) over tied values, for Dunn's test. */
  tieTerm: number;
}

export function kruskalWallis(groups: readonly (readonly number[])[]): KruskalWallis | null {
  const all = groups.flat();
  const N = all.length;
  if (groups.length < 2 || groups.some((g) => !g.length)) return null;
  const { ranks, ties } = rank(all);
  let at = 0;
  const meanRanks = groups.map((g) => sum(ranks.slice(at, (at += g.length))) / g.length);
  const tieTerm = cubed(ties);
  const correction = 1 - tieTerm / (N ** 3 - N);
  if (!(correction > 0)) return null;
  const h = ((12 / (N * (N + 1))) * sum(groups.map((g, i) => g.length * (meanRanks[i]! - (N + 1) / 2) ** 2))) / correction;
  const df = groups.length - 1;
  return { chi2: h, df, p: chiSquareUpper(h, df), effect: h / (N - 1), meanRanks, tieTerm };
}

export interface Friedman extends RankAnova {
  rows: number;
  /** Σ of all squared ranks, for Conover's test. */
  squares: number;
}

/** Friedman's test; every row is a subject with a value for each group. */
export function friedman(rows: readonly (readonly number[])[]): Friedman | null {
  const n = rows.length;
  const k = rows[0]?.length ?? 0;
  if (n < 2 || k < 2) return null;
  const ranked = rows.map((r) => rank(r));
  const totals = Array.from({ length: k }, (_, j) => sum(ranked.map((r) => r.ranks[j]!)));
  const ties = sum(ranked.map((r) => cubed(r.ties)));
  const bottom = n * k * (k + 1) - ties / (k - 1);
  if (!(bottom > 1e-9)) return null;
  const chi2 = (12 * sum(totals.map((t) => (t - (n * (k + 1)) / 2) ** 2))) / bottom;
  return {
    chi2, df: k - 1, p: chiSquareUpper(chi2, k - 1), effect: chi2 / (n * (k - 1)), meanRanks: totals.map((t) => t / n), rows: n,
    squares: sum(ranked.flatMap((r) => r.ranks.map((v) => v * v)))
  };
}

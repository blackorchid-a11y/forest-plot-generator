import { countInversions } from './correlation';
import { normalQuantile, tQuantile } from './distributions';
import { type Interval, mean, median, sum } from './summary';

// Lines for comparing two ways of measuring the same thing, where both have
// error and least squares would flatten the slope.

export interface ComparisonLine {
  n: number;
  slope: number;
  intercept: number;
  slopeCi: Interval;
  interceptCi: Interval;
}

export interface DemingFit extends ComparisonLine {
  /** Error variance of y divided by that of x. */
  ratio: number;
  seSlope: number;
  seIntercept: number;
  confidence: (x: number) => Interval;
}

const demingLine = (n: number, sx: number, sy: number, sxx: number, syy: number, sxy: number, ratio: number) => {
  const vx = sxx - (sx * sx) / n;
  const vy = syy - (sy * sy) / n;
  const c = sxy - (sx * sy) / n;
  const d = vy - ratio * vx;
  const slope = (d + Math.sqrt(d * d + 4 * ratio * c * c)) / (2 * c);
  return { slope, intercept: sy / n - (slope * sx) / n };
};

/** Deming regression with jackknife intervals (Linnet 1993). Null when no line is defined. */
export function fitDeming(x: readonly number[], y: readonly number[], ratio = 1, level = 0.95): DemingFit | null {
  const n = x.length;
  if (n < 3) return null;
  // Centred sums, so that leaving one point out is a subtraction.
  const mx = mean(x);
  const my = mean(y);
  const u = x.map((v) => v - mx);
  const v = y.map((w) => w - my);
  const sxx = sum(u.map((a) => a * a));
  const syy = sum(v.map((a) => a * a));
  const sxy = sum(u.map((a, i) => a * v[i]!));
  const line = demingLine(n, 0, 0, sxx, syy, sxy, ratio);
  if (!Number.isFinite(line.slope) || Math.abs(sxy) < 1e-12 * Math.sqrt(sxx * syy)) return null;
  const pseudo = u.map((a, i) => {
    const b = v[i]!;
    const left = demingLine(n - 1, -a, -b, sxx - a * a, syy - b * b, sxy - a * b, ratio);
    return { slope: n * line.slope - (n - 1) * left.slope, intercept: n * line.intercept - (n - 1) * left.intercept };
  });
  if (pseudo.some((p) => !Number.isFinite(p.slope))) return null;
  // Everything the interval at x needs follows from the two pseudo-value columns.
  const t = tQuantile((1 + level) / 2, n - 2);
  const seAt = (at: number) => {
    const values = pseudo.map((p) => p.intercept + p.slope * at);
    const m = mean(values);
    return Math.sqrt(sum(values.map((w) => (w - m) ** 2)) / (n - 1) / n);
  };
  const intercept = my + line.intercept - line.slope * mx;
  const seIntercept = seAt(-mx);
  const slopes = pseudo.map((p) => p.slope);
  const ms = mean(slopes);
  const seSlope = Math.sqrt(sum(slopes.map((w) => (w - ms) ** 2)) / (n - 1) / n);
  const around = (value: number, se: number): Interval => ({ low: value - t * se, high: value + t * se });
  return {
    n, ratio, slope: line.slope, intercept, seSlope, seIntercept, slopeCi: around(line.slope, seSlope), interceptCi: around(intercept, seIntercept),
    confidence: (at) => around(intercept + line.slope * at, seAt(at - mx))
  };
}

export interface PassingBablokFit extends ComparisonLine {
  /** Cusum test: a small P means that a straight line does not fit. */
  linearity: { h: number; p: number };
}

/** All pairs are sorted up to this many points; beyond it the slopes are found by bisection. */
const SORT_LIMIT = 700;

/**
 * Passing and Bablok (1983): the shifted median of the slopes between all pairs
 * of points, with intervals from the paper. Null when no slope is defined.
 */
export function fitPassingBablok(x: readonly number[], y: readonly number[], level = 0.95): PassingBablokFit | null {
  const n = x.length;
  if (n < 3) return null;
  const slopes = n <= SORT_LIMIT ? sortedSlopes(x, y) : bisectedSlopes(x, y);
  const { count } = slopes;
  if (count < 1) return null;
  const slope = count % 2 ? slopes.at((count + 1) / 2) : (slopes.at(count / 2) + slopes.at(count / 2 + 1)) / 2;
  if (!Number.isFinite(slope) || slope === 0) return null;
  const c = normalQuantile((1 + level) / 2) * Math.sqrt((n * (n - 1) * (2 * n + 5)) / 18);
  const m1 = Math.round((count - c) / 2);
  const slopeCi = m1 >= 1 ? { low: slopes.at(m1), high: slopes.at(count - m1 + 1) } : { low: NaN, high: NaN };
  const intercept = median(x.map((v, i) => y[i]! - slope * v));
  const cut = (b: number) => median(x.map((v, i) => y[i]! - b * v));
  return {
    n, slope, intercept, slopeCi, interceptCi: { low: cut(slopeCi.high), high: cut(slopeCi.low) }, linearity: cusum(x, y, slope, intercept)
  };
}

interface Slopes {
  count: number;
  /** The slope of a given rank, from 1, in the paper's order: from just above −1 upwards and on through ±∞. */
  at: (rank: number) => number;
}

function sortedSlopes(x: readonly number[], y: readonly number[]): Slopes {
  const n = x.length;
  const all = new Float64Array((n * (n - 1)) / 2);
  let count = 0;
  let below = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const dx = x[i]! - x[j]!;
      const dy = y[i]! - y[j]!;
      if (dx === 0 && dy === 0) continue;
      const s = dx === 0 ? Infinity : dy / dx;
      // Differences of decimals are rarely exact: 0.3 - 0.1 is not 0.2.
      if (Math.abs(s + 1) < 1e-9) continue;
      if (s < -1) below += 1;
      all[count] = s;
      count += 1;
    }
  }
  const sorted = all.subarray(0, count).sort();
  return { count, at: (rank) => sorted[(rank - 1 + below) % count]! };
}

/**
 * The same ranks without listing the pairs. Turning the plane by 45° puts the
 * slopes in the paper's order, t = (s − 1) / (s + 1), and the number of pairs
 * below a given t is a count of inversions.
 */
function bisectedSlopes(x: readonly number[], y: readonly number[]): Slopes {
  const n = x.length;
  const order = x.map((_, i) => i).sort((a, b) => x[a]! + y[a]! - x[b]! - y[b]! || y[a]! - x[a]! - y[b]! + x[b]!);
  const u = Float64Array.from(order, (i) => x[i]! + y[i]!);
  const v = Float64Array.from(order, (i) => y[i]! - x[i]!);
  // Pairs with the same x + y are either the same point or have slope −1.
  let skipped = 0;
  const same = 1e-12 * Math.max(Math.abs(u[0]!), Math.abs(u[n - 1]!));
  for (let i = 1, run = 0; i < n; i += 1) {
    if (u[i]! - u[i - 1]! <= same) u[i] = u[i - 1]!;
    run = u[i] === u[i - 1] ? run + 1 : 0;
    skipped += run;
  }
  const count = (n * (n - 1)) / 2 - skipped;
  const below = (t: number): number => {
    // Within equal u the order is made ascending, so that those pairs never count.
    const w = v.map((value, i) => value - t * u[i]!);
    for (let i = 0; i < n;) {
      let j = i + 1;
      while (j < n && u[j] === u[i]) j += 1;
      if (j - i > 1) w.subarray(i, j).sort();
      i = j;
    }
    return countInversions(w);
  };
  return {
    count,
    at: (rank) => {
      let low = -Math.PI / 2;
      let high = Math.PI / 2;
      for (let i = 0; i < 60 && high - low > 1e-15; i += 1) {
        const middle = (low + high) / 2;
        if (below(Math.tan(middle)) >= rank) high = middle; else low = middle;
      }
      const t = Math.tan((low + high) / 2);
      return (1 + t) / (1 - t);
    }
  };
}

/** Whether points above and below the line are mixed along it, as they should be. */
function cusum(x: readonly number[], y: readonly number[], slope: number, intercept: number): { h: number; p: number } {
  const tolerance = 1e-9 * Math.max(...y.map(Math.abs));
  const residual = x.map((v, i) => y[i]! - intercept - slope * v);
  const above = residual.filter((r) => r > tolerance).length;
  const below = residual.filter((r) => r < -tolerance).length;
  if (!above || !below) return { h: 0, p: 1 };
  const along = x.map((v, i) => (y[i]! + v / slope - intercept) / Math.sqrt(1 + 1 / slope ** 2));
  const order = x.map((_, i) => i).sort((a, b) => along[a]! - along[b]!);
  let running = 0;
  let largest = 0;
  for (const i of order) {
    if (residual[i]! > tolerance) running += Math.sqrt(below / above);
    else if (residual[i]! < -tolerance) running -= Math.sqrt(above / below);
    largest = Math.max(largest, Math.abs(running));
  }
  const h = largest / Math.sqrt(below + 1);
  let p = 0;
  for (let k = 1; k <= 101; k += 1) p += 2 * (-1) ** (k - 1) * Math.exp(-2 * k * k * h * h);
  return { h, p: Math.min(1, Math.max(0, p)) };
}


import { tQuantile, tTwoSided } from './distributions';
import type { Interval } from './summary';

// Straight-line regression and the small matrix routines behind it, the Cox
// model and tests on several estimates at once.

export type Matrix = number[][];

/** Inverse of a symmetric positive definite matrix, or null when it is not one. */
export function invertSymmetric(a: Matrix): Matrix | null {
  const n = a.length;
  const l: Matrix = a.map(() => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let s = a[i]![j]!;
      for (let k = 0; k < j; k += 1) s -= l[i]![k]! * l[j]![k]!;
      if (i === j) {
        if (!(s > 1e-12 * Math.abs(a[i]![i]!)) || !Number.isFinite(s)) return null;
        l[i]![i] = Math.sqrt(s);
      } else {
        l[i]![j] = s / l[j]![j]!;
      }
    }
  }
  // Invert the triangle, then multiply it by its own transpose.
  const t: Matrix = a.map(() => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j += 1) {
    t[j]![j] = 1 / l[j]![j]!;
    for (let i = j + 1; i < n; i += 1) {
      let s = 0;
      for (let k = j; k < i; k += 1) s -= l[i]![k]! * t[k]![j]!;
      t[i]![j] = s / l[i]![i]!;
    }
  }
  return a.map((_, i) => a.map((__, j) => {
    let s = 0;
    for (let k = Math.max(i, j); k < n; k += 1) s += t[k]![i]! * t[k]![j]!;
    return s;
  }));
}

export const multiply = (a: Matrix, v: readonly number[]): number[] => a.map((row) => row.reduce((s, x, i) => s + x * v[i]!, 0));

/** v' M v */
export const quadratic = (m: Matrix, v: readonly number[]): number => multiply(m, v).reduce((s, x, i) => s + x * v[i]!, 0);

export interface LineFit {
  n: number;
  df: number;
  intercept: number;
  slope: number;
  seIntercept: number;
  seSlope: number;
  pIntercept: number;
  pSlope: number;
  r2: number;
  /** Standard deviation of the residuals. */
  sigma: number;
  /** Where the line is at x, its confidence band, and the band for a new point. */
  at: (x: number, level?: number) => { y: number; confidence: Interval; prediction: Interval };
}

/** Least squares line through the points, optionally weighted. Null when no line is defined. */
export function fitLine(x: readonly number[], y: readonly number[], weights?: readonly number[]): LineFit | null {
  const n = x.length;
  if (n < 3) return null;
  const w = weights ?? x.map(() => 1);
  let sw = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i += 1) {
    sw += w[i]!;
    mx += w[i]! * x[i]!;
    my += w[i]! * y[i]!;
  }
  mx /= sw;
  my /= sw;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += w[i]! * (x[i]! - mx) ** 2;
    sxy += w[i]! * (x[i]! - mx) * (y[i]! - my);
    syy += w[i]! * (y[i]! - my) ** 2;
  }
  const spread = Math.max(...x.map(Math.abs)) || 1;
  if (!(sxx / sw > (spread * 1e-12) ** 2)) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let rss = 0;
  for (let i = 0; i < n; i += 1) rss += w[i]! * (y[i]! - intercept - slope * x[i]!) ** 2;
  const df = n - 2;
  const sigma = Math.sqrt(rss / df);
  const seSlope = sigma / Math.sqrt(sxx);
  const seIntercept = sigma * Math.sqrt(1 / sw + mx ** 2 / sxx);
  return {
    n, df, intercept, slope, seIntercept, seSlope, sigma,
    pIntercept: tTwoSided(intercept / seIntercept, df),
    pSlope: tTwoSided(slope / seSlope, df),
    r2: syy > 0 ? Math.max(0, 1 - rss / syy) : NaN,
    at: (value, level = 0.95) => {
      const centre = intercept + slope * value;
      const t = tQuantile((1 + level) / 2, df);
      const lever = 1 / sw + (value - mx) ** 2 / sxx;
      const near = t * sigma * Math.sqrt(lever);
      const far = t * sigma * Math.sqrt(1 + lever);
      return { y: centre, confidence: { low: centre - near, high: centre + near }, prediction: { low: centre - far, high: centre + far } };
    }
  };
}

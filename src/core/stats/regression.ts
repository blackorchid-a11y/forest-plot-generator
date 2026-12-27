import { fUpper, tQuantile, tTwoSided } from './distributions';
import { invertSymmetric, type LineFit, multiply, quadratic } from './linear';
import { type Interval, sum } from './summary';

// Straight, quadratic and cubic least-squares curves, and whether the lines of
// several groups differ. Results match lm, summary.lm, confint and anova in R.

export interface Coefficient extends Interval {
  value: number;
  se: number;
  p: number;
}

export interface CurveFit {
  n: number;
  df: number;
  /** Of 1, x, x² and x³, on the scale of x as given. */
  coefficients: Coefficient[];
  r2: number;
  adjustedR2: number;
  /** Standard deviation of the residuals. */
  sigma: number;
  /** Overall test of the curve against a horizontal line. */
  f: number;
  p: number;
  at: LineFit['at'];
}

/** Least-squares polynomial, optionally weighted. Null when the points do not define one. */
export function fitPolynomial(x: readonly number[], y: readonly number[], degree: number, { weights, level = 0.95 }: {
  weights?: readonly number[]; level?: number;
} = {}): CurveFit | null {
  const n = x.length;
  const df = n - degree - 1;
  if (df < 1) return null;
  const w = weights ?? x.map(() => 1);
  const total = sum(w);
  const mx = x.reduce((s, v, i) => s + v * w[i]!, 0) / total;
  const my = y.reduce((s, v, i) => s + v * w[i]!, 0) / total;
  const scale = x.reduce((s, v) => Math.max(s, Math.abs(v - mx)), 0);
  if (!(scale > Math.abs(mx) * 1e-12)) return null;
  // Powers of a centred and scaled x keep the equations well behaved.
  const powers = (v: number) => {
    const u = (v - mx) / scale;
    return Array.from({ length: degree + 1 }, (_, k) => u ** k);
  };
  const size = degree + 1;
  const cross = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const right = new Array<number>(size).fill(0);
  const design = x.map(powers);
  design.forEach((row, i) => {
    for (let j = 0; j < size; j += 1) {
      right[j]! += w[i]! * row[j]! * (y[i]! - my);
      for (let k = 0; k < size; k += 1) cross[j]![k]! += w[i]! * row[j]! * row[k]!;
    }
  });
  const inverse = invertSymmetric(cross);
  if (!inverse) return null;
  const b = multiply(inverse, right);
  let residual = 0;
  let spread = 0;
  design.forEach((row, i) => {
    const centred = y[i]! - my;
    residual += w[i]! * (centred - row.reduce((s, v, j) => s + v * b[j]!, 0)) ** 2;
    spread += w[i]! * centred ** 2;
  });
  const sigma = Math.sqrt(residual / df);
  const critical = new Map<number, number>();
  const t = (at: number) => {
    if (!critical.has(at)) critical.set(at, tQuantile((1 + at) / 2, df));
    return critical.get(at)!;
  };

  // Back to powers of x itself: ((x − m) / s)^k multiplied out.
  const choose = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];
  const coefficients = Array.from({ length: size }, (_, j): Coefficient => {
    const row = Array.from({ length: size }, (__, k) => (k < j ? 0 : (choose[k]![j]! * (-mx) ** (k - j)) / scale ** k));
    const value = row.reduce((s, v, k) => s + v * b[k]!, j === 0 ? my : 0);
    const se = sigma * Math.sqrt(quadratic(inverse, row));
    return { value, se, p: tTwoSided(value / se, df), low: value - t(level) * se, high: value + t(level) * se };
  });
  // A flat line of equal values, but for rounding, has nothing to test.
  if (spread <= 1e-24 * my ** 2 * n) [spread, residual] = [0, 0];
  const r2 = spread > 0 ? Math.max(0, 1 - residual / spread) : NaN;
  const f = spread > 0 ? (spread - residual) / degree / (residual / df) : NaN;
  return {
    n, df, coefficients, r2, adjustedR2: 1 - ((1 - r2) * (n - 1)) / df, sigma, f, p: !(spread > 0) ? NaN : residual > 0 ? fUpper(f, degree, df) : 0,
    at: (value, at = level) => {
      const row = powers(value);
      const centre = my + row.reduce((s, v, j) => s + v * b[j]!, 0);
      const lever = quadratic(inverse, row);
      const near = t(at) * sigma * Math.sqrt(lever);
      const far = t(at) * sigma * Math.sqrt(1 + lever);
      return { y: centre, confidence: { low: centre - near, high: centre + near }, prediction: { low: centre - far, high: centre + far } };
    }
  };
}

export interface FTest {
  f: number;
  df1: number;
  df2: number;
  p: number;
}

export interface LineComparison {
  /** Whether the slopes differ: the group × x interaction. */
  slopes: FTest;
  /** Whether parallel lines sit at different heights (analysis of covariance). */
  levels: FTest;
  commonSlope: number;
}

/** Compares the straight lines of two or more groups. Null when one of them has no line of its own. */
export function compareLines(groups: readonly { x: readonly number[]; y: readonly number[]; weights?: readonly number[] }[]): LineComparison | null {
  const sums = (x: readonly number[], y: readonly number[], w?: readonly number[]) => {
    const weights = w ?? x.map(() => 1);
    const total = sum(weights);
    const mx = x.reduce((s, v, i) => s + v * weights[i]!, 0) / total;
    const my = y.reduce((s, v, i) => s + v * weights[i]!, 0) / total;
    let [xx, xy, yy] = [0, 0, 0];
    x.forEach((v, i) => {
      xx += weights[i]! * (v - mx) ** 2;
      xy += weights[i]! * (v - mx) * (y[i]! - my);
      yy += weights[i]! * (y[i]! - my) ** 2;
    });
    return { xx, xy, yy, spread: x.reduce((s, v) => Math.max(s, Math.abs(v - mx)), 0), centre: Math.abs(mx) };
  };
  const k = groups.length;
  const each = groups.map((g) => sums(g.x, g.y, g.weights));
  const n = sum(groups.map((g) => g.x.length));
  const dfFull = n - 2 * k;
  if (k < 2 || dfFull < 1 || each.some((s) => !(s.spread > s.centre * 1e-12))) return null;
  const whole = sums(groups.flatMap((g) => [...g.x]), groups.flatMap((g) => [...g.y]),
    groups[0]!.weights ? groups.flatMap((g) => [...g.weights!]) : undefined);
  const [xx, xy, yy] = [sum(each.map((s) => s.xx)), sum(each.map((s) => s.xy)), sum(each.map((s) => s.yy))];
  const full = sum(each.map((s) => s.yy - s.xy ** 2 / s.xx));
  const parallel = yy - xy ** 2 / xx;
  const same = whole.yy - whole.xy ** 2 / whole.xx;
  const test = (larger: number, smaller: number, df1: number, df2: number): FTest => {
    const f = Math.max(0, larger - smaller) / df1 / (smaller / df2);
    return { f, df1, df2, p: fUpper(f, df1, df2) };
  };
  return { slopes: test(parallel, full, k - 1, dfFull), levels: test(same, parallel, k - 1, n - k - 1), commonSlope: xy / xx };
}

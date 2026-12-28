import { incompleteBeta, normalQuantile, seededRandom, tQuantile, tTwoSided } from './distributions';
import { fitLine, type LineFit } from './linear';
import { noncentralTQuantile } from './noncentral';
import { ascending, mean, median, meanInterval, quantile, sd } from './summary';

// Limits of agreement between two methods of measurement (Bland and Altman,
// Lancet 1986;i:307-310 and Stat Methods Med Res 1999;8:135-160).

export interface Estimate {
  value: number;
  /** NaN when there are too few measurements for an interval. */
  low: number;
  high: number;
}

export interface Limits {
  bias: Estimate;
  lower: Estimate;
  upper: Estimate;
  /** Of the differences. */
  sd: number;
}

export interface LimitOptions {
  /** Share of differences between the limits, usually 0.95. */
  coverage: number;
  /** Of the confidence intervals. */
  level: number;
}

const multiplier = (coverage: number): number => normalQuantile((1 + coverage) / 2);

/**
 * Bias ± 1.96 SD. Exact intervals use the noncentral t distribution (Carkeet,
 * Optom Vis Sci 2015;92:e71-80); the approximate ones the standard error of
 * Bland and Altman (1999), which is too narrow on the outside when n is small.
 */
export function differenceLimits(d: readonly number[], { coverage, level, exact }: LimitOptions & { exact: boolean }): Limits {
  const n = d.length;
  const centre = mean(d);
  const s = sd(d);
  const z = multiplier(coverage);
  const tail = (1 - level) / 2;
  let near: number;
  let far: number;
  if (n < 2) [near, far] = [NaN, NaN];
  else if (exact) {
    near = noncentralTQuantile(tail, n - 1, z * Math.sqrt(n)) / Math.sqrt(n);
    far = noncentralTQuantile(1 - tail, n - 1, z * Math.sqrt(n)) / Math.sqrt(n);
  } else {
    const half = tQuantile(1 - tail, n - 1) * Math.sqrt(1 / n + (z * z) / (2 * (n - 1)));
    near = z - half;
    far = z + half;
  }
  return {
    bias: { value: centre, ...meanInterval(centre, s, n, level) }, sd: s,
    lower: { value: centre - z * s, low: centre - far * s, high: centre - near * s },
    upper: { value: centre + z * s, low: centre + near * s, high: centre + far * s }
  };
}

/** Paired t test that the bias is 0. */
export function pairedT(d: readonly number[]): { t: number; df: number; p: number } {
  const t = mean(d) / (sd(d) / Math.sqrt(d.length));
  return { t, df: d.length - 1, p: tTwoSided(t, d.length - 1) };
}

/** Smallest k with P(X ≤ k) ≥ p for a binomial count, as qbinom. */
function binomialQuantile(p: number, n: number, chance: number): number {
  let low = 0;
  let high = n;
  while (low < high) {
    const k = Math.floor((low + high) / 2);
    const upTo = k >= n ? 1 : incompleteBeta(1 - chance, n - k, k + 1);
    if (upTo >= p) high = k; else low = k + 1;
  }
  return low;
}

/**
 * Median and centiles of the differences, without assuming any distribution:
 * quantile() of R, with exact intervals from the order of the values. The
 * outer limits need many values: 146 for a 95% interval of the 2.5th centile.
 */
export function percentileLimits(d: readonly number[], { coverage, level }: LimitOptions): Limits {
  const sorted = ascending(d);
  const n = d.length;
  const at = (p: number): Estimate => {
    const first = binomialQuantile((1 - level) / 2, n, p);
    const last = binomialQuantile((1 + level) / 2, n, p) + 1;
    const defined = first >= 1 && last <= n;
    return { value: p === 0.5 ? median(d) : quantile(d, p), low: defined ? sorted[first - 1]! : NaN, high: defined ? sorted[last - 1]! : NaN };
  };
  return { bias: at(0.5), lower: at((1 - coverage) / 2), upper: at((1 + coverage) / 2), sd: sd(d) };
}

export interface LimitsAt {
  x: number;
  bias: Estimate;
  lower: Estimate;
  upper: Estimate;
}

export interface RegressionLimits {
  /** Difference on size of the measurement. */
  line: LineFit;
  /** Absolute residuals on size: whether the scatter grows. */
  spread: LineFit;
  varying: boolean;
  /** The lines at the places asked for. */
  at: LimitsAt[];
}

/**
 * Limits that follow the size of the measurement (Bland and Altman 1999,
 * section 3.2): a line through the differences, and 1.96 SD either side, where
 * the SD is that of the residuals or, if these grow with size, a second line
 * through their absolute values times √(π/2). Intervals are exact for a
 * constant SD and come from the bootstrap for a varying one.
 */
export function regressionLimits(
  x: readonly number[], d: readonly number[], places: readonly number[],
  { coverage, level, spread: wanted }: LimitOptions & { spread: 'auto' | 'constant' | 'varying' }
): RegressionLimits | null {
  const line = x.length > 3 ? fitLine(x, d) : null;
  if (!line) return null;
  const spread = fitLine(x, x.map((v, i) => Math.abs(d[i]! - line.intercept - line.slope * v)));
  if (!spread) return null;
  const varying = wanted === 'varying' || (wanted === 'auto' && spread.pSlope < 0.05);
  const z = multiplier(coverage);
  const tail = (1 - level) / 2;
  const lines = places.map((place) => ({ x: place, y: line.intercept + line.slope * place, ...line.at(place, level).confidence }));

  if (!varying) {
    const mx = mean(x);
    const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
    return {
      line, spread, varying,
      at: lines.map(({ x: place, y, low, high }) => {
        const root = Math.sqrt(1 / x.length + (place - mx) ** 2 / sxx);
        const near = noncentralTQuantile(tail, line.df, z / root) * root * line.sigma;
        const far = noncentralTQuantile(1 - tail, line.df, z / root) * root * line.sigma;
        const half = z * line.sigma;
        return { x: place, bias: { value: y, low, high }, lower: { value: y - half, low: y - far, high: y - near }, upper: { value: y + half, low: y + near, high: y + far } };
      })
    };
  }
  const factor = z * Math.sqrt(Math.PI / 2);
  const half = (place: number) => Math.max(0, factor * (spread.intercept + spread.slope * place));
  const samples = bootstrapLines(x, d);
  const interval = (values: number[]) => ({ low: quantile(values, tail), high: quantile(values, 1 - tail) });
  return {
    line, spread, varying,
    at: lines.map(({ x: place, y, low, high }) => {
      const centre = samples.map(([a, b]) => a + b * place);
      const reach = samples.map(([, , a, b]) => Math.max(0, factor * (a + b * place)));
      return {
        x: place, bias: { value: y, low, high },
        lower: { value: y - half(place), ...interval(centre.map((c, i) => c - reach[i]!)) },
        upper: { value: y + half(place), ...interval(centre.map((c, i) => c + reach[i]!)) }
      };
    })
  };
}

/** Both lines in samples of the patients drawn with replacement. */
export const LINE_REPLICATES = 1000;
function bootstrapLines(x: readonly number[], d: readonly number[]): [number, number, number, number][] {
  const random = seededRandom(1999);
  const n = x.length;
  const pick = new Int32Array(n);
  const residual = new Float64Array(n);
  const least = (y: (i: number) => number): [number, number] | null => {
    let [mx, my, sxx, sxy] = [0, 0, 0, 0];
    for (let i = 0; i < n; i += 1) { mx += x[pick[i]!]!; my += y(i); }
    mx /= n;
    my /= n;
    for (let i = 0; i < n; i += 1) {
      const dx = x[pick[i]!]! - mx;
      sxx += dx * dx;
      sxy += dx * (y(i) - my);
    }
    return sxx > 0 ? [my - (sxy / sxx) * mx, sxy / sxx] : null;
  };
  const out: [number, number, number, number][] = [];
  for (let r = 0; r < LINE_REPLICATES; r += 1) {
    for (let i = 0; i < n; i += 1) pick[i] = Math.floor(random() * n);
    const line = least((i) => d[pick[i]!]!);
    if (!line) continue;
    for (let i = 0; i < n; i += 1) residual[i] = Math.abs(d[pick[i]!]! - line[0] - line[1] * x[pick[i]!]!);
    const spread = least((i) => residual[i]!);
    if (spread) out.push([...line, ...spread]);
  }
  return out;
}

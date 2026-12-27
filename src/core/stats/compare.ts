import { averageOverSd, chiSquareUpper, findRoot, fUpper, logGamma, quickNormalCdf, tQuantile, tTwoSided } from './distributions';
import { deviance, mean, median, sd, sum } from './summary';

// Comparing means. Everything works from n, mean and SD, so it serves raw data
// and published summaries alike. Differences are b − a: the later group minus
// the earlier one, or the treatment minus the control.

export interface Moments {
  n: number;
  mean: number;
  sd: number;
}

/** Equal values have an SD of exactly 0, whatever the rounding of their mean. */
export function momentsOf(x: readonly number[]): Moments {
  const m = mean(x);
  const s = sd(x);
  return { n: x.length, mean: m, sd: s < Math.abs(m) * 1e-13 ? 0 : s };
}

export interface MeanDifference {
  difference: number;
  low: number;
  high: number;
  se: number;
  t: number;
  df: number;
  p: number;
}

const spread = (g: Moments): number => (g.n > 1 ? (g.n - 1) * g.sd ** 2 : 0);

/** A difference with its interval and test. Null when it has no standard error. */
export function testDifference(difference: number, se: number, df: number, level = 0.95): MeanDifference | null {
  if (!(se > 0) || !(df > 0) || !Number.isFinite(difference)) return null;
  const half = tQuantile((1 + level) / 2, df) * se;
  return { difference, low: difference - half, high: difference + half, se, t: difference / se, df, p: tTwoSided(difference / se, df) };
}

/** Student's t test, which assumes equal SDs. */
export function studentT(a: Moments, b: Moments, level = 0.95): MeanDifference | null {
  const df = a.n + b.n - 2;
  return testDifference(b.mean - a.mean, Math.sqrt(((spread(a) + spread(b)) / df) * (1 / a.n + 1 / b.n)), df, level);
}

/** Welch's t test, which does not (Satterthwaite's degrees of freedom). */
export function welchT(a: Moments, b: Moments, level = 0.95): MeanDifference | null {
  if (a.n < 2 || b.n < 2) return null;
  const u = a.sd ** 2 / a.n;
  const v = b.sd ** 2 / b.n;
  return testDifference(b.mean - a.mean, Math.sqrt(u + v), (u + v) ** 2 / (u ** 2 / (a.n - 1) + v ** 2 / (b.n - 1)), level);
}

/** Paired t test, from the differences within pairs. */
export const pairedT = (d: Moments, level = 0.95): MeanDifference | null => testDifference(d.mean, d.sd / Math.sqrt(d.n), d.n - 1, level);

// ------------------------------------------------------------- effect sizes

/** P(T ≤ t) for a t statistic whose true standardised difference is `ncp`. */
export function noncentralT(t: number, df: number, ncp: number): number {
  if (t < 0) return 1 - noncentralT(-t, df, -ncp);
  if (t === 0) return quickNormalCdf(-ncp);
  // The normal probability goes from 0 to 1 while s goes from a to b.
  const a = Math.max(0, (ncp - 9) / t);
  const b = Math.max(0, (ncp + 9) / t);
  if (df > 25000) return quickNormalCdf(t - ncp);
  return averageOverSd((s) => quickNormalCdf(t * s - ncp), df, a, b) + chiSquareUpper(df * b * b, df);
}

export interface EffectSize {
  /** Cohen's d: the difference in units of the SD. */
  d: number;
  /** Null when no interval was asked for. */
  low: number | null;
  high: number | null;
  /** Hedges' g: d without its small-sample bias, which `unbias` takes away. */
  g: number;
  unbias: number;
}

/** From a t statistic; `unit` turns t into d. The interval uses the noncentral t distribution. */
function effectSize(t: number, df: number, unit: number, level: number | null): EffectSize {
  const reach = Math.abs(t) + 10 + 4 * Math.abs(t) / Math.sqrt(df);
  const solve = (target: number) => findRoot((ncp) => noncentralT(t, df, ncp) - target, -reach, reach, 1e-9) * unit;
  // The correction as in metafor's exact form.
  const j = df > 1 ? Math.exp(logGamma(df / 2) - Math.log(Math.sqrt(df / 2)) - logGamma((df - 1) / 2)) : NaN;
  const limits = level === null ? { low: null, high: null } : { low: solve((1 + level) / 2), high: solve((1 - level) / 2) };
  return { d: t * unit, ...limits, g: t * unit * j, unbias: j };
}

/** Difference of two independent groups in units of their pooled SD. The interval takes a moment, so it can be left out. */
export function cohenD(a: Moments, b: Moments, level: number | null = 0.95): EffectSize | null {
  const test = studentT(a, b);
  return test && effectSize(test.t, test.df, Math.sqrt(1 / a.n + 1 / b.n), level);
}

/** Mean change in units of the SD of the changes (d~z~). */
export function pairedD(d: Moments, level: number | null = 0.95): EffectSize | null {
  const test = pairedT(d);
  return test && effectSize(test.t, test.df, 1 / Math.sqrt(d.n), level);
}

// ------------------------------------------------------------- three or more

export interface FTest {
  f: number;
  df1: number;
  df2: number;
  p: number;
}

export interface Anova extends FTest {
  /** Pooled variance within the groups. */
  mse: number;
  /** Share of the variation between groups, as measured and corrected for chance. */
  eta2: number;
  omega2: number;
}

/** One-way analysis of variance. */
export function oneWayAnova(groups: readonly Moments[]): Anova | null {
  const N = sum(groups.map((g) => g.n));
  const df1 = groups.length - 1;
  const df2 = N - groups.length;
  const within = sum(groups.map(spread));
  if (df1 < 1 || df2 < 1 || !(within > 0)) return null;
  const centre = sum(groups.map((g) => g.n * g.mean)) / N;
  const between = sum(groups.map((g) => g.n * (g.mean - centre) ** 2));
  const mse = within / df2;
  const f = between / df1 / mse;
  return {
    f, df1, df2, p: fUpper(f, df1, df2), mse, eta2: between / (between + within),
    omega2: Math.max(0, (between - df1 * mse) / (between + within + mse))
  };
}

/** Welch's analysis of variance for unequal SDs (oneway.test). */
export function welchAnova(groups: readonly Moments[]): FTest | null {
  const k = groups.length;
  if (k < 2 || groups.some((g) => g.n < 2 || !(g.sd > 0))) return null;
  const w = groups.map((g) => g.n / g.sd ** 2);
  const total = sum(w);
  const centre = sum(groups.map((g, i) => w[i]! * g.mean)) / total;
  const lack = sum(groups.map((g, i) => (1 - w[i]! / total) ** 2 / (g.n - 1))) / (k ** 2 - 1);
  const f = sum(groups.map((g, i) => w[i]! * (g.mean - centre) ** 2)) / ((k - 1) * (1 + 2 * (k - 2) * lack));
  const df2 = 1 / (3 * lack);
  return { f, df1: k - 1, df2, p: fUpper(f, k - 1, df2) };
}

/** Brown and Forsythe's version of Levene's test: do the groups differ in spread? */
export function brownForsythe(groups: readonly (readonly number[])[], centre: (x: readonly number[]) => number = median): FTest | null {
  const distances = groups.map((g) => {
    const c = centre(g);
    return g.map((v) => Math.abs(v - c));
  });
  if (groups.some((g) => !g.length) || sum(distances.map(deviance)) < 1e-20) return null;
  return oneWayAnova(distances.map((d) => (d.length > 1 ? momentsOf(d) : { n: 1, mean: d[0]!, sd: 0 })));
}

import { correlationTest } from './correlation';
import { normalTwoSided, tQuantile } from './distributions';
import { fitLine } from './linear';
import { type Effect, pool, type PoolingMethod, type TwoByTwo } from './meta';
import { sum } from './summary';

// Tests for small-study effects (funnel plot asymmetry) and trim-and-fill.
// Results match regtest, ranktest and trimfill in metafor, and metabias in meta
// for the tests by Harbord and Peters.

export interface AsymmetryTest {
  /** Change in the effect per unit of the predictor; 0 when the funnel is symmetrical. */
  bias: number;
  se: number;
  low: number;
  high: number;
  statistic: number;
  /** Infinity for a z test. */
  df: number;
  p: number;
  /** The effect expected in a study of unlimited size: where the line meets the top of the funnel. */
  limit: number;
  limitLow: number;
  limitHigh: number;
  limitP: number;
}

/** Weighted straight line of effect on predictor, in every classic version of the test. */
function regressionTest(y: readonly number[], x: readonly number[], weights: readonly number[], level: number): AsymmetryTest | null {
  const fit = fitLine(x, y, weights);
  if (!fit || !(fit.sigma > 0)) return null;
  const t = tQuantile((1 + level) / 2, fit.df);
  return {
    bias: fit.slope, se: fit.seSlope, low: fit.slope - t * fit.seSlope, high: fit.slope + t * fit.seSlope,
    statistic: fit.slope / fit.seSlope, df: fit.df, p: fit.pSlope,
    limit: fit.intercept, limitLow: fit.intercept - t * fit.seIntercept, limitHigh: fit.intercept + t * fit.seIntercept, limitP: fit.pIntercept
  };
}

const inverse = (effects: readonly Effect[]): number[] => effects.map((e) => 1 / e.v);

/** Egger's regression test (Egger 1997): the effect against its standard error. */
export const eggerTest = (effects: readonly Effect[], level = 0.95): AsymmetryTest | null =>
  regressionTest(effects.map((e) => e.y), effects.map((e) => Math.sqrt(e.v)), inverse(effects), level);

/** The same with the variance as predictor; its limit is the PEESE estimate. */
export const peese = (effects: readonly Effect[], level = 0.95): AsymmetryTest | null =>
  regressionTest(effects.map((e) => e.y), effects.map((e) => e.v), inverse(effects), level);

/** Peters' test (2006): the log odds ratio against 1/N, which does not depend on the effect itself. */
export function petersTest(effects: readonly Effect[], tables: readonly TwoByTwo[], level = 0.95): AsymmetryTest | null {
  const usable = tables.map((t, i) => {
    const n = t.n1 + t.n2;
    const events = t.e1 + t.e2;
    return { y: effects[i]!.y, x: 1 / n, w: (events * (n - events)) / n };
  }).filter((s) => s.w > 0);
  return regressionTest(usable.map((s) => s.y), usable.map((s) => s.x), usable.map((s) => s.w), level);
}

/** Harbord's test (2006): Egger's test on the efficient score of the log odds ratio and its variance. */
export function harbordTest(tables: readonly TwoByTwo[], level = 0.95): AsymmetryTest | null {
  const usable = tables.map(({ e1, n1, e2, n2 }) => {
    const n = n1 + n2;
    const events = e1 + e2;
    return { z: e1 - (events * n1) / n, v: (n1 * n2 * events * (n - events)) / (n * n * (n - 1)) };
  }).filter((s) => s.v > 0);
  return regressionTest(usable.map((s) => s.z / s.v), usable.map((s) => 1 / Math.sqrt(s.v)), usable.map((s) => s.v), level);
}

export type RandomMethod = 'reml' | 'dl' | 'pm';

/**
 * Egger's test in a mixed-effects model, which allows for differences between
 * studies beyond their size (regtest's default).
 */
export function mixedEggerTest(effects: readonly Effect[], method: RandomMethod, level = 0.95): (AsymmetryTest & { tau2: number }) | null {
  const k = effects.length;
  const x = effects.map((e) => Math.sqrt(e.v));
  if (k < 3 || !fitLine(x, effects.map((e) => e.y), inverse(effects))) return null;
  const at = (tau2: number) => {
    const w = effects.map((e) => 1 / (e.v + tau2));
    const s = (power: number, xs: number) => w.reduce((a, v, i) => a + v ** power * x[i]! ** xs, 0);
    const [w0, w1, w2] = [s(1, 0), s(1, 1), s(1, 2)];
    const determinant = w0 * w2 - w1 * w1;
    const inv = [w2 / determinant, -w1 / determinant, w0 / determinant] as const;
    const y0 = effects.reduce((a, e, i) => a + w[i]! * e.y, 0);
    const y1 = effects.reduce((a, e, i) => a + w[i]! * e.y * x[i]!, 0);
    const b0 = inv[0] * y0 + inv[1] * y1;
    const b1 = inv[1] * y0 + inv[2] * y1;
    const residual = effects.map((e, i) => e.y - b0 - b1 * x[i]!);
    // Traces of P and P², with P the matrix that takes out the regression.
    const m = (power: number) => {
      const [a, b, c] = [s(power, 0), s(power, 1), s(power, 2)];
      return [inv[0] * a + inv[1] * b, inv[0] * b + inv[1] * c, inv[1] * a + inv[2] * b, inv[1] * b + inv[2] * c] as const;
    };
    const two = m(2);
    const three = m(3);
    return {
      b0, b1, inv, q: residual.reduce((a, r, i) => a + w[i]! * r * r, 0), q2: residual.reduce((a, r, i) => a + (w[i]! * r) ** 2, 0),
      trP: w0 - two[0] - two[3], trPP: s(2, 0) - 2 * (three[0] + three[3]) + two[0] ** 2 + 2 * two[1] * two[2] + two[3] ** 2,
      logLikelihood: 0.5 * sum(w.map(Math.log)) - 0.5 * Math.log(determinant) - 0.5 * residual.reduce((a, r, i) => a + w[i]! * r * r, 0)
    };
  };
  const df = k - 2;
  const start = at(0);
  let tau2 = Math.max(0, (start.q - df) / start.trP);
  if (method === 'pm') {
    let low = 0;
    let high = 1;
    while (at(high).q > df) high *= 4;
    if (start.q <= df) high = 0;
    for (let i = 0; i < 200 && high - low > 1e-15 * Math.max(1, high); i += 1) {
      const middle = (low + high) / 2;
      if (at(middle).q > df) low = middle; else high = middle;
    }
    tau2 = high;
  } else if (method === 'reml') {
    for (let i = 0; i < 1000; i += 1) {
      const now = at(tau2);
      let step = (now.q2 - now.trP) / now.trPP;
      while (tau2 + step < 0) step /= 2;
      tau2 += step;
      if (Math.abs(step) < 1e-13 * Math.max(1, tau2)) break;
    }
    if (start.logLikelihood >= at(tau2).logLikelihood) tau2 = 0;
  }
  const fit = at(tau2);
  const z = tQuantile((1 + level) / 2, Infinity);
  const [seLimit, se] = [Math.sqrt(fit.inv[0]), Math.sqrt(fit.inv[2])];
  const statistic = fit.b1 / se;
  // A z test, as metafor's default is.
  return {
    tau2, bias: fit.b1, se, low: fit.b1 - z * se, high: fit.b1 + z * se, statistic, df: Infinity, p: normalTwoSided(statistic),
    limit: fit.b0, limitLow: fit.b0 - z * seLimit, limitHigh: fit.b0 + z * seLimit, limitP: normalTwoSided(fit.b0 / seLimit)
  };
}

/** Begg and Mazumdar's rank correlation between the standardised effect and its variance. */
export function beggTest(effects: readonly Effect[]): { tau: number; p: number } | null {
  if (effects.length < 3) return null;
  const w = inverse(effects);
  const total = sum(w);
  const centre = effects.reduce((a, e, i) => a + w[i]! * e.y, 0) / total;
  const test = correlationTest(effects.map((e) => (e.y - centre) / Math.sqrt(e.v - 1 / total)), effects.map((e) => e.v), 'kendall');
  return test && { tau: test.r, p: test.p };
}

export type FillEstimator = 'L0' | 'R0';
export type FillSide = 'left' | 'right';

export interface TrimFill {
  side: FillSide;
  /** How many studies seem to be missing on that side. */
  k0: number;
  se: number;
  /** The mirror images that were added, and the study each one mirrors. */
  added: (Effect & { from: number })[];
}

/** Rounds a half to the even number, as R does. */
const roundEven = (x: number): number => {
  const low = Math.floor(x);
  return x - low === 0.5 ? low + (low % 2) : Math.round(x);
};

/**
 * Duval and Tweedie's trim-and-fill. The side with missing studies follows from
 * the slope of the regression test when it is not given. Null when the steps
 * never settle or there are too few studies.
 */
export function trimAndFill(effects: readonly Effect[], { method, estimator = 'L0', side }: {
  method: PoolingMethod; estimator?: FillEstimator; side?: FillSide;
}): TrimFill | null {
  const k = effects.length;
  if (k < 3) return null;
  let where = side;
  if (!where) {
    const slope = method === 'reml' || method === 'dl' || method === 'pm' ? mixedEggerTest(effects, method)?.bias : eggerTest(effects)?.bias;
    if (slope === undefined) return null;
    where = slope < 0 ? 'right' : 'left';
  }
  const direction = where === 'right' ? -1 : 1;
  const sorted = effects.map((e, from) => ({ y: e.y * direction, v: e.v, from })).sort((a, b) => a.y - b.y);
  let k0 = 0;
  let se = 0;
  let centre = 0;
  let before = -1;
  for (let i = 0; k0 !== before; i += 1) {
    if (i >= 100 || k0 >= k) return null;
    before = k0;
    centre = pool(sorted.slice(0, k - k0), { method })!.y;
    const distance = sorted.map((e) => e.y - centre);
    const order = distance.map((_, j) => j).sort((a, b) => Math.abs(distance[a]!) - Math.abs(distance[b]!) || a - b);
    const ranks = new Array<number>(k);
    order.forEach((j, place) => { ranks[j] = place + 1; });
    let found: number;
    if (estimator === 'R0') {
      found = k - Math.max(...ranks.map((r, j) => (distance[j]! < 0 ? r : -Infinity))) - 1;
      se = Math.sqrt(2 * Math.max(0, found) + 2);
    } else {
      const above = sum(ranks.filter((_, j) => distance[j]! > 0));
      found = (4 * above - k * (k + 1)) / (2 * k - 1);
      const spread = (k * (k + 1) * (2 * k + 1) + 10 * found ** 3 + 27 * found ** 2 + 17 * found - 18 * k * found ** 2 - 18 * k * found + 6 * k * k * found) / 24;
      se = (4 * Math.sqrt(Math.max(0, spread))) / (2 * k - 1);
    }
    k0 = Math.max(0, roundEven(found));
  }
  return { side: where, k0, se, added: k0 ? sorted.slice(k - k0).map((e) => ({ y: direction * (2 * centre - e.y), v: e.v, from: e.from })) : [] };
}

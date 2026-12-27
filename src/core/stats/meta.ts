import { chiSquareQuantile, chiSquareUpper, findRoot, logGamma, normalTwoSided, tQuantile, tTwoSided, Z95 } from './distributions';

// Meta-analysis on the analysis scale: logs for ratios, raw units otherwise.
// Method names and conventions follow the metafor package in R, which the tests
// compare against.

export type EffectMeasure = 'OR' | 'RR' | 'HR' | 'RD' | 'PETO' | 'MD' | 'SMD' | 'IRR';
export type PoolingMethod = 'fixed' | 'mh' | 'peto' | 'reml' | 'dl' | 'pm';

export const isRatio = (measure: EffectMeasure): boolean => ['OR', 'RR', 'HR', 'PETO', 'IRR'].includes(measure);

export interface Effect {
  /** Estimate and variance on the analysis scale. */
  y: number;
  v: number;
}

/** Events and totals of the two arms of one study. */
export interface TwoByTwo {
  e1: number;
  n1: number;
  e2: number;
  n2: number;
}

export interface TwoMeans {
  m1: number;
  sd1: number;
  n1: number;
  m2: number;
  sd2: number;
  n2: number;
}

export const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** How a study with an empty cell is handled: add this to every cell. */
export const CONTINUITY = 0.5;

const zeroCell = ({ e1, n1, e2, n2 }: TwoByTwo) => e1 === 0 || e2 === 0 || e1 === n1 || e2 === n2;
/** No events, or only events, in both arms: no information on a ratio. */
export const doubleZero = ({ e1, n1, e2, n2 }: TwoByTwo): boolean => (e1 === 0 && e2 === 0) || (e1 === n1 && e2 === n2);

export function effectFromCounts(t: TwoByTwo, measure: 'OR' | 'RR' | 'RD' | 'PETO'): Effect | null {
  const { e1, n1, e2, n2 } = t;
  if (![e1, n1, e2, n2].every((x) => Number.isFinite(x) && x >= 0) || e1 > n1 || e2 > n2 || n1 <= 0 || n2 <= 0) return null;
  if (measure === 'PETO') {
    const n = n1 + n2;
    const events = e1 + e2;
    const variance = n > 1 ? (n1 * n2 * events * (n - events)) / (n * n * (n - 1)) : 0;
    if (!(variance > 0)) return null;
    return { y: (e1 - (n1 * events) / n) / variance, v: 1 / variance };
  }
  if (measure !== 'RD' && doubleZero(t)) return null;
  const add = zeroCell(t) ? CONTINUITY : 0;
  if (measure === 'RD') {
    // The estimate itself needs no correction; only a zero variance does.
    const [a, b, c, d] = [e1 + add, n1 - e1 + add, e2 + add, n2 - e2 + add];
    const v = (a * b) / (a + b) ** 3 + (c * d) / (c + d) ** 3;
    return { y: e1 / n1 - e2 / n2, v };
  }
  const a = e1 + add;
  const b = n1 - e1 + add;
  const c = e2 + add;
  const d = n2 - e2 + add;
  if (measure === 'OR') return { y: Math.log((a * d) / (b * c)), v: 1 / a + 1 / b + 1 / c + 1 / d };
  return { y: Math.log(a / (a + b)) - Math.log(c / (c + d)), v: 1 / a - 1 / (a + b) + 1 / c - 1 / (c + d) };
}

export function effectFromMeans(t: TwoMeans, measure: 'MD' | 'SMD'): Effect | null {
  const { m1, sd1, n1, m2, sd2, n2 } = t;
  if (![m1, sd1, n1, m2, sd2, n2].every(Number.isFinite) || sd1 < 0 || sd2 < 0 || n1 < 2 || n2 < 2) return null;
  if (measure === 'MD') {
    const v = (sd1 * sd1) / n1 + (sd2 * sd2) / n2;
    return v > 0 ? { y: m1 - m2, v } : null;
  }
  const df = n1 + n2 - 2;
  const pooled = Math.sqrt(((n1 - 1) * sd1 * sd1 + (n2 - 1) * sd2 * sd2) / df);
  if (!(pooled > 0)) return null;
  // Hedges' g, with the exact small-sample correction.
  const g = hedgesCorrection(df) * ((m1 - m2) / pooled);
  return { y: g, v: 1 / n1 + 1 / n2 + (g * g) / (2 * (n1 + n2)) };
}

const hedgesCorrection = (df: number): number =>
  Math.exp(logGamma(df / 2) - Math.log(Math.sqrt(df / 2)) - logGamma((df - 1) / 2));

/** Recovers estimate and variance from a published estimate and its interval. */
export function effectFromInterval(
  estimate: number, low: number, high: number, ratio: boolean, level = 0.95
): Effect | null {
  if (![estimate, low, high].every(Number.isFinite) || !(high > low)) return null;
  if (ratio && !(estimate > 0 && low > 0 && high > 0)) return null;
  const z = level === 0.95 ? Z95 : tQuantile(1 - (1 - level) / 2, Infinity);
  const f = ratio ? Math.log : (x: number) => x;
  const se = (f(high) - f(low)) / (2 * z);
  return se > 0 ? { y: f(estimate), v: se * se } : null;
}

export interface Heterogeneity {
  q: number;
  df: number;
  p: number;
  i2: number;
  h2: number;
  tau2: number;
  /** Q-profile interval for tau², and what it implies for I². */
  tau2Low: number;
  tau2High: number;
  i2Low: number;
  i2High: number;
}

export interface Pooled {
  method: PoolingMethod;
  k: number;
  y: number;
  se: number;
  low: number;
  high: number;
  /** z, or t with the Hartung-Knapp adjustment. */
  statistic: number;
  df: number;
  p: number;
  hartungKnapp: boolean;
  /** Percent, in the order of the input. */
  weights: number[];
  heterogeneity: Heterogeneity | null;
  prediction: { low: number; high: number } | null;
}

export interface PoolOptions {
  method: PoolingMethod;
  hartungKnapp?: boolean;
  level?: number;
  /** Needed by the Mantel-Haenszel and Peto methods. */
  tables?: readonly TwoByTwo[];
  measure?: EffectMeasure;
}

const weighted = (effects: readonly Effect[], tau2: number) => {
  const w = effects.map((e) => 1 / (e.v + tau2));
  const total = sum(w);
  const y = sum(effects.map((e, i) => w[i]! * e.y)) / total;
  return { w, total, y };
};

const cochranQ = (effects: readonly Effect[], tau2 = 0): number => {
  const { w, y } = weighted(effects, tau2);
  return sum(effects.map((e, i) => w[i]! * (e.y - y) ** 2));
};

export function tauDL(effects: readonly Effect[]): number {
  const { w, total } = weighted(effects, 0);
  const c = total - sum(w.map((x) => x * x)) / total;
  return c > 0 ? Math.max(0, (cochranQ(effects) - (effects.length - 1)) / c) : 0;
}

/** Paule-Mandel: the tau² at which Q equals its expectation. */
export function tauPM(effects: readonly Effect[]): number {
  const df = effects.length - 1;
  if (cochranQ(effects) <= df) return 0;
  let high = 1;
  while (cochranQ(effects, high) > df) high *= 4;
  return findRoot((t) => cochranQ(effects, t) - df, 0, high, 1e-14);
}

/** Restricted maximum likelihood, by Fisher scoring as metafor does it. */
export function tauREML(effects: readonly Effect[]): number {
  let tau2 = tauDL(effects) || 0;
  const logLikelihood = (t: number) => {
    const { w, total, y } = weighted(effects, t);
    return 0.5 * sum(w.map(Math.log)) - 0.5 * Math.log(total) - 0.5 * sum(effects.map((e, i) => w[i]! * (e.y - y) ** 2));
  };
  for (let i = 0; i < 1000; i += 1) {
    const { w, total, y } = weighted(effects, tau2);
    const w2 = sum(w.map((x) => x * x));
    const w3 = sum(w.map((x) => x ** 3));
    const trP = total - w2 / total;
    const trPP = w2 - (2 * w3) / total + (w2 / total) ** 2;
    const yPPy = sum(effects.map((e, j) => w[j]! ** 2 * (e.y - y) ** 2));
    let step = (yPPy - trP) / trPP;
    while (tau2 + step < 0) step /= 2;
    const next = tau2 + step;
    if (Math.abs(next - tau2) < 1e-12 * Math.max(1, tau2)) { tau2 = next; break; }
    tau2 = next;
  }
  // The likelihood can peak at zero while the iteration stops just above it.
  return logLikelihood(0) >= logLikelihood(tau2) ? 0 : tau2;
}

function tau2Interval(effects: readonly Effect[], level: number): [number, number] {
  const df = effects.length - 1;
  const alpha = 1 - level;
  const at = (target: number) => {
    if (cochranQ(effects) <= target) return 0;
    let high = 1;
    while (cochranQ(effects, high) > target && high < 1e12) high *= 4;
    return findRoot((t) => cochranQ(effects, t) - target, 0, high, 1e-12);
  };
  return [at(chiSquareQuantile(1 - alpha / 2, df)), at(chiSquareQuantile(alpha / 2, df))];
}

function heterogeneityOf(effects: readonly Effect[], q: number, tau2: number, level: number, fromTau: boolean): Heterogeneity | null {
  const df = effects.length - 1;
  if (df < 1) return null;
  const { w, total } = weighted(effects, 0);
  // The "typical" sampling variance, which links tau² to I².
  const typical = (df * total) / (total ** 2 - sum(w.map((x) => x * x)));
  const [tau2Low, tau2High] = tau2Interval(effects, level);
  const share = (t: number) => t / (t + typical);
  return {
    q,
    df,
    p: chiSquareUpper(q, df),
    // With an estimated tau², I² is its share of the total variance; a common-
    // effect analysis uses the classic (Q - df) / Q.
    i2: fromTau ? share(tau2) : Math.max(0, (q - df) / q || 0),
    h2: fromTau ? tau2 / typical + 1 : q / df,
    tau2,
    tau2Low,
    tau2High,
    i2Low: share(tau2Low),
    i2High: share(tau2High)
  };
}

interface MantelHaenszel {
  y: number;
  se: number;
  weights: number[];
}

function mantelHaenszel(tables: readonly TwoByTwo[], measure: EffectMeasure): MantelHaenszel | null {
  let P = 0; let Q = 0; let PR = 0; let PSQR = 0; let QS = 0; let R = 0; let S = 0;
  let D = 0;
  const weights: number[] = [];
  for (const { e1, n1, e2, n2 } of tables) {
    const n = n1 + n2;
    const a = e1;
    const b = n1 - e1;
    const c = e2;
    const d = n2 - e2;
    if (measure === 'OR') {
      const p = (a + d) / n;
      const q = (b + c) / n;
      const r = (a * d) / n;
      const s = (b * c) / n;
      R += r; S += s; PR += p * r; PSQR += p * s + q * r; QS += q * s;
      weights.push(s);
    } else if (measure === 'RR') {
      R += (a * n2) / n;
      S += (c * n1) / n;
      P += ((a + c) * n1 * n2) / (n * n) - (a * c) / n;
      weights.push((c * n1) / n);
    } else {
      const w = (n1 * n2) / n;
      Q += w;
      D += (a * n2 - c * n1) / n;
      weights.push(w);
    }
  }
  const total = sum(weights);
  if (!(total > 0)) return null;
  const percent = weights.map((w) => (100 * w) / total);
  if (measure === 'OR') {
    if (!(R > 0 && S > 0)) return null;
    const v = PR / (2 * R * R) + PSQR / (2 * R * S) + QS / (2 * S * S);
    return { y: Math.log(R / S), se: Math.sqrt(v), weights: percent };
  }
  if (measure === 'RR') {
    if (!(R > 0 && S > 0)) return null;
    return { y: Math.log(R / S), se: Math.sqrt(P / (R * S)), weights: percent };
  }
  // Variance by Sato, Greenland & Robins, valid for few large or many small studies.
  const rd = D / Q;
  let u = 0;
  let w = 0;
  for (const { e1, n1, e2, n2 } of tables) {
    const n = n1 + n2;
    u += (n1 * n1 * e2 - n2 * n2 * e1 + (n1 * n2 * (n2 - n1)) / 2) / (n * n);
    w += (e1 * (n2 - e2) + e2 * (n1 - e1)) / (2 * n);
  }
  return { y: rd, se: Math.sqrt((rd * u + w) / (Q * Q)), weights: percent };
}

/** Pools studies. Returns null when there is nothing usable to pool. */
export function pool(effects: readonly Effect[], options: PoolOptions): Pooled | null {
  const { method, level = 0.95, tables, measure = 'OR' } = options;
  const k = effects.length;
  if (k === 0) return null;
  const random = method === 'reml' || method === 'dl' || method === 'pm';
  const z = level === 0.95 ? Z95 : tQuantile(1 - (1 - level) / 2, Infinity);

  if (method === 'mh' && tables) {
    const mh = mantelHaenszel(tables, measure);
    if (!mh) return null;
    const q = k > 1 ? sum(effects.map((e) => (e.y - mh.y) ** 2 / e.v)) : 0;
    const statistic = mh.y / mh.se;
    return {
      method, k, y: mh.y, se: mh.se, low: mh.y - z * mh.se, high: mh.y + z * mh.se, statistic, df: Infinity,
      p: normalTwoSided(statistic), hartungKnapp: false, weights: mh.weights,
      heterogeneity: heterogeneityOf(effects, q, tauDL(effects), level, false), prediction: null
    };
  }

  const tau2 = !random || k < 2 ? 0 : method === 'reml' ? tauREML(effects) : method === 'dl' ? tauDL(effects) : tauPM(effects);
  const { w, total, y } = weighted(effects, tau2);
  if (!Number.isFinite(total) || !(total > 0)) return null;
  const knapp = Boolean(options.hartungKnapp) && random && k > 1;
  const df = knapp ? k - 1 : Infinity;
  const se = knapp
    ? Math.sqrt(sum(effects.map((e, i) => w[i]! * (e.y - y) ** 2)) / (df * total))
    : Math.sqrt(1 / total);
  const critical = knapp ? tQuantile(1 - (1 - level) / 2, df) : z;
  const statistic = y / se;
  let prediction: Pooled['prediction'] = null;
  if (random && k > 2) {
    // t with k - 2 df (Higgins 2009), or k - 1 alongside Hartung-Knapp.
    const t = tQuantile(1 - (1 - level) / 2, knapp ? k - 1 : k - 2);
    const spread = t * Math.sqrt(tau2 + se * se);
    prediction = { low: y - spread, high: y + spread };
  }
  return {
    method, k, y, se, low: y - critical * se, high: y + critical * se, statistic, df,
    p: knapp ? tTwoSided(statistic, df) : normalTwoSided(statistic),
    hartungKnapp: knapp,
    weights: w.map((x) => (100 * x) / total),
    heterogeneity: heterogeneityOf(effects, cochranQ(effects), random ? tau2 : tauDL(effects), level, random),
    prediction
  };
}

export interface SubgroupTest {
  q: number;
  df: number;
  p: number;
}

/** Whether pooled estimates of subgroups differ (test for interaction). */
export function subgroupDifference(groups: readonly { y: number; se: number }[]): SubgroupTest | null {
  const usable = groups.filter((g) => Number.isFinite(g.y) && g.se > 0);
  if (usable.length < 2) return null;
  const q = cochranQ(usable.map((g) => ({ y: g.y, v: g.se * g.se })));
  const df = usable.length - 1;
  return { q, df, p: chiSquareUpper(q, df) };
}

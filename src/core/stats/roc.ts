import { chiSquareUpper, findRoot, integrate, normalCdf, normalQuantile, normalTwoSided, tTwoSided, tQuantile } from './distributions';
import { invertSymmetric, type Matrix, quadratic } from './linear';
import { type Interval, median } from './summary';

// Receiver operating characteristic curves, following the pROC package in R.
// Sensitivity and specificity are fractions, and the points of a curve run
// from "nobody tests positive" to "everybody tests positive".

/** Which end of the scale points to disease. */
export type Direction = 'higher' | 'lower';

export interface RocPoint {
  /** Observed value: this one, or one further towards disease, is a positive test. */
  value: number;
  /** Patients with and without disease who test positive. */
  tp: number;
  fp: number;
  sensitivity: number;
  specificity: number;
}

export interface Roc {
  direction: Direction;
  cases: number;
  controls: number;
  points: RocPoint[];
  auc: number;
  /** Position in `points` at which each patient starts to test positive. */
  caseAt: Int32Array;
  controlAt: Int32Array;
}

/** As pROC: disease goes with higher values unless its median is the lower one. */
export const automaticDirection = (cases: readonly number[], controls: readonly number[]): Direction =>
  (median(controls) <= median(cases) ? 'higher' : 'lower');

/** The empirical curve. Null without at least one patient on each side. */
export function rocCurve(cases: readonly number[], controls: readonly number[], direction: Direction): Roc | null {
  if (!cases.length || !controls.length) return null;
  const sign = direction === 'higher' ? -1 : 1;
  const values = Float64Array.from([...cases, ...controls]).sort();
  if (sign < 0) values.reverse();
  const at = new Map<number, number>();
  const points: RocPoint[] = [{ value: sign < 0 ? Infinity : -Infinity, tp: 0, fp: 0, sensitivity: 0, specificity: 1 }];
  for (const value of values) {
    if (at.has(value)) continue;
    at.set(value, points.length);
    points.push({ value, tp: 0, fp: 0, sensitivity: 0, specificity: 0 });
  }
  const locate = (x: readonly number[]) => Int32Array.from(x, (v) => at.get(v)!);
  const caseAt = locate(cases);
  const controlAt = locate(controls);
  for (const i of caseAt) points[i]!.tp += 1;
  for (const i of controlAt) points[i]!.fp += 1;
  let twiceArea = 0;
  for (let i = 1; i < points.length; i += 1) {
    const point = points[i]!;
    const before = points[i - 1]!;
    twiceArea += point.fp * (2 * before.tp + point.tp);
    point.tp += before.tp;
    point.fp += before.fp;
    point.sensitivity = point.tp / cases.length;
    point.specificity = 1 - point.fp / controls.length;
  }
  return { direction, cases: cases.length, controls: controls.length, points, auc: twiceArea / (2 * cases.length * controls.length), caseAt, controlAt };
}

/** Whether every patient with disease lies beyond every patient without it. */
export const isPerfect = (roc: Roc): boolean => roc.auc === 1;

// --------------------------------------------------- variances of the area

/** DeLong's placements: how each patient compares with those of the other kind. */
function placements(roc: Roc): { cases: number[]; controls: number[] } {
  const { points } = roc;
  return {
    cases: Array.from(roc.caseAt, (i) => 1 - (points[i - 1]!.fp + points[i]!.fp) / (2 * roc.controls)),
    controls: Array.from(roc.controlAt, (i) => (points[i - 1]!.tp + points[i]!.tp) / (2 * roc.cases))
  };
}

const covariance = (x: readonly number[], y: readonly number[], mx: number, my: number): number => {
  let s = 0;
  for (let i = 0; i < x.length; i += 1) s += (x[i]! - mx) * (y[i]! - my);
  return s / (x.length - 1);
};

/**
 * Covariance matrix of the areas under curves measured in the same patients,
 * given in the same order (DeLong, DeLong and Clarke-Pearson 1988).
 */
export function aucCovariance(rocs: readonly Roc[]): Matrix {
  const parts = rocs.map(placements);
  return rocs.map((a, i) => rocs.map((b, j) => {
    if (a.cases < 2 || a.controls < 2) return NaN;
    return covariance(parts[i]!.cases, parts[j]!.cases, a.auc, b.auc) / a.cases
      + covariance(parts[i]!.controls, parts[j]!.controls, a.auc, b.auc) / a.controls;
  }));
}

/** Hanley and McNeil's 1982 standard error, from the area and the numbers alone. */
export function hanleyMcNeilSe(auc: number, cases: number, controls: number): number {
  const q1 = auc / (2 - auc);
  const q2 = (2 * auc * auc) / (1 + auc);
  return Math.sqrt((auc * (1 - auc) + (cases - 1) * (q1 - auc ** 2) + (controls - 1) * (q2 - auc ** 2)) / (cases * controls));
}

export interface AreaInterval extends Interval {
  /** Two-sided P for an area of 0.5, on the same scale as the interval, so that the two always agree. */
  p: number;
}

/**
 * Interval of an area from its standard error, cut off at 0 and 1; `logit`
 * works on the log odds, which keeps it inside by itself. Not defined for a
 * perfect curve, whose standard error is 0.
 */
export function areaInterval(auc: number, se: number, level: number, logit = false): AreaInterval {
  if (!(se > 0) || !(auc > 0) || !(auc < 1)) return { low: NaN, high: NaN, p: NaN };
  const z = normalQuantile((1 + level) / 2);
  if (!logit) return { low: Math.max(0, auc - z * se), high: Math.min(1, auc + z * se), p: normalTwoSided((auc - 0.5) / se) };
  const centre = Math.log(auc / (1 - auc));
  const spread = se / (auc * (1 - auc));
  const back = (x: number) => 1 / (1 + Math.exp(-x));
  return { low: back(centre - z * spread), high: back(centre + z * spread), p: normalTwoSided(centre / spread) };
}

// ------------------------------------------------------- comparing curves

export interface CurveDifference extends Interval {
  difference: number;
  se: number;
  statistic: number;
  /** Degrees of freedom of a t test; Infinity for a z test. */
  df: number;
  p: number;
}

/** Tests a difference between two areas against zero. */
export function testDifference(difference: number, se: number, level: number, df = Infinity): CurveDifference {
  // Two identical curves differ by nothing at all.
  const statistic = se > 0 ? difference / se : difference === 0 ? 0 : NaN;
  const half = tQuantile((1 + level) / 2, df) * se;
  return { difference, se, statistic, df, p: tTwoSided(statistic, df), low: difference - half, high: difference + half };
}

/** Two areas in different patients, with Satterthwaite's degrees of freedom as in pROC. */
export function testIndependent(a: { auc: number; variance: number; n: number }, b: { auc: number; variance: number; n: number }, level: number): CurveDifference {
  const total = a.variance + b.variance;
  const df = total ** 2 / (a.variance ** 2 / (a.n - 1) + b.variance ** 2 / (b.n - 1));
  return testDifference(a.auc - b.auc, Math.sqrt(total), level, df);
}

/** Chi-square test that several areas are all equal, given their covariance matrix. */
export function testAllEqual(areas: readonly number[], v: Matrix): { chi2: number; df: number; p: number } | null {
  // Contrasts with the first area. One that follows from the others, as with
  // a marker entered twice, adds nothing and is left out.
  let inverse: Matrix | null = null;
  const used: number[] = [];
  for (let i = 1; i < areas.length; i += 1) {
    const rows = [...used, i];
    const next = invertSymmetric(rows.map((r) => rows.map((c) => v[r]![c]! - v[r]![0]! - v[0]![c]! + v[0]![0]!)));
    if (!next) continue;
    inverse = next;
    used.push(i);
  }
  if (!inverse) return null;
  const chi2 = quadratic(inverse, used.map((i) => areas[i]! - areas[0]!));
  return { chi2, df: used.length, p: chiSquareUpper(chi2, used.length) };
}

// ----------------------------------------------------------- partial areas

export interface PartialRange {
  axis: 'specificity' | 'sensitivity';
  from: number;
  to: number;
}

const clipFraction = (value: number, a: number, b: number): number => (b > a ? Math.min(1, Math.max(0, (value - a) / (b - a))) : 0);

/** Area under a curve between two specificities, or between two sensitivities. */
export function partialArea(points: readonly Pick<RocPoint, 'sensitivity' | 'specificity'>[], { axis, from, to }: PartialRange): number {
  const [low, high] = axis === 'specificity' ? [1 - to, 1 - from] : [from, to];
  let area = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const [xa, ya, xb, yb] = axis === 'specificity'
      ? [1 - a.specificity, a.sensitivity, 1 - b.specificity, b.sensitivity]
      : [a.sensitivity, a.specificity, b.sensitivity, b.specificity];
    if (xb <= low || xa >= high || xb <= xa) continue;
    const start = clipFraction(low, xa, xb);
    const end = clipFraction(high, xa, xb);
    area += (xb - xa) * (end - start) * (ya + ((start + end) / 2) * (yb - ya));
  }
  return area;
}

/** McClish's correction: 0.5 for a useless test and 1 for a perfect one. Not defined below the diagonal. */
export function correctedPartialArea(area: number, { from, to }: PartialRange): number {
  const lowest = ((1 - from) ** 2 - (1 - to) ** 2) / 2;
  const highest = to - from;
  return area < lowest - 1e-12 ? NaN : (1 + (area - lowest) / (highest - lowest)) / 2;
}

/** Sensitivity at a given specificity, on the line between two points where it falls between them. */
export function sensitivityAt(points: readonly RocPoint[], specificity: number): number {
  let i = 0;
  while (i + 1 < points.length && points[i + 1]!.specificity >= specificity - 1e-12) i += 1;
  const a = points[i]!;
  const b = points[i + 1];
  return b ? a.sensitivity + clipFraction(1 - specificity, 1 - a.specificity, 1 - b.specificity) * (b.sensitivity - a.sensitivity) : a.sensitivity;
}

// ------------------------------------------------------------ smooth curve

/** Straight line on normal-deviate axes: Φ⁻¹(specificity) = intercept + slope × Φ⁻¹(sensitivity). */
export interface Binormal {
  intercept: number;
  slope: number;
}

/**
 * The binormal curve through the points, fitted by least squares as pROC's
 * smooth(method = "binormal") does. Null when the points do not define a
 * curve that rises.
 */
export function fitBinormal(roc: Roc): Binormal | null {
  let n = 0;
  let mx = 0;
  let my = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of roc.points) {
    if (p.tp === 0 || p.tp === roc.cases || p.fp === 0 || p.fp === roc.controls) continue;
    const x = normalQuantile(p.sensitivity);
    const y = normalQuantile(p.specificity);
    n += 1;
    const dx = x - mx;
    mx += dx / n;
    sxx += dx * (x - mx);
    sxy += dx * (y - my) * ((n - 1) / n);
    my += (y - my) / n;
  }
  return binormalLine(n, mx, my, sxx, sxy);
}

export const binormalLine = (n: number, mx: number, my: number, sxx: number, sxy: number): Binormal | null => {
  const slope = sxy / sxx;
  return n >= 2 && sxx > 1e-12 && slope < -1e-6 ? { slope, intercept: my - slope * mx } : null;
};

export const binormalArea = ({ intercept, slope }: Binormal): number => normalCdf(intercept / Math.sqrt(1 + slope ** 2));

export const binormalSensitivity = ({ intercept, slope }: Binormal, specificity: number): number =>
  (specificity >= 1 ? 0 : specificity <= 0 ? 1 : normalCdf((normalQuantile(specificity) - intercept) / slope));

export const binormalSpecificity = ({ intercept, slope }: Binormal, sensitivity: number): number =>
  (sensitivity >= 1 ? 0 : sensitivity <= 0 ? 1 : normalCdf(intercept + slope * normalQuantile(sensitivity)));

export const binormalPartialArea = (fit: Binormal, { axis, from, to }: PartialRange, panels = 8): number =>
  integrate((x) => (axis === 'specificity' ? binormalSensitivity(fit, x) : binormalSpecificity(fit, x)), from, to, panels);

/** Points along a smooth curve, evenly spread along its length rather than along one axis. */
export function binormalPoints(fit: Binormal, count = 160): { sensitivity: number; specificity: number }[] {
  // Sensitivity + (1 − specificity) rises steadily along the curve.
  const at = (z: number) => ({ sensitivity: normalCdf(z), specificity: normalCdf(fit.intercept + fit.slope * z) });
  const out = [{ sensitivity: 0, specificity: 1 }];
  for (let i = 1; i < count; i += 1) {
    const target = (2 * i) / count;
    const z = findRoot((v) => { const p = at(v); return p.sensitivity + 1 - p.specificity - target; }, -40, 40, 1e-6);
    if (Number.isFinite(z)) out.push(at(z));
  }
  return [...out, { sensitivity: 1, specificity: 0 }];
}

// ---------------------------------------------------------------- cut-offs

export type CutoffRule =
  | { method: 'youden' | 'topleft' }
  | { method: 'sensitivity' | 'specificity'; target: number }
  | { method: 'value'; value: number };

export interface Cutoff extends RocPoint {
  /** Other observed values that do equally well by the same rule. */
  ties: number[];
}

/** Finds the cut-off that a rule picks. Null when none of the observed values will do. */
export function chooseCutoff(roc: Roc, rule: CutoffRule): Cutoff | null {
  const { points, cases, controls } = roc;
  if (rule.method === 'value') {
    let last = points[0]!;
    for (const p of points) if (roc.direction === 'higher' ? p.value >= rule.value : p.value <= rule.value) last = p;
    return { ...last, value: rule.value, ties: [] };
  }
  // Counting everybody or nobody as positive is not a test.
  const candidates = points.slice(1).filter((p) => p.tp < cases || p.fp < controls);
  const distance = (p: RocPoint) => (p.fp / controls) ** 2 + (1 - p.tp / cases) ** 2;
  // Larger is better; whole numbers where possible, so that ties are exact.
  const score = (p: RocPoint): number => {
    switch (rule.method) {
      case 'youden': return p.tp * controls - p.fp * cases;
      case 'topleft': return -distance(p);
      case 'sensitivity': return p.sensitivity >= rule.target - 1e-12 ? -p.fp * (cases + 1) + p.tp : NaN;
      case 'specificity': return p.specificity >= rule.target - 1e-12 ? p.tp * (controls + 1) - p.fp : NaN;
    }
  };
  let best: RocPoint[] = [];
  let highest = -Infinity;
  for (const p of candidates) {
    const s = score(p);
    if (Number.isNaN(s)) continue;
    if (s > highest + 1e-12) { highest = s; best = [p]; } else if (Math.abs(s - highest) <= 1e-12) best.push(p);
  }
  if (!best.length) return null;
  const chosen = best.reduce((a, b) => (distance(b) < distance(a) - 1e-12 ? b : a));
  return { ...chosen, ties: best.filter((p) => p !== chosen).map((p) => p.value) };
}

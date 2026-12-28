import { normalCdf, normalQuantile, seededRandom } from './distributions';
import {
  type Binormal, binormalArea, binormalLine, binormalPartialArea, correctedPartialArea, partialArea, type PartialRange, type Roc
} from './roc';

// Bootstrap for the parts of a ROC analysis that have no formula: the band
// around the curve, partial areas and smoothed curves. Patients with and
// without disease are drawn separately, as in pROC, and curves measured in the
// same patients are drawn together, so that they can be compared.

export interface RocBootstrapOptions {
  replicates: number;
  seed: number;
  /** Use the binormal curve instead of the empirical one. */
  smooth: boolean;
  /** Part of the area to work out, or null for the whole area. */
  partial: (PartialRange & { corrected: boolean }) | null;
  /** Specificities at which to follow the sensitivity; empty for none. */
  specificities: readonly number[];
}

export interface RocBootstrap {
  /** One value per replicate, for every curve. NaN where a resample gave no curve. */
  areas: Float64Array[];
  /** For every curve and specificity: the replicates in rising order. Normal deviates for a smooth curve. */
  sensitivities: Float64Array[][];
  smooth: boolean;
}

/** As many replicates as wanted, or fewer when the data are so large that the app would stall. */
export const affordableReplicates = (wanted: number, patients: number, curves: number): number =>
  Math.min(wanted, Math.max(500, Math.floor(10e6 / Math.max(1, patients * curves) / 100) * 100));

/** The area that the options ask for, from a curve or its smooth version. */
export function areaOf(points: Roc['points'], fit: Binormal | null, partial: RocBootstrapOptions['partial'], smooth: boolean, panels?: number): number {
  if (smooth && !fit) return NaN;
  if (!partial) {
    if (fit && smooth) return binormalArea(fit);
    return partialArea(points, { axis: 'specificity', from: 0, to: 1 });
  }
  const area = smooth ? binormalPartialArea(fit!, partial, panels) : partialArea(points, partial);
  return partial.corrected ? correctedPartialArea(area, partial) : area;
}

const deviates = (n: number): Float64Array => Float64Array.from({ length: n + 1 }, (_, k) => normalQuantile(k / n));

export function bootstrapRocs(rocs: readonly Roc[], options: RocBootstrapOptions): RocBootstrap {
  const { replicates, smooth, partial, specificities } = options;
  const first = rocs[0]!;
  const m = first.cases;
  const n = first.controls;
  const random = seededRandom(options.seed);
  const casesDrawn = new Int32Array(m);
  const controlsDrawn = new Int32Array(n);
  const order = specificities.map((_, i) => i).sort((a, b) => specificities[b]! - specificities[a]!);
  // Compared as numbers of false positives, which are whole for the points of a curve.
  const wanted = order.map((i) => (1 - specificities[i]!) * n + 1e-9);
  const zCase = smooth ? deviates(m) : null;
  const zControl = smooth ? deviates(n) : null;
  const zSpecificity = specificities.map((s) => normalQuantile(s));

  const areas = rocs.map(() => new Float64Array(replicates));
  const sensitivities: Float64Array[][] = rocs.map(() => specificities.map(() => new Float64Array(replicates)));
  const counts = rocs.map((r) => ({ tp: new Int32Array(r.points.length), fp: new Int32Array(r.points.length) }));

  for (let b = 0; b < replicates; b += 1) {
    for (let i = 0; i < m; i += 1) casesDrawn[i] = Math.floor(random() * m);
    for (let i = 0; i < n; i += 1) controlsDrawn[i] = Math.floor(random() * n);
    rocs.forEach((roc, c) => {
      const { tp, fp } = counts[c]!;
      tp.fill(0);
      fp.fill(0);
      for (let i = 0; i < m; i += 1) tp[roc.caseAt[casesDrawn[i]!]!]! += 1;
      for (let i = 0; i < n; i += 1) fp[roc.controlAt[controlsDrawn[i]!]!]! += 1;
      let twiceArea = 0;
      for (let i = 1; i < tp.length; i += 1) {
        twiceArea += fp[i]! * (2 * tp[i - 1]! + tp[i]!);
        tp[i]! += tp[i - 1]!;
        fp[i]! += fp[i - 1]!;
      }

      if (smooth) {
        const fit = resampledBinormal(tp, fp, m, n, zCase!, zControl!);
        areas[c]![b] = areaOf([], fit, partial, true, 1);
        specificities.forEach((_, i) => {
          sensitivities[c]![i]![b] = fit ? (zSpecificity[i]! - fit.intercept) / fit.slope : NaN;
        });
        return;
      }
      if (partial) {
        const points = Array.from(tp, (t, i) => ({ value: 0, tp: t, fp: fp[i]!, sensitivity: t / m, specificity: 1 - fp[i]! / n }));
        areas[c]![b] = areaOf(points, null, partial, false);
      } else {
        areas[c]![b] = twiceArea / (2 * m * n);
      }
      let at = 0;
      for (let k = 0; k < order.length; k += 1) {
        const target = wanted[k]!;
        while (at + 1 < fp.length && fp[at + 1]! <= target) at += 1;
        let value = tp[at]! / m;
        // Between two points the curve is a straight line.
        if (at + 1 < fp.length && target - 1e-9 > fp[at]!) {
          value += ((target - 1e-9 - fp[at]!) / (fp[at + 1]! - fp[at]!)) * ((tp[at + 1]! - tp[at]!) / m);
        }
        sensitivities[c]![order[k]!]![b] = value;
      }
    });
  }
  for (const curve of sensitivities) for (let i = 0; i < curve.length; i += 1) curve[i] = tidy(curve[i]!);
  return { areas, sensitivities, smooth };
}

function resampledBinormal(tp: Int32Array, fp: Int32Array, m: number, n: number, zCase: Float64Array, zControl: Float64Array): Binormal | null {
  let count = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 1; i < tp.length; i += 1) {
    if (tp[i] === tp[i - 1] && fp[i] === fp[i - 1]) continue;
    if (tp[i] === 0 || tp[i] === m || fp[i] === 0 || fp[i] === n) continue;
    const x = zCase[tp[i]!]!;
    const y = zControl[n - fp[i]!]!;
    count += 1;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  if (count < 2) return null;
  const mx = sx / count;
  const my = sy / count;
  return binormalLine(count, mx, my, sxx - count * mx * mx, sxy - count * mx * my);
}

/** Rising order, without the resamples that gave no curve. */
const tidy = (values: Float64Array): Float64Array => values.filter((v) => !Number.isNaN(v)).sort();

const sortedQuantile = (sorted: Float64Array, p: number): number => {
  if (!sorted.length) return NaN;
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  const a = sorted[low]!;
  const b = sorted[Math.min(low + 1, sorted.length - 1)]!;
  return a === b ? a : a + (at - low) * (b - a);
};

/** Percentile interval of the area under one of the curves. */
export function bootstrapInterval(result: RocBootstrap, curve: number, level: number): { low: number; high: number } {
  const sorted = tidy(result.areas[curve]!);
  return { low: sortedQuantile(sorted, (1 - level) / 2), high: sortedQuantile(sorted, (1 + level) / 2) };
}

/** Band of sensitivities at each of the specificities asked for. */
export function bootstrapBand(result: RocBootstrap, curve: number, level: number): { low: number; high: number }[] {
  // Percentiles do not mind the change of scale, so only they are changed back.
  const back = result.smooth ? normalCdf : (x: number) => x;
  return result.sensitivities[curve]!.map((sorted) => ({
    low: back(sortedQuantile(sorted, (1 - level) / 2)), high: back(sortedQuantile(sorted, (1 + level) / 2))
  }));
}

/** Covariance matrix of the areas, over the resamples in which every curve exists. */
export function bootstrapCovariance(result: RocBootstrap): number[][] {
  const { areas } = result;
  const usable: number[] = [];
  for (let b = 0; b < (areas[0]?.length ?? 0); b += 1) if (areas.every((a) => !Number.isNaN(a[b]!))) usable.push(b);
  const means = areas.map((a) => usable.reduce((s, b) => s + a[b]!, 0) / usable.length);
  return areas.map((x, i) => areas.map((y, j) =>
    usable.reduce((s, b) => s + (x[b]! - means[i]!) * (y[b]! - means[j]!), 0) / (usable.length - 1)));
}

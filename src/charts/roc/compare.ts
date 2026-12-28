import { aucCovariance, type CurveDifference, fitBinormal, type Roc, testAllEqual, testDifference, testIndependent } from '@core/stats/roc';
import { affordableReplicates, areaOf, bootstrapCovariance } from '@core/stats/rocBootstrap';
import { holm } from '@core/stats/summary';
import type { RocCurveResult } from './compute';
import { type CurveData, curveOver, samePatients } from './data';
import { bootstrap, type PartialArea, REPLICATES } from './resample';
import type { RocSpec } from './spec';

export interface CurvePair {
  a: string;
  b: string;
  test: CurveDifference;
  /** Holm-adjusted over the pairs tested. */
  adjusted: number;
  /** The same patients had both tests. */
  paired: boolean;
}

export interface Comparisons {
  method: 'delong' | 'bootstrap';
  /** That all curves have the same area; for two curves this is their own test. */
  overall: { p: number; chi2: number | null; df: number } | null;
  pairs: CurvePair[];
  used: number;
  leftOut: number;
  replicates: number | null;
}

/** Areas and their covariances among patients who had every one of these tests. */
interface Block {
  areas: number[];
  covariance: number[][];
  patients: number;
  dropped: number;
}

export function compareCurves(curves: readonly RocCurveResult[], spec: RocSpec, partial: PartialArea | null): Comparisons {
  const smooth = spec.curve === 'smooth';
  const resampling = smooth || partial !== null;
  let replicates: number | null = null;

  const block = (members: readonly CurveData[]): Block => {
    const first = members[0]!;
    const complete = members.every((d) => samePatients(d, first));
    const keep = (rows: 'cases' | 'controls') => {
      const all = [...new Set(members.flatMap((d) => d[rows]))].sort((a, b) => a - b);
      return { rows: complete ? first[rows] : all.filter((i) => members.every((d) => d.values[i] !== null)), total: all.length };
    };
    const [cases, controls] = [keep('cases'), keep('controls')];
    const patients = cases.rows.length + controls.rows.length;
    const dropped = cases.total + controls.total - patients;
    const rocs = members.map((d) => (complete ? curves.find((c) => c.data === d)!.roc : curveOver(d, cases.rows, controls.rows)));
    if (rocs.includes(null)) return { areas: members.map(() => NaN), covariance: members.map(() => members.map(() => NaN)), patients, dropped };
    const usable = rocs as Roc[];
    if (!resampling) return { areas: usable.map((r) => r.auc), covariance: aucCovariance(usable), patients, dropped };
    replicates = affordableReplicates(REPLICATES, patients, usable.length);
    const run = bootstrap(usable, spec, [], replicates);
    return {
      areas: usable.map((r) => areaOf(r.points, smooth ? fitBinormal(r) : null, partial, smooth)),
      covariance: bootstrapCovariance(run), patients, dropped
    };
  };

  // Curves of different groups of patients are independent of each other.
  const groups = [...new Set(curves.map((c) => c.data.group))].map((group) => curves.filter((c) => c.data.group === group).map((c) => c.data));
  const blocks = groups.map(block);
  const place = curves.map((c) => {
    const g = groups.findIndex((members) => members.includes(c.data));
    return { g, i: groups[g]!.indexOf(c.data) };
  });

  const pairs: CurvePair[] = [];
  curves.forEach((a, i) => curves.forEach((b, j) => {
    if (j <= i || (spec.comparison === 'reference' && i > 0)) return;
    const paired = a.data.group === b.data.group;
    let test: CurveDifference;
    if (paired) {
      const whole = blocks[place[i]!.g]!;
      // With missing values, a pair keeps the patients that a third test would cost it.
      const own = whole.dropped && groups[place[i]!.g]!.length > 2 ? block([a.data, b.data]) : null;
      const from = own ?? whole;
      const [p, q] = own ? [0, 1] : [place[i]!.i, place[j]!.i];
      const v = from.covariance;
      test = testDifference(from.areas[p]! - from.areas[q]!, Math.sqrt(Math.max(0, v[p]![p]! + v[q]![q]! - 2 * v[p]![q]!)), spec.level);
    } else {
      const side = (c: RocCurveResult, at: { g: number; i: number }) => ({
        auc: blocks[at.g]!.areas[at.i]!, variance: blocks[at.g]!.covariance[at.i]![at.i]!, n: c.roc.cases + c.roc.controls
      });
      const [one, two] = [side(a, place[i]!), side(b, place[j]!)];
      test = resampling ? testDifference(one.auc - two.auc, Math.sqrt(one.variance + two.variance), spec.level) : testIndependent(one, two, spec.level);
    }
    pairs.push({ a: a.name, b: b.name, test, adjusted: NaN, paired });
  }));
  holm(pairs.map((p) => p.test.p)).forEach((p, i) => { pairs[i]!.adjusted = p; });

  let overall: Comparisons['overall'] = null;
  if (curves.length === 2) overall = { p: pairs[0]!.test.p, chi2: null, df: pairs[0]!.test.df };
  else {
    const areas = place.map(({ g, i }) => blocks[g]!.areas[i]!);
    const v = place.map((a) => place.map((b) => (a.g === b.g ? blocks[a.g]!.covariance[a.i]![b.i]! : 0)));
    overall = testAllEqual(areas, v);
  }
  return {
    method: resampling ? 'bootstrap' : 'delong', overall, pairs,
    used: blocks.reduce((s, b) => s + b.patients, 0), leftOut: blocks.reduce((s, b) => s + b.dropped, 0), replicates
  };
}

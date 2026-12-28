import { fingerprint, remember } from '@core/stats/cache';
import type { PartialRange, Roc } from '@core/stats/roc';
import { affordableReplicates, bootstrapRocs, type RocBootstrap, type RocBootstrapOptions } from '@core/stats/rocBootstrap';
import { type CurveData, samePatients } from './data';
import type { RocSpec } from './spec';

// Runs the bootstrap where it is needed, and only when the data have changed.

export const REPLICATES = 2000;
const SEED = 20260;

export type PartialArea = PartialRange & { corrected: boolean };

/** The part of the area asked for; null for the whole area, or when the limits make no sense. */
export const partialRange = (spec: RocSpec): PartialArea | null =>
  (spec.area === 'partial' && spec.partialTo - spec.partialFrom > 1e-6
    ? { axis: spec.partialAxis, from: spec.partialFrom, to: spec.partialTo, corrected: spec.partialCorrected } : null);

export function bootstrap(rocs: readonly Roc[], spec: RocSpec, specificities: readonly number[], replicates: number): RocBootstrap {
  const options: RocBootstrapOptions = { replicates, seed: SEED, smooth: spec.curve === 'smooth', partial: partialRange(spec), specificities };
  // Resampling sees only the order of the patients, so that is what counts.
  const key = `roc ${JSON.stringify({ ...options, specificities: specificities.length })} ${
    rocs.map((r) => `${fingerprint(r.caseAt)} ${fingerprint(r.controlAt)}`).join(' ')}`;
  return remember(key, () => bootstrapRocs(rocs, options));
}

export interface Resampled {
  /** For each curve, the run it was part of and its place in it. */
  of: { result: RocBootstrap; index: number }[];
  replicates: number;
}

/** Curves of the same patients share a run, so that they can be compared later at no cost. */
export function resample(rocs: readonly Roc[], data: readonly CurveData[], spec: RocSpec, specificities: readonly number[]): Resampled {
  const sets: number[][] = [];
  data.forEach((d, i) => {
    const set = sets.find((s) => samePatients(data[s[0]!]!, d));
    if (set) set.push(i); else sets.push([i]);
  });
  const patients = data.reduce((a, d) => Math.max(a, d.cases.length + d.controls.length), 0);
  const replicates = affordableReplicates(REPLICATES, patients, rocs.length);
  const of: Resampled['of'] = [];
  for (const set of sets) {
    const result = bootstrap(set.map((i) => rocs[i]!), spec, specificities, replicates);
    set.forEach((i, index) => { of[i] = { result, index }; });
  }
  return { of, replicates };
}

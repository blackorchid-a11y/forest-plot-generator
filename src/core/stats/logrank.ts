import { chiSquareUpper } from './distributions';
import { invertSymmetric, type Matrix, quadratic } from './linear';
import type { Patient } from './survival';

// The log-rank test and its weighted relatives, for any number of groups,
// with strata and late entry. Without weights and with "peto" this is
// survdiff() in R's survival package (rho = 0 and 1).

/** Numbers at risk and with the event in each group, at one time when events happened. */
export interface EventTime {
  time: number;
  atRisk: number[];
  events: number[];
}

/** One list of event times per stratum: all that the tests and the Cox model need. */
export type EventTable = EventTime[][];

export function eventTable(patients: readonly Patient[], groups: number, isEvent = (p: Patient) => p.event > 0): EventTable {
  const strata = new Map<number, Patient[]>();
  for (const p of patients) {
    const list = strata.get(p.stratum);
    if (list) list.push(p); else strata.set(p.stratum, [p]);
  }
  return [...strata.values()].map((own) => {
    const exits = [...own].sort((a, b) => a.time - b.time);
    const entries = [...own].sort((a, b) => a.start - b.start);
    const atRisk = new Array<number>(groups).fill(0);
    const table: EventTime[] = [];
    let entered = 0;
    for (let i = 0; i < exits.length;) {
      const { time } = exits[i]!;
      for (; entered < entries.length && entries[entered]!.start < time; entered += 1) atRisk[entries[entered]!.group]! += 1;
      const before = [...atRisk];
      const events = new Array<number>(groups).fill(0);
      let any = false;
      for (; i < exits.length && exits[i]!.time === time; i += 1) {
        const p = exits[i]!;
        atRisk[p.group]! -= 1;
        if (isEvent(p)) {
          events[p.group]! += 1;
          any = true;
        }
      }
      if (any) table.push({ time, atRisk: before, events });
    }
    return table;
  });
}

export const total = (x: readonly number[]): number => x.reduce((a, b) => a + b, 0);
const zeros = (k: number): Matrix => Array.from({ length: k }, () => new Array<number>(k).fill(0));

/**
 * What each death counts for. "gehan" and "tarone" weight by (the root of) the
 * number at risk, "peto" by the pooled survival just before the death.
 */
export type RankWeight = 'logrank' | 'gehan' | 'tarone' | 'peto';

export interface RankTest {
  chi2: number;
  df: number;
  p: number;
  /** Weighted observed and expected events of every group. */
  observed: number[];
  expected: number[];
}

/**
 * Compares the groups, or with `scores` tests for a trend across them (the
 * same test as survminer's and Stata's). Null when the groups were never at
 * risk at the same time, so that there is nothing to compare.
 */
export function rankTest(table: EventTable, weight: RankWeight = 'logrank', scores?: readonly number[]): RankTest | null {
  const k = Math.max(0, ...table.map((t) => t[0]?.atRisk.length ?? 0));
  const observed = new Array<number>(k).fill(0);
  const expected = new Array<number>(k).fill(0);
  const v = zeros(k);
  for (const stratum of table) {
    let survival = 1;
    for (const { atRisk, events } of stratum) {
      const n = total(atRisk);
      const d = total(events);
      const w = weight === 'gehan' ? n : weight === 'tarone' ? Math.sqrt(n) : weight === 'peto' ? survival : 1;
      const spread = n > 1 ? (w * w * d * (n - d)) / (n - 1) : 0;
      for (let i = 0; i < k; i += 1) {
        const share = atRisk[i]! / n;
        observed[i]! += w * events[i]!;
        expected[i]! += w * d * share;
        for (let j = 0; j < k; j += 1) v[i]![j]! += spread * share * ((i === j ? 1 : 0) - atRisk[j]! / n);
      }
      survival *= 1 - d / n;
    }
  }
  const difference = observed.map((o, i) => o - expected[i]!);
  let chi2: number;
  let df = 1;
  if (scores) {
    const variance = quadratic(v, scores);
    if (!(variance > 1e-12)) return null;
    chi2 = total(difference.map((u, i) => u * scores[i]!)) ** 2 / variance;
  } else {
    // The differences add up to 0, so one group is left out.
    const kept = expected.map((_, i) => i).filter((i) => expected[i]! > 0).slice(1);
    const inverse = kept.length ? invertSymmetric(kept.map((i) => kept.map((j) => v[i]![j]!))) : null;
    if (!inverse) return null;
    chi2 = quadratic(inverse, kept.map((i) => difference[i]!));
    df = kept.length;
  }
  return { chi2, df, p: chiSquareUpper(chi2, df), observed, expected };
}

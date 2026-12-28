import { type CoxFit, comparable, evaluate, type HazardRatio, maximise, type RatioOptions, wald } from './cox';
import { chiSquareUpper } from './distributions';
import { invertSymmetric, type Matrix, quadratic } from './linear';
import { type EventTable, total } from './logrank';
import { type CurvePoint, type IntervalOptions, type Patient, probabilityInterval, type TimePoint, timeline, zFor } from './survival';

// Competing risks: cumulative incidence, Gray's test and the Fine-Gray model,
// matching cuminc() and crr() in R's cmprsk package. `kind` is the event of
// interest; every other kind of event competes with it.

/** Patients with the event of interest as 1, any other as 2 and censoring as 0. */
const focus = (patients: readonly Patient[], kind: number): Patient[] =>
  patients.map((p) => ({ ...p, event: p.event === 0 ? 0 : p.event === kind ? 1 : 2 }));

/** Variance is smaller when several events share a time, as for sampling without replacement. */
const tied = (events: number, atRisk: number): number => (events > 1 ? 1 - (events - 1) / (atRisk - 1) : 1);

/**
 * The Aalen-Johansen estimate of the probability of having had the event of
 * interest, with the variance cuminc() gives. Late entry is allowed, although
 * cuminc() has no such option: only the numbers at risk change.
 */
export function cumulativeIncidence(patients: readonly Patient[], kind: number, { level = 0.95, type = 'loglog' }: IntervalOptions = {}): CurvePoint[] {
  let free = 1;
  let f = 0;
  // Each event at an earlier time s adds w (u - F(t) v)^2, so three running sums do.
  const sums = [0, 0, 0] as [number, number, number];
  const add = (w: number, u: number, v: number) => {
    sums[0] += w * u * u;
    sums[1] += w * u * v;
    sums[2] += w * v * v;
  };
  return timeline(focus(patients, kind), 2).map(({ time, atRisk, events, censored }) => {
    const [own, other] = events as [number, number];
    const before = free;
    free = own + other === atRisk ? 0 : before * (1 - (own + other) / atRisk);
    f += (before * own) / atRisk;
    const w = (before / atRisk) ** 2;
    const v = free > 0 ? 1 / free : 0;
    if (own > 0) add(w * own * tied(own, atRisk), 1 + f * v, v);
    if (other > 0 && free > 0) add(w * other * tied(other, atRisk), f * v, v);
    const se = Math.sqrt(Math.max(0, sums[0] - 2 * f * sums[1] + f * f * sums[2]));
    const [low, high] = f > 0 ? probabilityInterval(f, se / f, zFor(level), type) : [0, 0];
    return { time, atRisk, events: own, censored, value: f, se, low, high };
  });
}

const byStratum = (patients: readonly Patient[]): Patient[][] =>
  [...new Set(patients.map((p) => p.stratum))].map((stratum) => patients.filter((p) => p.stratum === stratum));
const square = (k: number): Matrix => Array.from({ length: k }, () => new Array<number>(k).fill(0));
const each = <T>(k: number, f: (g: number) => T): T[] => Array.from({ length: k }, (_, g) => f(g));

/** Numbers per group at every distinct time of one stratum. */
function groupTimeline(patients: readonly Patient[], groups: number): { time: number; atRisk: number[]; own: number[]; other: number[]; censored: number[] }[] {
  const lines = each(groups, (g) => timeline(patients.filter((p) => p.group === g), 2));
  const next = new Array<number>(groups).fill(0);
  const times = [...new Set(patients.map((p) => p.time))].sort((a, b) => a - b);
  return times.map((time) => {
    const now = lines.map((l, g): TimePoint | undefined => {
      const point = l[next[g]!];
      return point?.time === time ? (next[g]! += 1, point) : point && { ...point, events: [0, 0], censored: 0 };
    });
    return {
      time, atRisk: now.map((p) => p?.atRisk ?? 0), own: now.map((p) => p?.events[0] ?? 0), other: now.map((p) => p?.events[1] ?? 0),
      censored: now.map((p) => p?.censored ?? 0)
    };
  });
}

/**
 * Gray's test (Annals of Statistics 1988; 16: 1141-54) for equal cumulative
 * incidence in all groups. Patients with a competing event stay in the
 * comparison through an adjusted number at risk, n (1 - F) / S. Null when the
 * groups cannot be compared. Not valid with late entry.
 */
export function grayTest(patients: readonly Patient[], groups: number, kind: number): { chi2: number; df: number; p: number } | null {
  const score = new Array<number>(groups).fill(0);
  const variance = square(groups);
  const present = new Array<boolean>(groups).fill(false);
  for (const own of byStratum(focus(patients, kind))) {
    const free = new Array<number>(groups).fill(1);
    const f = new Array<number>(groups).fill(0);
    let pooled = 0;
    const c = square(groups);
    // Per event time: what one event in group k adds to the score of group i,
    // kept until the whole of `c` is known.
    const steps: { a: Matrix; c: Matrix; left: number[]; main: number[]; competing: number[] }[] = [];
    for (const { atRisk, own: d1, other: d2 } of groupTimeline(own, groups)) {
      const events = total(d1);
      if (events + total(d2) === 0) continue;
      const adjusted = atRisk.map((n, g) => (n > 0 ? n / free[g]! : 0));
      const all = total(adjusted);
      const expected = adjusted.map((r, g) => r * (1 - f[g]!));
      const share = events / total(expected);
      const step = events / all;
      const after = pooled + step;
      const a = each(groups, (i) => each(groups, (j) => adjusted[i]! * ((i === j ? 1 : 0) - adjusted[j]! / all)));
      const freeAfter = free.map((s, g) => (atRisk[g]! > 0 ? (s * (atRisk[g]! - d1[g]! - d2[g]!)) / atRisk[g]! : s));
      for (let i = 0; i < groups; i += 1) {
        if (events > 0) {
          score[i]! += d1[i]! - share * expected[i]!;
          if (atRisk[i]! > 0) present[i] = true;
        }
        for (let j = 0; j < groups; j += 1) c[i]![j]! += (a[i]![j]! * step) / (1 - pooled);
      }
      steps.push({
        a, c: c.map((row) => [...row]),
        left: freeAfter.map((s) => (s > 0 ? (1 - after) / s : 0)),
        main: free.map((s, k) => (atRisk[k]! > 0 && events > 0 ? (s * step * (events > 1 ? 1 - (events - 1) / (all * s - 1) : 1)) / atRisk[k]! : 0)),
        competing: free.map((s, k) => (freeAfter[k]! > 0 && d2[k]! > 0 ? ((s / atRisk[k]!) ** 2) * d2[k]! * tied(d2[k]!, atRisk[k]!) : 0))
      });
      atRisk.forEach((n, g) => { if (n > 0) f[g]! += (free[g]! * d1[g]!) / n; });
      freeAfter.forEach((s, g) => { free[g] = s; });
      pooled = after;
    }
    for (const step of steps) {
      for (let k = 0; k < groups; k += 1) {
        const [w1, w2, left] = [step.main[k]!, step.competing[k]!, step.left[k]!];
        if (w1 === 0 && w2 === 0) continue;
        const later = each(groups, (i) => c[i]![k]! - step.c[i]![k]!);
        const own1 = later.map((x, i) => step.a[i]![k]! + (1 - left) * x);
        for (let i = 0; i < groups; i += 1) {
          for (let j = 0; j < groups; j += 1) variance[i]![j]! += w1 * own1[i]! * own1[j]! + w2 * left * left * later[i]! * later[j]!;
        }
      }
    }
  }
  const kept = each(groups, (g) => g).filter((g) => present[g]).slice(1);
  const inverse = kept.length ? invertSymmetric(kept.map((i) => kept.map((j) => variance[i]![j]!))) : null;
  if (!inverse) return null;
  const chi2 = quadratic(inverse, kept.map((i) => score[i]!));
  return { chi2, df: kept.length, p: chiSquareUpper(chi2, kept.length) };
}

interface WeightedStratum {
  patients: Patient[];
  lines: ReturnType<typeof groupTimeline>;
  /** Chance of still being uncensored just before each time. */
  uncensored: number[];
  /** Sum of 1 / uncensored over earlier competing events, per time and group. */
  carried: number[][];
}

/** Risk sets in which patients with a competing event stay, with a weight that falls as others are censored. */
function weigh(patients: Patient[], groups: number): WeightedStratum {
  const lines = groupTimeline(patients, groups);
  let g = 1;
  const carry = new Array<number>(groups).fill(0);
  const uncensored: number[] = [];
  const carried: number[][] = [];
  for (const { atRisk, other, censored } of lines) {
    uncensored.push(g);
    carried.push([...carry]);
    other.forEach((d, k) => { if (d > 0) carry[k]! += d / g; });
    g *= 1 - total(censored) / total(atRisk);
  }
  return { patients, lines, uncensored, carried };
}

const weightedTable = (strata: readonly WeightedStratum[], groups: readonly number[]): EventTable => strata.map(({ lines, uncensored, carried }) =>
  lines.flatMap(({ time, atRisk, own }, t) => {
    const events = groups.map((g) => own[g]!);
    return total(events) > 0 ? [{ time, events, atRisk: groups.map((g) => atRisk[g]! + uncensored[t]! * carried[t]![g]!) }] : [];
  }));

/**
 * Fine and Gray's model (JASA 1999; 94: 496-509): ratios of subdistribution
 * hazards, as crr(). With strata, each has its own baseline and censoring
 * distribution, as in the regularly stratified model of Zhou and colleagues
 * (crrSC). Not valid with late entry.
 */
export function fineGray(patients: readonly Patient[], groups: number, kind: number, { reference = 0, level = 0.95 }: RatioOptions = {}): Pick<CoxFit, 'reference' | 'ratios' | 'missing'> {
  const strata = byStratum(focus(patients, kind)).map((own) => weigh(own, groups));
  const { kept, missing } = comparable(weightedTable(strata, each(groups, (g) => g)), groups, reference);
  const p = kept.length - 1;
  if (p < 1) return { reference, ratios: [], missing };
  const table = weightedTable(strata, kept);
  const fit = maximise(p, (beta) => evaluate(table, beta, 'breslow'));
  const inverse = fit && invertSymmetric(fit.pass.information);
  if (!fit || !inverse) return { reference, ratios: [], missing: [...kept.slice(1), ...missing] };
  // The weights are estimated, so the inverse information alone is not the
  // variance: it goes on both sides of the spread of the patients' residuals.
  const middle = square(p);
  strata.forEach((s, i) => residualSpread(s, table[i]!, kept, fit.beta, middle));
  const covariance = each(p, (i) => each(p, (j) => total(each(p, (a) => inverse[i]![a]! * total(each(p, (b) => middle[a]![b]! * inverse[b]![j]!))))));
  return { reference, missing, ratios: wald(kept, fit.beta, covariance, level).map((r): HazardRatio => ({ ...r, proportional: null })) };
}

/** Adds the outer products of the residuals (eta + psi in the paper) of one stratum. */
function residualSpread({ patients, lines, uncensored, carried }: WeightedStratum, events: EventTable[number], kept: readonly number[], beta: readonly number[], into: Matrix): void {
  const p = into.length;
  const risk = beta.map(Math.exp);
  const means = new Map(events.map(({ time, atRisk, events: d }) => {
    const parts = atRisk.map((n, g) => n * risk[g]!);
    const all = total(parts);
    return [time, { hazard: total(d) / all, mean: parts.slice(1).map((x) => x / all) }];
  }));
  // Running sums of the hazard (index 0) and of hazard times mean, plain and
  // weighted by the chance of being uncensored, up to and including each time.
  const plain: number[][] = [];
  const weighted: number[][] = [];
  const none = new Array<number>(p + 1).fill(0);
  let a = none;
  let b = none;
  lines.forEach(({ time }, t) => {
    const at = means.get(time);
    if (at) {
      const step = [at.hazard, ...at.mean.map((m) => m * at.hazard)];
      a = a.map((x, i) => x + step[i]!);
      b = b.map((x, i) => x + uncensored[t]! * step[i]!);
    }
    plain.push(a);
    weighted.push(b);
  });
  const end = b;
  const isGroup = (g: number, h: number) => (g === h + 1 ? 1 : 0);

  // What estimating the censoring distribution adds: q / pi at every time
  // when somebody was censored, and its running sum.
  const jump: number[][] = [];
  const drift: number[][] = [];
  let running = new Array<number>(p).fill(0);
  lines.forEach(({ atRisk, censored }, t) => {
    const n = total(atRisk);
    const c = total(censored);
    // Events at the same time as the censoring count, as in the paper.
    const before = weighted[t - 1] ?? none;
    const q = each(p, (h) => (c === 0 ? 0 : total(kept.map((g, k) => risk[k]! * carried[t]![g]!
      * (isGroup(k, h) * (end[0]! - before[0]!) - (end[h + 1]! - before[h + 1]!)))) / n));
    running = running.map((x, h) => x + (q[h]! * c) / n);
    jump.push(q);
    drift.push(running);
  });

  const place = new Map(lines.map((l, t) => [l.time, t]));
  for (const patient of patients) {
    const t = place.get(patient.time)!;
    const k = kept.indexOf(patient.group);
    const residual = each(p, (h) => {
      let r = (patient.event === 0 ? jump[t]![h]! : 0) - drift[t]![h]!;
      if (k < 0) return r;
      if (patient.event === 1) r += isGroup(k, h) - means.get(patient.time)!.mean[h]!;
      r -= risk[k]! * (isGroup(k, h) * plain[t]![0]! - plain[t]![h + 1]!);
      if (patient.event === 2) {
        r -= (risk[k]! / uncensored[t]!) * (isGroup(k, h) * (end[0]! - weighted[t]![0]!) - (end[h + 1]! - weighted[t]![h + 1]!));
      }
      return r;
    });
    for (let i = 0; i < p; i += 1) for (let j = 0; j < p; j += 1) into[i]![j]! += residual[i]! * residual[j]!;
  }
}

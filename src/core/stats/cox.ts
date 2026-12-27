import { chiSquareUpper, normalQuantile, normalTwoSided } from './distributions';
import { invertSymmetric, type Matrix, multiply, quadratic } from './linear';
import { type EventTable, eventTable, total } from './logrank';
import { kaplanMeier, type Patient } from './survival';

// The Cox proportional hazards model for groups of patients, with strata and
// late entry: coxph() and cox.zph() in R's survival package. With groups as
// the only variable, the numbers at risk per group are all the model needs, so
// it takes milliseconds however many patients there are.

export type Ties = 'efron' | 'breslow';

export interface GlobalTest {
  chi2: number;
  df: number;
  p: number;
}

export interface HazardRatio {
  /** Index of the group compared with the reference. */
  group: number;
  ratio: number;
  low: number;
  high: number;
  p: number;
  coef: number;
  se: number;
  /** Do the hazards stay proportional? Null when that cannot be tested. */
  proportional: GlobalTest | null;
}

export interface CoxFit {
  reference: number;
  /** One per other group; those that cannot be estimated are missing. */
  ratios: HazardRatio[];
  /** Groups whose ratio is 0 or infinite because of too few events. */
  missing: number[];
  tests: { likelihood: GlobalTest; wald: GlobalTest; score: GlobalTest } | null;
  proportional: GlobalTest | null;
}

interface Pass {
  loglik: number;
  score: number[];
  information: Matrix;
}

const empty = (p: number): Matrix => Array.from({ length: p }, () => new Array<number>(p).fill(0));
const test = (chi2: number, df: number): GlobalTest => ({ chi2, df, p: chiSquareUpper(chi2, df) });

/**
 * Visits every (tied) death with the share of the hazard that each group
 * carries at that moment. Efron's method lets deaths at the same time leave
 * the risk set one after the other; Breslow's keeps all of them in it.
 */
function visit(
  table: EventTable, beta: readonly number[], ties: Ties, each: (share: readonly number[], logHazard: number, time: number) => void
): void {
  const risk = beta.map(Math.exp);
  for (const stratum of table) {
    for (const { time, atRisk, events } of stratum) {
      const deaths = total(events);
      for (let l = 0; l < deaths; l += 1) {
        const gone = ties === 'efron' ? l / deaths : 0;
        const parts = atRisk.map((n, g) => risk[g]! * (n - gone * events[g]!));
        const all = total(parts);
        each(parts.map((x) => x / all), Math.log(all), time);
      }
    }
  }
}

/** Adds the variance of the group indicators under the given shares; group 0 is the reference. */
function addVariance(into: Matrix, share: readonly number[], by = 1): void {
  for (let i = 0; i < into.length; i += 1) {
    for (let j = 0; j < into.length; j += 1) into[i]![j]! += by * share[i + 1]! * ((i === j ? 1 : 0) - share[j + 1]!);
  }
}

/** Log partial likelihood, score and information at given coefficients. */
export function evaluate(table: EventTable, beta: readonly number[], ties: Ties): Pass {
  const p = beta.length - 1;
  const deaths = beta.map((_, g) => total(table.flatMap((s) => s.map((t) => t.events[g]!))));
  const out: Pass = { loglik: total(deaths.map((d, g) => d * beta[g]!)), score: deaths.slice(1), information: empty(p) };
  visit(table, beta, ties, (share, logHazard) => {
    out.loglik -= logHazard;
    for (let i = 0; i < p; i += 1) out.score[i]! -= share[i + 1]!;
    addVariance(out.information, share);
  });
  return out;
}

/** Newton's method, with shorter steps whenever the likelihood would fall. */
export function maximise(p: number, at: (beta: number[]) => Pass): { beta: number[]; pass: Pass } | null {
  let beta = new Array<number>(p + 1).fill(0);
  let pass = at(beta);
  for (let round = 0; round < 60; round += 1) {
    const inverse = invertSymmetric(pass.information);
    if (!inverse) return null;
    let step = multiply(inverse, pass.score);
    let next = pass;
    let candidate = beta;
    for (let halving = 0; halving < 40; halving += 1) {
      candidate = beta.map((b, g) => (g === 0 ? 0 : b + step[g - 1]!));
      next = at(candidate);
      if (next.loglik >= pass.loglik - 1e-12 * Math.abs(pass.loglik)) break;
      step = step.map((s) => s / 2);
    }
    beta = candidate;
    pass = next;
    if (step.every((s) => Math.abs(s) < 1e-10)) return { beta, pass };
  }
  return null;
}

/**
 * Splits the groups into the reference with those that can be compared with it,
 * and the rest. A finite ratio needs a chain of events in both directions: a
 * group without events, or whose events all happened after the other had left,
 * has a ratio of 0 or infinity.
 */
export function comparable(table: EventTable, groups: number, from: number): { kept: number[]; missing: number[] } {
  const beat = empty(groups);
  for (const { atRisk, events } of table.flat()) {
    for (let g = 0; g < groups; g += 1) {
      if (events[g]! > 0) for (let h = 0; h < groups; h += 1) if (atRisk[h]! > 0) beat[g]![h] = 1;
    }
  }
  const reach = (linked: (a: number, b: number) => boolean) => {
    const seen = new Set([from]);
    for (const a of seen) for (let b = 0; b < groups; b += 1) if (linked(a, b)) seen.add(b);
    return seen;
  };
  const out = reach((a, b) => beat[a]![b] === 1);
  const back = reach((a, b) => beat[b]![a] === 1);
  const others = Array.from({ length: groups }, (_, g) => g).filter((g) => g !== from);
  return { kept: [from, ...others.filter((g) => out.has(g) && back.has(g))], missing: others.filter((g) => !out.has(g) || !back.has(g)) };
}

export interface RatioOptions {
  reference?: number;
  level?: number;
}

/** Ratios with Wald intervals from coefficients and their covariance; index 0 of `beta` is the reference. */
export function wald(kept: readonly number[], beta: readonly number[], covariance: Matrix, level: number): Omit<HazardRatio, 'proportional'>[] {
  const z = normalQuantile((1 + level) / 2);
  return kept.slice(1).map((group, i) => {
    const coef = beta[i + 1]!;
    const se = Math.sqrt(covariance[i]![i]!);
    return { group, coef, se, ratio: Math.exp(coef), low: Math.exp(coef - z * se), high: Math.exp(coef + z * se), p: normalTwoSided(coef / se) };
  });
}

/** Hazard ratios of every group against the reference group. */
export function coxGroups(
  patients: readonly Patient[], groups: number, { ties = 'efron', reference = 0, level = 0.95 }: RatioOptions & { ties?: Ties } = {}
): CoxFit {
  const { kept, missing } = comparable(eventTable(patients, groups), groups, reference);
  const p = kept.length - 1;
  const nothing: CoxFit = { reference, ratios: [], missing, tests: null, proportional: null };
  if (p < 1) return nothing;
  // From here on only the comparable groups count, the reference first.
  const own = patients.filter((x) => kept.includes(x.group)).map((x) => ({ ...x, group: kept.indexOf(x.group) }));
  const table = eventTable(own, p + 1);
  const fit = maximise(p, (beta) => evaluate(table, beta, ties));
  const covariance = fit && invertSymmetric(fit.pass.information);
  if (!fit || !covariance) return { ...nothing, missing: [...kept.slice(1), ...missing] };

  const start = evaluate(table, new Array<number>(p + 1).fill(0), ties);
  const inverseAtStart = invertSymmetric(start.information);
  const check = proportionality(own, table, fit.beta, ties, covariance);
  return {
    reference,
    missing,
    ratios: wald(kept, fit.beta, covariance, level).map((r, i) => ({ ...r, proportional: check.each[i]! })),
    // With a group left out these would no longer describe the whole comparison.
    tests: missing.length || !inverseAtStart ? null : {
      likelihood: test(2 * (fit.pass.loglik - start.loglik), p),
      wald: test(quadratic(fit.pass.information, fit.beta.slice(1)), p),
      score: test(quadratic(inverseAtStart, start.score), p)
    },
    proportional: check.all
  };
}

/**
 * Grambsch and Therneau's test for hazard ratios that change with time, as
 * cox.zph(transform = "km") in survival 3: a score test for an interaction
 * between the groups and 1 minus the overall Kaplan-Meier curve.
 */
function proportionality(
  patients: readonly Patient[], table: EventTable, beta: readonly number[], ties: Ties, covariance: Matrix
): { all: GlobalTest | null; each: (GlobalTest | null)[] } {
  const p = beta.length - 1;
  const scale = new Map<number, number>();
  let before = 0;
  for (const point of kaplanMeier(patients)) {
    scale.set(point.time, before);
    before = 1 - point.value;
  }
  const moments = table.flatMap((s) => s.map((t) => ({ g: scale.get(t.time)!, deaths: total(t.events) })));
  const centre = total(moments.map((m) => m.g * m.deaths)) / total(moments.map((m) => m.deaths));

  const score = new Array<number>(p).fill(0);
  const crossed = empty(p);
  const own = empty(p);
  for (const { time, events } of table.flat()) {
    for (let i = 0; i < p; i += 1) score[i]! += (scale.get(time)! - centre) * events[i + 1]!;
  }
  visit(table, beta, ties, (share, _, time) => {
    const g = scale.get(time)! - centre;
    for (let i = 0; i < p; i += 1) score[i]! -= g * share[i + 1]!;
    addVariance(crossed, share, g);
    addVariance(own, share, g * g);
  });
  // What is left of the information once the hazard ratios have been fitted.
  const left = own.map((row, i) => row.map((v, j) => v - total(multiply(covariance, crossed[j]!).map((x, k) => x * crossed[i]![k]!))));
  const inverse = invertSymmetric(left);
  return {
    all: inverse ? test(quadratic(inverse, score), p) : null,
    each: score.map((u, i) => (left[i]![i]! > 1e-10 * Math.max(own[i]![i]!, 1e-300) ? test(u ** 2 / left[i]![i]!, 1) : null))
  };
}

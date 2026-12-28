import { describe, expect, it } from 'vitest';
import { coxGroups, type CoxFit } from '@core/stats/cox';
import { type EventTable, eventTable, rankTest, type RankTest, type RankWeight } from '@core/stats/logrank';
import {
  type IntervalType, kaplanMeier, numberAtRisk, type Patient, pointAt, restrictedMean, reversed, survivalQuantile
} from '@core/stats/survival';
import { bonferroni, holm } from '@core/stats/summary';
import reference from '../reference/survival.json';
import { expectClose } from './close';

type Raw = { time: number[]; status: number[]; group: number[]; stratum: number | number[]; start: number | number[] };
const at = (x: number | number[], i: number): number => (Array.isArray(x) ? x[i]! : x);

/** Patients of a reference data set; groups count from 0. */
const patients = (d: Raw, { late = false, strata = false } = {}): Patient[] => d.time.map((time, i) => ({
  time, event: d.status[i]!, group: d.group[i]! - 1, stratum: strata ? at(d.stratum, i) : 0, start: late ? at(d.start, i) : -Infinity
}));

/** Null in the reference is NA in R: not defined. */
const expectNumber = (actual: number, expected: number | null | undefined, label: string, tolerance = 1e-6) => {
  if (expected === null || expected === undefined) expect(actual, label).toBeNaN();
  else expectClose(actual, expected, tolerance, label);
};

const SETS = ['two', 'four', 'fine', 'half', 'flat'] as const;
const GROUPED = ['two', 'four', 'fine', 'half'] as const;

describe('survival curves match survfit', () => {
  const check = (all: Patient[], curves: (typeof reference)['two']['curves'], name: string, late: boolean) => {
    curves.forEach((r, i) => {
      const own = all.filter((p) => p.group === i);
      const label = `${name} group ${i + 1}`;
      const curve = kaplanMeier(own, { type: 'log' });
      expect(curve.map((p) => p.time)).toEqual(r.time);
      expect(curve.map((p) => p.atRisk)).toEqual(r.risk);
      expect(curve.map((p) => p.events)).toEqual(r.events);
      expect(curve.map((p) => p.censored)).toEqual(r.censored);
      const types: [IntervalType, { low: (number | null)[]; high: (number | null)[] }, number][] =
        [['log', r.log, 0.95], ['loglog', r.loglog, 0.95], ['plain', r.plain, 0.95], ['loglog', r.loglog90, 0.9]];
      for (const [type, bounds, level] of types) {
        kaplanMeier(own, { type, level }).forEach((p, j) => {
          expectClose(p.value, r.surv[j]!, 1e-6, label);
          if (p.value > 0) expectClose(p.se, r.se[j]!, 1e-6, label);
          expectNumber(p.low, bounds.low[j], `${label} ${type} low at ${p.time}`);
          expectNumber(p.high, bounds.high[j], `${label} ${type} high at ${p.time}`);
        });
      }
      (['log', 'loglog', 'plain'] as const).forEach((type, j) => {
        const median = survivalQuantile(kaplanMeier(own, { type }));
        [median.value, median.low, median.high].forEach((v, k) => expectNumber(v, r.medians[j]![k], `${label} median ${type} ${k}`));
      });
      r.ticks.forEach((t, j) => {
        const point = pointAt(curve, t);
        expectNumber(point?.value ?? 1, r.tickSurv[j], `${label} at ${t}`);
        expectNumber(point?.low ?? 1, r.tickLow[j], `${label} low at ${t}`);
        // Between two observed times R gives the risk set of the later one, which with late
        // entry can hold patients who had not joined yet; numberAtRisk counts them only once they have.
        if (!late || r.time.includes(t)) expect(numberAtRisk(own, t), `${label} at risk at ${t}`).toBe(r.tickRisk[j]);
        expect(own.filter((p) => p.event && p.time <= t).length).toBe(r.tickEvents[j]);
      });
      const mean = restrictedMean(curve, r.tau);
      expectClose(mean.value, r.rmst, 1e-6, `${label} restricted mean`);
      expectClose(mean.se, r.rmstSe, 1e-6, `${label} restricted mean se`);
    });
  };
  for (const name of SETS) {
    it(name, () => {
      check(patients(reference[name].data as Raw), reference[name].curves as (typeof reference)['two']['curves'], name, false);
      reference[name].followUp.forEach((r, i) => {
        const q = survivalQuantile(kaplanMeier(reversed(patients(reference[name].data as Raw).filter((p) => p.group === i))));
        [q.value, q.low, q.high].forEach((v, k) => expectNumber(v, (r as (number | null)[])[k], `${name} follow-up ${i} ${k}`));
      });
    });
  }
  for (const name of ['two', 'four', 'fine'] as const) {
    it(`${name}, with late entry`, () => check(patients(reference[name].data as Raw, { late: true }), reference[name].late as (typeof reference)['two']['curves'], name, true));
  }

  it('other quantiles match quantile(survfit)', () => {
    for (const name of ['two', 'four', 'fine'] as const) {
      reference[name].curves.forEach((r, i) => {
        const curve = kaplanMeier(patients(reference[name].data as Raw).filter((p) => p.group === i));
        [0.25, 0.75].forEach((q, j) => {
          const own = survivalQuantile(curve, q);
          expectNumber(own.value, r.quartiles.q[j], `${name} ${i} ${q}`);
          expectNumber(own.low, r.quartiles.low[j], `${name} ${i} ${q} low`);
          expectNumber(own.high, r.quartiles.high[j], `${name} ${i} ${q} high`);
        });
      });
    }
  });
});

describe('tests between curves match survdiff', () => {
  const WEIGHTS: RankWeight[] = ['logrank', 'gehan', 'tarone', 'peto'];
  const same = (actual: RankTest | null, r: { chi2: number; df: number; p: number; observed: number[]; expected: number[] }, label: string) => {
    expectClose(actual?.chi2, r.chi2, 1e-6, label);
    expect(actual!.df).toBe(r.df);
    expectClose(actual!.p, r.p, 1e-6, label);
    actual!.observed.forEach((o, i) => expectClose(o, r.observed[i]!, 1e-6, label));
    actual!.expected.forEach((e, i) => expectClose(e, r.expected[i]!, 1e-6, label));
  };
  for (const name of GROUPED) {
    it(name, () => {
      const data = reference[name].data as Raw;
      const groups = Math.max(...data.group);
      const scores = Array.from({ length: groups }, (_, i) => i + 1);
      const table = (options: { late?: boolean; strata?: boolean } = {}): EventTable => eventTable(patients(data, options), groups);
      for (const w of WEIGHTS) {
        const r = reference[name].tests[w] as (typeof reference)['two']['tests']['logrank'];
        same(rankTest(table(), w), r.plain, `${w} plain`);
        same(rankTest(table(), w, scores), r.trend, `${w} trend`);
        if (!r.strata) continue;
        same(rankTest(table({ strata: true }), w), r.strata, `${w} strata`);
        same(rankTest(table({ strata: true }), w, scores), r.strataTrend, `${w} strata trend`);
        same(rankTest(table({ late: true }), w), r.late, `${w} late`);
        same(rankTest(table({ late: true, strata: true }), w), r.lateStrata, `${w} late strata`);
      }
      const r = reference[name].tests.pairs as unknown as Record<'a' | 'b' | 'p' | 'holm' | 'bonferroni', number | number[]>;
      const p = Array.from({ length: Array.isArray(r.a) ? r.a.length : 1 }, (_, i) => {
        const pair = [at(r.a, i) - 1, at(r.b, i) - 1];
        const own = patients(data).filter((x) => pair.includes(x.group)).map((x) => ({ ...x, group: pair.indexOf(x.group) }));
        return rankTest(eventTable(own, 2))!.p;
      });
      p.forEach((v, i) => expectClose(v, at(r.p, i)));
      holm(p).forEach((v, i) => expectClose(v, at(r.holm, i)));
      bonferroni(p).forEach((v, i) => expectClose(v, at(r.bonferroni, i)));
    });
  }

  it('gives no result when there is nothing to compare', () => {
    const one = (time: number, event: number, group: number, start = -Infinity): Patient => ({ time, event, group, stratum: 0, start });
    expect(rankTest(eventTable([one(1, 0, 0), one(2, 0, 1)], 2))).toBeNull();
    // The second group joined after the first had left.
    expect(rankTest(eventTable([one(1, 1, 0), one(2, 1, 0), one(5, 1, 1, 3), one(6, 1, 1, 3)], 2))).toBeNull();
    expect(rankTest([])).toBeNull();
  });
});

describe('hazard ratios match coxph', () => {
  const same = (fit: CoxFit, r: (typeof reference)['four']['cox']['efron'], label: string) => {
    const list = (x: number | number[]) => (Array.isArray(x) ? x : [x]);
    fit.ratios.forEach((ratio, i) => {
      expectClose(ratio.coef, list(r.coef)[i]!, 1e-6, `${label} coef`);
      expectClose(ratio.se, list(r.se)[i]!, 1e-6, `${label} se`);
      expectClose(ratio.p, list(r.p)[i]!, 1e-6, `${label} p`);
      expectClose(ratio.low, list(r.low)[i]!, 1e-6, `${label} low`);
      expectClose(ratio.high, list(r.high)[i]!, 1e-6, `${label} high`);
      expectClose(ratio.proportional!.chi2, list(r.zphEach)[i]!, 1e-6, `${label} zph ${i}`);
    });
    expect(fit.ratios).toHaveLength(list(r.coef).length);
    expectClose(fit.tests!.likelihood.chi2, r.lr[0]!, 1e-6, `${label} lr`);
    expectClose(fit.tests!.likelihood.p, r.lr[1]!, 1e-6, `${label} lr p`);
    expectClose(fit.tests!.wald.chi2, r.wald, 1e-6, `${label} wald`);
    expectClose(fit.tests!.score.chi2, r.score[0]!, 1e-6, `${label} score`);
    expectClose(fit.proportional!.chi2, r.zph[0]!, 1e-6, `${label} zph`);
    expect(fit.proportional!.df).toBe(r.zph[1]);
    expectClose(fit.proportional!.p, r.zph[2]!, 1e-6, `${label} zph p`);
  };
  for (const name of GROUPED) {
    it(name, () => {
      const data = reference[name].data as Raw;
      const groups = Math.max(...data.group);
      const r = reference[name].cox as (typeof reference)['four']['cox'];
      same(coxGroups(patients(data), groups), r.efron, 'efron');
      same(coxGroups(patients(data), groups, { ties: 'breslow' }), r.breslow, 'breslow');
      same(coxGroups(patients(data), groups, { reference: 1 }), r.reference, 'reference');
      if (!r.strata) return;
      same(coxGroups(patients(data, { strata: true }), groups), r.strata, 'strata');
      same(coxGroups(patients(data, { strata: true }), groups, { ties: 'breslow' }), r.strataBreslow, 'strata breslow');
      same(coxGroups(patients(data, { late: true }), groups), r.late, 'late');
      same(coxGroups(patients(data, { late: true, strata: true }), groups), r.lateStrata, 'late strata');
    });
  }

  it('leaves out a group whose ratio would be infinite, without disturbing the others', () => {
    const data = reference.four.data as Raw;
    const none = patients(data).map((p) => (p.group === 1 ? { ...p, event: 0 } : p));
    const fit = coxGroups(none, 4);
    expect(fit.missing).toEqual([1]);
    expect(fit.tests).toBeNull();
    fit.ratios.forEach((ratio, i) => {
      expectClose(ratio.coef, reference.none.coef[i]!);
      expectClose(ratio.se, reference.none.se[i]!);
    });
    expect(coxGroups(none, 4, { reference: 1 })).toMatchObject({ ratios: [], missing: [0, 2, 3] });
    expectClose(rankTest(eventTable(none, 4))!.chi2, reference.none.logrank.chi2);
    expect(coxGroups([], 2)).toMatchObject({ ratios: [], missing: [1] });
  });
});

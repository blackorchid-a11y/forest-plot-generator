import { describe, expect, it } from 'vitest';
import { cumulativeIncidence, fineGray, grayTest } from '@core/stats/competing';
import { normalQuantile } from '@core/stats/distributions';
import { type Patient, pointAt } from '@core/stats/survival';
import reference from '../reference/competing.json';
import { expectClose } from './close';

type Name = keyof typeof reference;
const at = (x: number | number[], i: number): number => (Array.isArray(x) ? x[i]! : x);
const list = (x: number | number[]): number[] => (Array.isArray(x) ? x : [x]);

const patients = (name: Name, { strata = false, late = false } = {}): Patient[] => {
  const d = reference[name].data;
  return d.time.map((time, i) => ({
    time, event: d.status[i]!, group: d.group[i]! - 1, stratum: strata ? at(d.stratum, i) : 0, start: late ? at(d.start, i) : -Infinity
  }));
};
const groupsOf = (name: Name) => Math.max(...reference[name].data.group);

describe('cumulative incidence matches cuminc', () => {
  for (const name of ['ties', 'fine', 'small'] as const) {
    it(name, () => {
      reference[name].curves.forEach((r, g) => {
        const own = patients(name).filter((p) => p.group === g);
        r.causes.forEach((cause, k) => {
          const curve = cumulativeIncidence(own, cause);
          r.at.forEach((t, i) => {
            const point = pointAt(curve, t);
            const label = `${name} group ${g + 1} cause ${cause} at ${t}`;
            expectClose(point?.value ?? 0, r.est[k]![i]!, 1e-6, label);
            expectClose((point?.se ?? 0) ** 2, r.var[k]![i]!, 1e-6, `${label} var`);
          });
        });
        const late = patients(name, { late: true }).filter((p) => p.group === g);
        r.causes.forEach((cause, k) => {
          const curve = cumulativeIncidence(late, cause);
          list(r.lateAt).forEach((t, i) => expectClose(pointAt(curve, t)!.value, r.late[k]![i]!, 1e-6, `${name} late ${t}`));
        });
      });
    });
  }

  it('has intervals on the log-log scale that stay between 0 and 1', () => {
    const point = pointAt(cumulativeIncidence(patients('ties').filter((p) => p.group === 0), 1), 5)!;
    const half = (normalQuantile(0.975) * point.se) / (point.value * Math.log(point.value));
    expectClose(point.low, point.value ** Math.exp(-half));
    expectClose(point.high, point.value ** Math.exp(half));
    expect(point.low).toBeLessThan(point.value);
    expect(point.high).toBeGreaterThan(point.value);
  });
});

describe('Gray’s test matches cuminc', () => {
  const same = (name: Name, all: Patient[], r: { chi2: number; p: number; df: number }[]) => r.forEach((want, k) => {
    const test = grayTest(all, groupsOf(name), k + 1);
    expectClose(test?.chi2, want.chi2, 1e-6, `${name} cause ${k + 1}`);
    expectClose(test!.p, want.p, 1e-6);
    expect(test!.df).toBe(want.df);
  });
  for (const name of ['ties', 'fine', 'small'] as const) it(name, () => same(name, patients(name), reference[name].gray));
  for (const name of ['ties', 'fine'] as const) it(`${name}, with strata`, () => same(name, patients(name, { strata: true }), reference[name].grayStrata));

  it('gives no result when there is nothing to compare', () => {
    const one = (time: number, event: number, group: number): Patient => ({ time, event, group, stratum: 0, start: -Infinity });
    expect(grayTest([one(1, 2, 0), one(2, 0, 1)], 2, 1)).toBeNull();
    expect(grayTest([one(1, 1, 0), one(2, 0, 0)], 1, 1)).toBeNull();
  });
});

describe('subdistribution hazard ratios match crr', () => {
  for (const name of ['ties', 'fine', 'small'] as const) {
    it(name, () => {
      for (const r of reference[name].finegray) {
        const fit = fineGray(patients(name, { strata: r.strata }), groupsOf(name), r.cause, { reference: r.ref - 1 });
        const label = `${name} cause ${r.cause} ref ${r.ref} strata ${r.strata}`;
        list(r.coef).forEach((coef, i) => {
          expectClose(fit.ratios[i]!.coef, coef, 1e-6, `${label} coef`);
          expectClose(fit.ratios[i]!.se, list(r.se)[i]!, 1e-6, `${label} se`);
          expectClose(fit.ratios[i]!.p, list(r.p)[i]!, 1e-6, `${label} p`);
        });
        expect(fit.missing).toEqual([]);
      }
    });
  }

  it('says which groups cannot be compared', () => {
    const all = patients('ties').map((p) => (p.group === 2 && p.event === 1 ? { ...p, event: 0 } : p));
    const fit = fineGray(all, 3, 1);
    expect(fit.missing).toEqual([2]);
    expect(fit.ratios.map((r) => r.group)).toEqual([1]);
    expect(Number.isFinite(fit.ratios[0]!.se)).toBe(true);
  });
});

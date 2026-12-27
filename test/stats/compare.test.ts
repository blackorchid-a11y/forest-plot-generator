import { describe, expect, it } from 'vitest';
import {
  brownForsythe, cohenD, type MeanDifference, momentsOf, noncentralT, oneWayAnova, pairedD, pairedT, studentT, welchAnova, welchT
} from '@core/stats/compare';
import { kruskalWallis, mannWhitney, mannWhitneyLower, pairDifferences, type ShiftTest, signedRank, signedRankLower } from '@core/stats/ranks';
import { shapiroWilk } from '@core/stats/normality';
import { mean } from '@core/stats/summary';
import reference from '../reference/compare.json';
import { expectClose } from './close';

// The app reports b − a, so R's t.test(x, y) is the app's test of y against x reversed.
const checkMean = (test: MeanDifference | null, r: { t: number; df: number; p: number; low: number; high: number }, label: string) => {
  for (const key of ['t', 'df', 'p', 'low', 'high'] as const) expectClose(test?.[key], r[key], 1e-6, `${label} ${key}`);
};

const limit = (v: number | string) => (typeof v === 'number' ? v : null);
const checkShift = (test: ShiftTest | null, r: { exact: boolean; p: number; low: number | string; high: number | string; shift: number }, statistic: number, label: string) => {
  expect(test!.exact, label).toBe(r.exact);
  expectClose(test!.statistic, statistic, 1e-9, `${label} statistic`);
  expectClose(test!.p, r.p, 1e-6, `${label} P`);
  expectClose(test!.shift, r.shift, 1e-9, `${label} shift`);
  for (const key of ['low', 'high'] as const) {
    const expected = limit(r[key]);
    if (expected === null) expect(test![key], label).toBeNull();
    else expectClose(test![key], expected, 1e-6, `${label} ${key}`);
  }
};

describe('two groups', () => {
  for (const [name, set] of Object.entries(reference.two)) {
    it(`match t.test, wilcox.test and CohenD: ${name}`, () => {
      const x = momentsOf(set.x);
      const y = momentsOf(set.y);
      for (const r of set.tests) {
        checkMean(welchT(y, x, r.level), r.welch, `Welch ${r.level}`);
        checkMean(studentT(y, x, r.level), r.student, `Student ${r.level}`);
        checkShift(mannWhitney(set.x, set.y, r.level), r.rank, r.rank.w, `Mann-Whitney ${r.level}`);
        const d = cohenD(y, x, r.level)!;
        expectClose(d.d, r.d, 1e-6, 'd');
        expectClose(d.g, r.g, 1e-6, 'g');
        expectClose(d.low, r.dLow, 1e-6, 'd low');
        expectClose(d.high, r.dHigh, 1e-6, 'd high');
      }
    });
  }
  it('give the opposite shift when the groups are swapped', () => {
    const { x, y } = reference.two.largeTied;
    const a = mannWhitney(x, y)!;
    const b = mannWhitney(y, x)!;
    [b.shift, b.low, b.high, b.p].forEach((v, i) => expect(v).toBeCloseTo([-a.shift, -a.high!, -a.low!, a.p][i]!, 12));
  });
  it('say so when there is nothing to compare', () => {
    expect(welchT(momentsOf([1]), momentsOf([2, 3]))).toBeNull();
    expect(studentT(momentsOf([2, 2]), momentsOf([2, 2]))).toBeNull();
    expect(studentT(momentsOf([1]), momentsOf([2, 4]))!.df).toBe(1);
    expect(mannWhitney([2, 2, 2], [2, 2])).toBeNull();
    expect(mannWhitney([], [2, 2])).toBeNull();
    expect(cohenD(momentsOf([2, 2]), momentsOf([2, 2]))).toBeNull();
  });
});

describe('pairs', () => {
  for (const [name, set] of Object.entries(reference.paired)) {
    it(`match the paired t test and the signed-rank test: ${name}`, () => {
      const d = pairDifferences(set.x, set.y);
      checkMean(pairedT(momentsOf(d)), set.t, 'paired t');
      const size = pairedD(momentsOf(d))!;
      expectClose(size.d, set.dz);
      expectClose(size.low, set.dzLow, 1e-6, 'dz low');
      expectClose(size.high, set.dzHigh, 1e-6, 'dz high');
      checkShift(signedRank(d), set.rank, set.rank.v, 'signed rank');
    });
  }
  it('see equal differences as equal in spite of binary fractions', () => {
    expect(pairDifferences([0.3, 1.1, 5], [0.1, 0.9, 5])).toEqual([0.2, 0.2, 0]);
    expect(signedRank([0, 0])).toBeNull();
  });
});

describe('three or more groups', () => {
  for (const [name, set] of Object.entries(reference.many)) {
    it(`match aov, oneway.test, kruskal.test and LeveneTest: ${name}`, () => {
      const groups = set.groups.map(momentsOf);
      const anova = oneWayAnova(groups)!;
      for (const key of ['f', 'df1', 'df2', 'p', 'eta2', 'omega2'] as const) expectClose(anova[key], set.anova[key], 1e-6, key);
      const welch = welchAnova(groups)!;
      for (const key of ['f', 'df1', 'df2', 'p'] as const) expectClose(welch[key], set.welch[key], 1e-6, `Welch ${key}`);
      const rank = kruskalWallis(set.groups)!;
      expectClose(rank.chi2, set.kruskal.h);
      expectClose(rank.p, set.kruskal.p);
      expectClose(rank.effect, set.kruskal.epsilon2);
      const brown = brownForsythe(set.groups)!;
      expectClose(brown.f, set.brown.f);
      expectClose(brown.p, set.brown.p);
      expectClose(brownForsythe(set.groups, mean)!.p, set.levene.p);
    });
  }
  it('say so when there is nothing to compare', () => {
    expect(oneWayAnova([momentsOf([1]), momentsOf([2]), momentsOf([4])])).toBeNull();
    expect(welchAnova([momentsOf([1, 1]), momentsOf([2, 3])])).toBeNull();
    expect(kruskalWallis([[1, 1], [1, 1]])).toBeNull();
    expect(brownForsythe([[1, 1], [2, 2]])).toBeNull();
  });
});

it('Shapiro-Wilk matches shapiro.test', () => {
  for (const r of reference.shapiro) {
    const test = shapiroWilk(r.x)!;
    expectClose(test.w, r.w, 1e-6, `W, n = ${r.x.length}`);
    expectClose(test.p, r.p, 1e-5, `P, n = ${r.x.length}`);
  }
  expect(shapiroWilk([1, 2])).toBeNull();
  expect(shapiroWilk([4, 4, 4, 4])).toBeNull();
});

it('exact rank distributions match pwilcox and psignrank', () => {
  for (const { m, n, q, p } of reference.counts.wilcox) q.forEach((v, i) => expectClose(mannWhitneyLower(m, n)[v], p[i]!, 1e-9, `${m}, ${n}: ${v}`));
  for (const { n, q, p } of reference.counts.signrank) q.forEach((v, i) => expectClose(signedRankLower(n)[v], p[i]!, 1e-9, `${n}: ${v}`));
});

it('the noncentral t distribution matches pt', () => {
  for (const r of reference.noncentralT) expectClose(noncentralT(r.t, r.df, r.ncp), r.p, 1e-6, JSON.stringify(r));
});

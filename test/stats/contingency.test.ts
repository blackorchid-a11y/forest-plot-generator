import { describe, expect, it } from 'vitest';
import {
  checkExpected, chiSquareTest, cochranQ, type Counts, cramersV, linearTest, mantelHaenszelTest, mcnemarTest, orderedTest, orderScores, pairwiseTests,
  trendTest, twoGroupEffects
} from '@core/stats/contingency';
import { fisherTest } from '@core/stats/fisher';
import reference from '../reference/contingency.json';
import { expectClose } from './close';

interface Test { statistic: number; df: number; p: number }
interface Expected {
  table: number[][]; chi: Test; fisher: number; cramer: number; linear: Test; kruskal: Test; trend?: { z: number; p: number }; yates?: Test; rd?: number[]; rr?: number[];
  or?: number[]; mcnemar?: Test; mcnemarCorrected?: Test; mcnemarExact?: number; pairs?: { chi: number[]; fisher: number[]; ordered: number[] };
}
const same = (actual: Test | null | undefined, expected: Test, label: string) => {
  expect(actual?.df, label).toBe(expected.df);
  expectClose(actual!.statistic, expected.statistic, 1e-6, label);
  expectClose(actual!.p, expected.p, 1e-6, label);
};

describe('tables of counts match R', () => {
  for (const [name, r] of Object.entries(reference.tables as unknown as Record<string, Expected>)) {
    it(name, () => {
      const t: Counts = r.table;
      same(chiSquareTest(t), r.chi, 'chi-square');
      const exact = fisherTest(t)!;
      expect(exact.simulated).toBeNull();
      expectClose(exact.p, r.fisher, 1e-6, 'Fisher');
      expectClose(cramersV(t), r.cramer, 1e-6, 'V');
      same(linearTest(t), r.linear, 'linear');
      same(orderedTest(t), r.kruskal, 'Kruskal-Wallis');
      if (r.yates) same(chiSquareTest(t, { yates: true }), r.yates, 'Yates');
      if (r.trend) {
        const trend = trendTest(t[0]!, t[0]!.map((v, j) => v + t[1]![j]!))!;
        expectClose(Math.abs(trend.z), Math.abs(r.trend.z), 1e-6, 'trend');
        expectClose(trend.p, r.trend.p, 1e-6, 'trend');
      }
      if (r.rd) {
        const [a, b, c, d] = [t[0]![0]!, t[0]![1]!, t[1]![0]!, t[1]![1]!];
        const e = twoGroupEffects(a, a + c, b, b + d);
        const check = (x: { value: number; low: number; high: number } | null, y: number[] | undefined, label: string) => {
          if (!y) expect(x, label).toBeNull();
          else [x!.value, x!.low, x!.high].forEach((v, i) => expectClose(v, y[i]!, 1e-6, `${label} ${i}`));
        };
        check(e.difference, r.rd, 'difference');
        check(e.riskRatio, r.rr, 'risk ratio');
        check(e.oddsRatio, r.or, 'odds ratio');
      }
      if (r.mcnemar) same(mcnemarTest(t), r.mcnemar, 'McNemar');
      if (r.mcnemarCorrected) same(mcnemarTest(t, { corrected: true }), r.mcnemarCorrected, 'McNemar, corrected');
      if (r.mcnemarExact !== undefined) expectClose(mcnemarTest(t)!.exact, r.mcnemarExact, 1e-6, 'McNemar, exact');
      if (r.pairs) {
        pairwiseTests(t, 'chi').forEach((p, i) => expectClose(p.adjusted, r.pairs!.chi[i]!, 1e-6, `pair ${i}`));
        pairwiseTests(t, 'fisher').forEach((p, i) => expectClose(p.adjusted, r.pairs!.fisher[i]!, 1e-6, `pair ${i}, Fisher`));
        pairwiseTests(t, 'ordered').forEach((p, i) => expectClose(p.adjusted, r.pairs!.ordered[i]!, 1e-6, `pair ${i}, Kruskal-Wallis`));
      }
    });
  }

  it('stratified and repeated yes/no results', () => {
    const { tables, plain, corrected } = reference.cmh;
    for (const [r, options] of [[plain, {}], [corrected, { corrected: true }]] as const) {
      const actual = mantelHaenszelTest(tables, options)!;
      for (const [a, b] of [[actual.statistic, r.statistic], [actual.p, r.p], [actual.or, r.or], [actual.low, r.ci[0]!], [actual.high, r.ci[1]!]] as const) expectClose(a, b);
    }
    same(cochranQ(reference.cochranQ.data.map((row) => row.map((v) => v === 1))), reference.cochranQ, 'Cochran’s Q');
  });
});

describe('Fisher’s exact test', () => {
  it('is simulated for tables that are too large, close to the exact answer and always the same', () => {
    const scaled = reference.big.table;
    const a = fisherTest(scaled)!;
    if (a.simulated) expect(Math.abs(a.p - reference.big.p)).toBeLessThan(5 * a.simulated.error);
    else expectClose(a.p, reference.big.p, 1e-6);
    const large = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (__, j) => 5 + ((i * 7 + j * 11) % 9)));
    const started = performance.now();
    const b = fisherTest(large)!;
    expect(b.simulated).not.toBeNull();
    expect(performance.now() - started).toBeLessThan(1500);
    expect(fisherTest(large.map((r) => [...r]))!.p).toBe(b.p);
  });

  it('simulates close to R for every reference table, and in time for a million patients', () => {
    for (const [name, r] of Object.entries(reference.tables as unknown as Record<string, Expected>)) {
      const s = fisherTest(r.table, 0)!;
      if (!s.simulated) continue;
      expect(Math.abs(s.p - r.fisher), name).toBeLessThan(5 * Math.max(s.simulated.error, 1e-4));
    }
    const started = performance.now();
    const million = fisherTest([[90000, 91000, 89000], [80000, 80500, 80300], [160000, 161000, 158200]])!;
    expect(million.simulated).not.toBeNull();
    // With so many patients the chi-square test is as good as exact.
    expect(Math.abs(million.p - chiSquareTest([[90000, 91000, 89000], [80000, 80500, 80300], [160000, 161000, 158200]])!.p)).toBeLessThan(5 * Math.max(million.simulated!.error, 1e-4));
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('needs two rows and two columns with data', () => {
    expect(fisherTest([[3, 4], [0, 0]])).toBeNull();
    expect(fisherTest([[3, 0], [2, 0]])).toBeNull();
    expect(fisherTest([])).toBeNull();
  });
});

it('awkward tables give null, not a made-up number', () => {
  expect(chiSquareTest([[0, 0], [5, 6]])).toBeNull();
  expect(trendTest([0, 0], [5, 6])).toBeNull();
  expect(orderedTest([[4, 5]])).toBeNull();
  expect(linearTest([[4, 5], [0, 0]])).toBeNull();
  expect(cochranQ([[true, true], [false, false]])).toBeNull();
  expect(mantelHaenszelTest([[[0, 0], [3, 4]]])).toBeNull();
  expect(checkExpected([[1, 6], [9, 4]])).toMatchObject({ smallest: 3.5, enough: false });
  expect(checkExpected([[30, 25], [40, 45]]).enough).toBe(true);
  expect(orderScores(['0', '1', '4'])).toEqual([0, 1, 4]);
  expect(orderScores(['None', 'Mild', '4'])).toEqual([1, 2, 3]);
});

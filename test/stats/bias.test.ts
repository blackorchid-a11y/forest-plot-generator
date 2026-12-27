import { describe, expect, it } from 'vitest';
import {
  type AsymmetryTest, beggTest, eggerTest, type FillEstimator, type FillSide, harbordTest, mixedEggerTest, peese, petersTest, type RandomMethod, trimAndFill
} from '@core/stats/bias';
import { type Effect, pool, type PoolingMethod, type TwoByTwo } from '@core/stats/meta';
import reference from '../reference/bias.json';
import { expectClose } from './close';

type Numbers = Record<string, number>;
interface Fill {
  method: string; estimator: FillEstimator; side: FillSide | 'auto'; chosen: FillSide | null; k0: number | null; se: number | null;
  y: number; seBeta: number; low: number; high: number; p: number; filledY: number[]; filledV: number[];
}
const effects = reference.effects as Record<string, Effect[]>;
const counts = reference.counts as Record<string, TwoByTwo[]>;
const tests = reference.tests as unknown as Record<string, Record<string, Numbers> & { mixed: (Numbers & { method: string })[] }>;
const fills = reference.fills as unknown as Record<string, Fill[]>;

const KEYS = ['bias', 'se', 'low', 'high', 'statistic', 'p', 'limit', 'limitLow', 'limitHigh', 'limitP'] as const;
const compare = (actual: AsymmetryTest | null, expected: Numbers, tolerance: number) => {
  for (const key of KEYS) if (typeof expected[key] === 'number') expectClose(actual?.[key], expected[key], tolerance, key);
};

describe('funnel plot asymmetry', () => {
  for (const [name, expected] of Object.entries(tests)) {
    const data = effects[name]!;
    it(`${name}: regression tests match metafor`, () => {
      compare(eggerTest(data), expected.egger!, 1e-6);
      compare(peese(data), expected.peese!, 1e-6);
      for (const r of expected.mixed) {
        const actual = mixedEggerTest(data, r.method as RandomMethod)!;
        compare(actual, r, 1e-4);
        expectClose(actual.tau2, r.tau2!, 1e-4, `tau² ${r.method}`);
      }
    });
    it(`${name}: rank test matches metafor`, () => {
      const actual = beggTest(data)!;
      expectClose(actual.tau, expected.begg!.tau!, 1e-6);
      expectClose(actual.p, expected.begg!.p!, 1e-6);
    });
    if (counts[name]) {
      it(`${name}: tests for odds ratios match meta`, () => {
        compare(harbordTest(counts[name]!), expected.harbord!, 1e-6);
        compare(petersTest(data, counts[name]!), expected.peters!, 1e-6);
      });
    }
  }

  it('is not tested without a spread in precision', () => {
    const same = [{ y: 1, v: 0.1 }, { y: 2, v: 0.1 }, { y: 3, v: 0.1 }, { y: 2.5, v: 0.1 }];
    expect(eggerTest(same)).toBeNull();
    expect(mixedEggerTest(same, 'reml')).toBeNull();
    expect(beggTest(same)).toBeNull();
    expect(eggerTest(same.slice(0, 2))).toBeNull();
    expect(trimAndFill(same, { method: 'reml' })).toBeNull();
    expect(trimAndFill(same, { method: 'reml', side: 'left' })).not.toBeNull();
  });
});

describe('trim-and-fill', () => {
  for (const [name, list] of Object.entries(fills)) {
    it(`${name}: matches metafor for every model, estimator and side`, () => {
      for (const r of list) {
        const method = (r.method === 'fe' ? 'fixed' : r.method) as PoolingMethod;
        const actual = trimAndFill(effects[name]!, { method, estimator: r.estimator, side: r.side === 'auto' ? undefined : r.side });
        const label = `${r.method} ${r.estimator} ${r.side}`;
        if (r.k0 === null) {
          expect(actual, label).toBeNull();
          continue;
        }
        expect([actual!.side, actual!.k0], label).toEqual([r.chosen, r.k0]);
        // R has no standard error when the estimate falls below 0 studies.
        if (r.se !== null) expectClose(actual!.se, r.se, 1e-6, `${label} se`);
        const tolerance = r.method === 'reml' ? 1e-4 : 1e-6;
        const added = [...actual!.added].sort((a, b) => a.y - b.y);
        const expected = r.filledY.map((y, i) => ({ y, v: r.filledV[i]! })).sort((a, b) => a.y - b.y);
        expected.forEach((e, i) => { expectClose(added[i]!.y, e.y, tolerance, label); expectClose(added[i]!.v, e.v, 1e-9, label); });
        const pooled = pool([...effects[name]!, ...actual!.added], { method })!;
        for (const [key, value] of [['y', r.y], ['se', r.seBeta], ['low', r.low], ['high', r.high], ['p', r.p]] as const) expectClose(pooled[key], value, tolerance, `${label} ${key}`);
      }
    });
  }
});

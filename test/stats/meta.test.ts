import { describe, expect, test } from 'vitest';
import {
  type Effect, effectFromCounts, effectFromInterval, effectFromMeans, pool, type Pooled, type PoolingMethod, subgroupDifference,
  type TwoByTwo, type TwoMeans
} from '@core/stats/meta';
import reference from '../reference/meta.json';
import { expectClose } from './close';

type Fit = Partial<Record<'y' | 'se' | 'low' | 'high' | 'p' | 'q' | 'qp' | 'tau2' | 'i2' | 'tau2Low' | 'tau2High'
  | 'i2Low' | 'i2High' | 'predLow' | 'predHigh', number | null>> & { weights?: number[] };

function comparePooled(actual: Pooled, expected: Fit, label: string, tolerance: number) {
  const h = actual.heterogeneity!;
  const values: Record<string, number | undefined> = {
    y: actual.y, se: actual.se, low: actual.low, high: actual.high, p: actual.p, q: h.q, qp: h.p, tau2: h.tau2,
    i2: h.i2, tau2Low: h.tau2Low, tau2High: h.tau2High, i2Low: h.i2Low, i2High: h.i2High,
    predLow: actual.prediction?.low, predHigh: actual.prediction?.high
  };
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'weights' || value === null || value === undefined) continue;
    if (actual.method === 'fixed' && key.startsWith('tau2')) continue;
    // For random effects metafor gives the share of tau² instead of (Q − df) / Q.
    const wanted = key === 'i2' ? Math.max(0, 1 - h.df / expected.q!) : (value as number);
    expectClose(values[key], wanted, tolerance, `${label} ${key}`);
  }
  expected.weights?.forEach((w, i) => expectClose(actual.weights[i], w, tolerance, `${label} weight ${i}`));
}

function compareAll(effects: Effect[], fits: Record<string, Fit>, label: string) {
  comparePooled(pool(effects, { method: 'fixed' })!, fits.fixed!, `${label} fixed`, 1e-6);
  for (const method of ['dl', 'pm', 'reml'] as PoolingMethod[]) {
    const tolerance = method === 'dl' ? 1e-6 : 1e-4;
    comparePooled(pool(effects, { method })!, fits[method]!, `${label} ${method}`, tolerance);
    comparePooled(pool(effects, { method, hartungKnapp: true })!, fits[`${method}Hk`]!, `${label} ${method} HK`, tolerance);
  }
}

describe('2×2 tables', () => {
  for (const [name, set] of Object.entries(reference.counts)) {
    for (const measure of ['OR', 'RR', 'RD', 'PETO'] as const) {
      test(`${name}: ${measure} matches metafor`, () => {
        const expected = set.measures[measure] as unknown as {
          y: (number | null)[]; v: (number | null)[]; fits: Record<string, Fit>; mh?: Fit; peto?: Fit;
        };
        const tables = set.data as TwoByTwo[];
        const effects = tables.map((t) => effectFromCounts(t, measure));
        effects.forEach((e, i) => {
          if (expected.y[i] === null || expected.v[i] === null) return expect(e, `study ${i}`).toBeNull();
          expectClose(e?.y, expected.y[i]!, 1e-9, `study ${i} estimate`);
          return expectClose(e?.v, expected.v[i]!, 1e-9, `study ${i} variance`);
        });
        const usable = effects.map((e, i) => ({ e, t: tables[i]! })).filter((x): x is { e: Effect; t: TwoByTwo } => x.e !== null);
        compareAll(usable.map((u) => u.e), expected.fits, measure);
        if (expected.mh) {
          const mh = pool(usable.map((u) => u.e), { method: 'mh', tables: usable.map((u) => u.t), measure })!;
          for (const key of ['y', 'se', 'low', 'high', 'p'] as const) expectClose(mh[key], expected.mh[key]!, 1e-6, `MH ${key}`);
        }
        if (expected.peto) {
          const peto = pool(usable.map((u) => u.e), { method: 'fixed' })!;
          expectClose(peto.y, expected.peto.y!, 1e-6, 'Peto estimate');
          expectClose(peto.se, expected.peto.se!, 1e-6, 'Peto se');
        }
      });
    }
  }
});

describe('means', () => {
  for (const measure of ['MD', 'SMD'] as const) {
    test(`${measure} matches metafor`, () => {
      const expected = reference.means[measure] as unknown as { y: number[]; v: number[]; fits: Record<string, Fit> };
      const effects = (reference.means.data as TwoMeans[]).map((t) => effectFromMeans(t, measure)!);
      effects.forEach((e, i) => {
        expectClose(e.y, expected.y[i]!, 1e-9, `study ${i} estimate`);
        expectClose(e.v, expected.v[i]!, 1e-9, `study ${i} variance`);
      });
      compareAll(effects, expected.fits, measure);
    });
  }
});

test('the test for subgroup differences matches metafor', () => {
  const { y, se, q, p } = reference.subgroup;
  const result = subgroupDifference(y.map((value, i) => ({ y: value, se: se[i]! })))!;
  expectClose(result.q, q, 1e-6, 'Q');
  expectClose(result.p, p, 1e-6, 'p');
});

// Carried over from 3.x: these describe behaviour rather than a reference value.
const ratio = (or: number, low: number, high: number): Effect => effectFromInterval(or, low, high, true)!;

test('a single study reproduces its own estimate and interval', () => {
  const result = pool([ratio(1.5, 1.2, 1.875)], { method: 'reml' })!;
  expect(Math.exp(result.y)).toBeCloseTo(1.5, 10);
  expect(Math.exp(result.low)).toBeCloseTo(1.2, 10);
  expect(Math.exp(result.high)).toBeCloseTo(1.875, 10);
  expect(result.heterogeneity).toBeNull();
});

test('pooling is weighted by precision, not by study count', () => {
  const result = pool([ratio(2, 0.5, 8), ratio(1, 0.95, 1.0526)], { method: 'fixed' })!;
  expect(Math.exp(result.y)).toBeLessThan(1.01);
});

test('identical studies have no heterogeneity', () => {
  const same = [ratio(1.4, 1.1, 1.7818), ratio(1.4, 1.1, 1.7818)];
  for (const method of ['reml', 'dl', 'pm'] as const) expect(pool(same, { method })!.heterogeneity!.tau2).toBe(0);
});

test('rows that cannot be used give null, never NaN', () => {
  expect(effectFromInterval(0, 0, 1, true)).toBeNull();
  expect(effectFromInterval(1, 2, 1, true)).toBeNull();
  expect(effectFromInterval(1, NaN, 2, true)).toBeNull();
  expect(effectFromCounts({ e1: 5, n1: 4, e2: 1, n2: 4 }, 'OR')).toBeNull();
  expect(effectFromCounts({ e1: 0, n1: 4, e2: 0, n2: 4 }, 'RR')).toBeNull();
  expect(pool([], { method: 'reml' })).toBeNull();
});

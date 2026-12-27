import { describe, expect, it } from 'vitest';
import { correlationTest, countInversions, partialCorrelation } from '@core/stats/correlation';
import { rank } from '@core/stats/summary';
import reference from '../reference/correlation.json';
import { expectClose } from './close';

const { partial, ...sets } = reference;
interface Expected { r: number; p: number; ci: (number | null)[] }

describe('correlation', () => {
  for (const [name, set] of Object.entries(sets)) {
    for (const method of ['pearson', 'spearman', 'kendall'] as const) {
      it(`${method}, ${name}: matches cor.test`, () => {
        const actual = correlationTest(set.x, set.y, method)!;
        const expected = set[method] as Expected;
        expectClose(actual.r, expected.r, 1e-9, 'r');
        // R gives exactly 0 for "fourteen" with Spearman; see the comment in the code.
        if (expected.p === 0 && method === 'spearman') expect(actual.p).toBeLessThan(1e-4);
        else expectClose(actual.p, expected.p, 1e-6, 'p');
        expected.ci.forEach((limit, i) => {
          const own = i ? actual.high : actual.low;
          if (limit === null) expect(own).toBeNaN();
          else expectClose(own, limit, 1e-6, `limit ${i}`);
        });
      });
    }
  }

  it('is not defined for a constant or two points', () => {
    expect(correlationTest([1, 1, 1], [1, 2, 3], 'pearson')).toBeNull();
    expect(correlationTest([1, 2], [1, 2], 'spearman')).toBeNull();
  });

  it('adjusts for covariates', () => {
    const { x, y } = sets.eighty;
    const check = (actual: ReturnType<typeof partialCorrelation>, expected: { r: number; df: number; p: number; ci: number[] }) => {
      expectClose(actual!.r, expected.r);
      expectClose(actual!.p, expected.p);
      expectClose(actual!.low, expected.ci[0]!);
      expectClose(actual!.high, expected.ci[1]!);
      expect(actual!.df).toBe(expected.df);
    };
    check(partialCorrelation(x, y, [partial.a]), partial.one);
    check(partialCorrelation(x, y, [partial.a, partial.b]), partial.two);
    const [rx, ry, ra, rb] = [x, y, partial.a, partial.b].map((v) => rank(v).ranks);
    check(partialCorrelation(rx!, ry!, [ra!, rb!]), partial.spearman);
    expect(partialCorrelation(x, y, [partial.a, partial.a])).toBeNull();
  });
});

it('counts inversions', () => {
  expect(countInversions(Float64Array.from([3, 1, 2, 2, 5, 4]))).toBe(4);
  expect(countInversions(Float64Array.from([]))).toBe(0);
});

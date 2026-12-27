import { describe, expect, it } from 'vitest';
import { fitLine, invertSymmetric, type LineFit } from '@core/stats/linear';
import { exactInterval, wilson } from '@core/stats/proportion';
import { bonferroni, correlation, holm, mean, meanInterval, median, quantile, rank, sd, sdInterval } from '@core/stats/summary';
import reference from '../reference/summary.json';
import { expectClose } from './close';

const { x, y, w } = reference;

describe('descriptive statistics', () => {
  it('match R', () => {
    expectClose(mean(x), reference.mean);
    expectClose(sd(x), reference.sd);
    for (const { p, q } of reference.quantiles) expectClose(quantile(x, p), q, 1e-12, `quantile ${p}`);
    const m = meanInterval(mean(x), sd(x), x.length);
    expectClose(m.low, reference.meanCi[0]!);
    expectClose(m.high, reference.meanCi[1]!);
    const s = sdInterval(sd(x), x.length);
    expectClose(s.low, reference.sdCi[0]!);
    expectClose(s.high, reference.sdCi[1]!);
    expect(rank(x)).toEqual({ ranks: reference.ranks, ties: [3, 2] });
    expectClose(correlation(x, y), reference.cor);
  });

  it('are not a number rather than an error without data', () => {
    expect([mean([]), sd([4]), median([]), meanInterval(4, NaN, 1).low].every(Number.isNaN)).toBe(true);
  });

  it('adjust P values for the number of tests', () => {
    holm(reference.p).forEach((p, i) => expectClose(p, reference.holm[i]!));
    bonferroni(reference.p).forEach((p, i) => expectClose(p, reference.bonferroni[i]!));
    expect(holm([0.01, NaN, 0.02])).toEqual([0.02, NaN, 0.02]);
  });
});

describe('proportions', () => {
  it('match prop.test and binom.test', () => {
    for (const r of reference.proportions) {
      const label = `${r.x}/${r.n}`;
      const a = wilson(r.x, r.n, r.level);
      const b = exactInterval(r.x, r.n, r.level);
      expectClose(a.low, r.wilson[0]!, 1e-6, label);
      expectClose(a.high, r.wilson[1]!, 1e-6, label);
      expectClose(b.low, r.exact[0]!, 1e-6, label);
      expectClose(b.high, r.exact[1]!, 1e-6, label);
    }
  });
});

describe('straight lines', () => {
  const check = (fit: LineFit, r: typeof reference.weighted) => {
    for (const key of ['intercept', 'slope', 'seIntercept', 'seSlope', 'pIntercept', 'pSlope', 'r2', 'sigma'] as const) expectClose(fit[key], r[key], 1e-6, key);
    const at = fit.at(7, 0.9);
    expectClose(at.y, r.y);
    expectClose(at.confidence.low, r.low);
    expectClose(at.confidence.high, r.high);
  };
  it('match lm, with and without weights', () => {
    const plain = fitLine(x, y)!;
    check(plain, reference.plain);
    expectClose(plain.at(7, 0.9).prediction.low, reference.plain.predLow);
    expectClose(plain.at(7, 0.9).prediction.high, reference.plain.predHigh);
    check(fitLine(x, y, w)!, reference.weighted);
  });
  it('need three points that are not above each other', () => {
    expect(fitLine([1, 2], [3, 4])).toBeNull();
    expect(fitLine([0.1, 0.1, 0.1], [1, 2, 3])).toBeNull();
  });
});

it('inverts covariance matrices and refuses singular ones', () => {
  invertSymmetric(reference.matrix)!.forEach((row, i) => row.forEach((v, j) => expectClose(v, reference.inverse[i]![j]!)));
  expect(invertSymmetric([[1, 1], [1, 1]])).toBeNull();
});

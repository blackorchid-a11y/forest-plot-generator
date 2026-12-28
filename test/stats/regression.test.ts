import { describe, expect, it } from 'vitest';
import { seededRandom, tQuantile } from '@core/stats/distributions';
import { fitLoess } from '@core/stats/loess';
import { fitDeming, fitPassingBablok } from '@core/stats/methodComparison';
import { compareLines, fitPolynomial, type LineComparison } from '@core/stats/regression';
import reference from '../reference/regression.json';
import { expectClose } from './close';

const { data } = reference;

describe('polynomials', () => {
  const compare = (weights?: number[]) => (r: (typeof reference.poly)[number]) => {
    it(`degree ${r.degree}${weights ? ', weighted' : ''}: matches lm`, () => {
      const fit = fitPolynomial(data.x, data.y, r.degree, { weights })!;
      fit.coefficients.forEach((c, i) => {
        expectClose(c.value, r.coef[i]!, 1e-6, `coefficient ${i}`);
        expectClose(c.se, r.se[i]!, 1e-6, `se ${i}`);
        expectClose(c.p, r.p[i]!, 1e-6, `p ${i}`);
        expectClose(c.low, r.low[i]!, 1e-6, `low ${i}`);
        expectClose(c.high, r.high[i]!, 1e-6, `high ${i}`);
      });
      for (const [key, value] of [['sigma', r.sigma], ['r2', r.r2], ['adjustedR2', r.adjusted], ['f', r.f], ['p', r.fp]] as const) expectClose(fit[key], value, 1e-6, key);
      r.at.forEach((x, i) => {
        expectClose(fit.at(x).y, r.fit[i]!);
        expectClose(fit.at(x).confidence.low, r.confLow[i]!);
        expectClose(fit.at(x).confidence.high, r.confHigh[i]!);
        expectClose(fit.at(x, 0.9).prediction.low, r.predLow[i]!);
        expectClose(fit.at(x, 0.9).prediction.high, r.predHigh[i]!);
      });
    });
  };
  reference.poly.forEach(compare());
  reference.weighted.forEach(compare(data.w));

  it('need more points than coefficients, at different x', () => {
    expect(fitPolynomial([1, 2, 3], [1, 4, 2], 2)).toBeNull();
    expect(fitPolynomial([5, 5, 5, 5], [1, 2, 3, 4], 1)).toBeNull();
    expect(fitPolynomial([1, 1, 2, 2, 2], [1, 2, 3, 4, 2], 2)).toBeNull();
  });
});

describe('LOESS', () => {
  reference.loess.forEach((r) => {
    it(`${r.x.length} points, span ${r.span}, degree ${r.degree}: matches loess`, () => {
      const fit = fitLoess(r.x, r.y, { span: r.span, degree: r.degree as 1 | 2 })!;
      expectClose(fit.parameters, r.trace, 1e-6, 'trace');
      expectClose(fit.sigma, r.sigma, 1e-6, 'sigma');
      // Above 300 points the degrees of freedom are approximate; the interval does not notice.
      expectClose(fit.df, r.df, r.x.length > 300 ? 2e-3 : 1e-6, 'df');
      r.at.forEach((x, i) => {
        const p = fit.at(x);
        expectClose(p.y, r.fit[i]!, 1e-6, `fit at ${x}`);
        const half = tQuantile(0.975, r.df) * r.se[i]!;
        expectClose(p.confidence.high - p.y, half, 1e-5, `band at ${x}`);
        expectClose(p.y - p.prediction.low, Math.hypot(half, tQuantile(0.975, r.df) * r.sigma), 1e-5, `prediction band at ${x}`);
      });
    });
  });

  it('stays close when its spread is interpolated between points', () => {
    const random = seededRandom(8);
    const x = Array.from({ length: 3000 }, () => random() * 50);
    const y = x.map((v) => Math.sin(v / 6) + (random() + random() - 1));
    const sigma = fitLoess(x, y, { span: 0.4 })!.sigma;
    // Uniform + uniform − 1 has a standard deviation of 1/√6.
    expect(Math.abs(sigma - Math.sqrt(1 / 6))).toBeLessThan(0.01);
  });

  it('copes with many equal x values', () => {
    const x = [1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 5];
    const fit = fitLoess(x, x.map((v, i) => v + (i % 2)), { span: 0.5 })!;
    for (const at of [1, 1.5, 3, 5]) expect(Number.isFinite(fit.at(at).y)).toBe(true);
    expect(fitLoess([1, 1, 2, 2], [1, 2, 3, 4])).toBeNull();
  });
});

describe('method comparison', () => {
  it('Deming regression matches the formulas in R', () => {
    const { x, y, fits } = reference.deming;
    for (const r of fits) {
      const fit = fitDeming(x, y, r.lambda)!;
      expectClose(fit.slope, r.slope);
      expectClose(fit.intercept, r.intercept);
      expectClose(fit.seIntercept, r.se[0]!);
      expectClose(fit.seSlope, r.se[1]!);
      expectClose(fit.slopeCi.low, r.slopeCi[0]!);
      expectClose(fit.interceptCi.high, r.interceptCi[1]!);
      const at0 = fit.confidence(0);
      expectClose(at0.low, r.interceptCi[0]!);
    }
  });

  it('Passing-Bablok regression matches the formulas in R', () => {
    for (const r of reference.passing) {
      const fit = fitPassingBablok(r.x, r.y)!;
      expectClose(fit.slope, r.slope);
      expectClose(fit.intercept, r.intercept);
      expectClose(fit.slopeCi.low, r.slopeCi[0]!);
      expectClose(fit.slopeCi.high, r.slopeCi[1]!);
      expectClose(fit.interceptCi.low, r.interceptCi[0]!);
      expectClose(fit.interceptCi.high, r.interceptCi[1]!);
      expectClose(fit.linearity.h, r.cusum);
      expectClose(fit.linearity.p, r.cusumP);
    }
  });

  it('gives the same answer for many points, without listing every pair', () => {
    const random = seededRandom(5);
    const x = Array.from({ length: 900 }, () => Math.round(random() * 1000) / 10);
    const y = x.map((v) => Math.round((1.1 * v + 4 + (random() - 0.5) * 12) * 10) / 10);
    const many = fitPassingBablok(x, y)!;
    // The same slopes by sorting all of them.
    const slopes: number[] = [];
    for (let i = 0; i < x.length; i += 1) {
      for (let j = i + 1; j < x.length; j += 1) {
        const [dx, dy] = [x[i]! - x[j]!, y[i]! - y[j]!];
        if (!dx && !dy) continue;
        const s = dx ? dy / dx : Infinity;
        if (Math.abs(s + 1) > 1e-9) slopes.push(s < -1 ? s + 1e9 : s);
      }
    }
    slopes.sort((a, b) => a - b);
    const middle = slopes.length % 2 ? slopes[(slopes.length - 1) / 2]! : (slopes[slopes.length / 2 - 1]! + slopes[slopes.length / 2]!) / 2;
    expectClose(many.slope, middle, 1e-9);
  });

  it('have no line without a relation in y or x', () => {
    expect(fitDeming([1, 1, 1, 1], [1, 2, 3, 4])).toBeNull();
    expect(fitPassingBablok([1, 1, 1], [2, 2, 2])).toBeNull();
  });
});

describe('lines of several groups', () => {
  const split = (names: string[], weighted = false) => names.map((g) => {
    const at = data.g.flatMap((v, i) => (v === g ? [i] : []));
    return { x: at.map((i) => data.x[i]!), y: at.map((i) => data.y[i]!), ...(weighted ? { weights: at.map((i) => data.w[i]!) } : {}) };
  });
  const check = (actual: LineComparison | null, expected: typeof reference.ancova.plain) => {
    for (const key of ['slopes', 'levels'] as const) {
      expect(actual![key].df1).toBe(expected[key].df1);
      expect(actual![key].df2).toBe(expected[key].df2);
      expectClose(actual![key].f, expected[key].f);
      expectClose(actual![key].p, expected[key].p);
    }
    expectClose(actual!.commonSlope, expected.commonSlope);
  };
  it('are compared as anova does', () => {
    check(compareLines(split(['a', 'b', 'c'])), reference.ancova.plain);
    check(compareLines(split(['a', 'b', 'c'], true)), reference.ancova.weighted);
    check(compareLines(split(['a', 'b'])), reference.ancova.two);
    expect(compareLines([{ x: [1, 1, 1], y: [1, 2, 3] }, { x: [1, 2, 3], y: [1, 2, 4] }])).toBeNull();
  });
});

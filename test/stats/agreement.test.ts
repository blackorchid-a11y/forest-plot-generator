import { describe, expect, it } from 'vitest';
import { differenceLimits, type Estimate, type Limits, pairedT, percentileLimits, regressionLimits } from '@core/stats/agreement';
import { constantLimits, repeatability, varyingLimits, withinSubjects } from '@core/stats/agreementRepeats';
import { concordance, intraclass } from '@core/stats/reliability';
import reference from '../reference/agreement.json';
import { expectClose } from './close';

const { peakFlow, trend, big, few, peakFlowTwice, unbalanced } = reference;
const minus = (x: number[], y: number[]) => x.map((v, i) => v - y[i]!);
const middle = (x: number[], y: number[]) => x.map((v, i) => (v + y[i]!) / 2);
const estimate = (own: Estimate, [value, low, high]: number[], tolerance = 1e-6, label = '') => {
  expectClose(own.value, value!, tolerance, `${label} value`);
  expectClose(own.low, low!, tolerance, `${label} low`);
  expectClose(own.high, high!, tolerance, `${label} high`);
};
const interval = (own: { low: number; high: number }, ci: number[] | null, tolerance = 1e-6, label = '') => {
  if (!ci) {
    expect(own.low, label).toBeNaN();
    expect(own.high, label).toBeNaN();
    return;
  }
  expectClose(own.low, ci[0]!, tolerance, `${label} low`);
  expectClose(own.high, ci[1]!, tolerance, `${label} high`);
};

type Plain = typeof peakFlow.plain;
function checkPlain(d: number[], r: Plain) {
  const exact = differenceLimits(d, { ...r, exact: true });
  const approximate = differenceLimits(d, { ...r, exact: false });
  expectClose(exact.sd, r.sd);
  estimate(exact.bias, [r.bias, ...r.biasCi]);
  estimate(exact.lower, [r.lower, ...r.lowerExact], 1e-6, 'lower exact');
  estimate(exact.upper, [r.upper, ...r.upperExact], 1e-6, 'upper exact');
  estimate(approximate.lower, [r.lower, ...r.lowerApprox], 1e-6, 'lower approximate');
  estimate(approximate.upper, [r.upper, ...r.upperApprox], 1e-6, 'upper approximate');
  const t = pairedT(d);
  expectClose(t.t, r.t);
  expectClose(t.p, r.p);
}

describe.each([['peak flow', peakFlow], ['trend', trend], ['400 pairs', big], ['5 pairs', few]] as const)('one measurement each: %s', (_, study) => {
  const { x, y } = study;
  const d = minus(x, y);
  const m = middle(x, y);

  it('has the bias and limits, exact and approximate', () => {
    checkPlain(d, study.plain);
    checkPlain(d, study.wide);
    checkPlain(d.map((v, i) => (100 * v) / m[i]!), study.percent);
    checkPlain(d.map((v, i) => (100 * v) / x[i]!), study.percentOfA);
    checkPlain(x.map((v, i) => Math.log(v / y[i]!)), study.ratio);
  });

  it('has the centiles, with an interval only where the order of the values can give one', () => {
    for (const r of [study.centiles, study.centiles80]) {
      const own = percentileLimits(d, r);
      expectClose(own.lower.value, r.lower);
      expectClose(own.bias.value, r.median);
      expectClose(own.upper.value, r.upper);
      interval(own.lower, r.lowerCi);
      interval(own.bias, r.medianCi);
      interval(own.upper, r.upperCi);
    }
  });

  it('has limits that follow the size of the measurement', () => {
    const r = study.slope;
    const own = regressionLimits(m, d, r.at, { coverage: 0.95, level: 0.95, spread: 'constant' })!;
    expectClose(own.line.intercept, r.intercept);
    expectClose(own.line.slope, r.slope);
    expectClose(own.line.pSlope, r.p);
    expectClose(own.spread.slope, r.spreadSlope);
    expectClose(own.spread.pSlope, r.spreadP);
    own.at.forEach((at, i) => {
      estimate(at.bias, [r.line[i]!, r.lineLow[i]!, r.lineHigh[i]!], 1e-6, 'line');
      estimate(at.lower, [r.lower[i]!, 2 * r.line[i]! - r.upperHigh[i]!, 2 * r.line[i]! - r.upperLow[i]!], 1e-6, 'lower');
      estimate(at.upper, [r.upper[i]!, r.upperLow[i]!, r.upperHigh[i]!], 1e-6, 'upper');
    });
    const varying = regressionLimits(m, d, r.at, { coverage: 0.95, level: 0.95, spread: 'varying' })!;
    varying.at.forEach((at, i) => {
      if (r.varyingUpper[i]! < r.line[i]!) return; // The second line has gone below 0: no spread left.
      expectClose(at.upper.value, r.varyingUpper[i]!);
      expectClose(at.lower.value, r.varyingLower[i]!);
    });
  });

  it('has the intraclass and concordance correlations of DescTools', () => {
    for (const r of [study.reliability, study.reliability90]) {
      const icc = intraclass(x, y, r.level)!;
      estimate(icc.agreement, r.icc2, 1e-6, 'ICC(2,1)');
      estimate(icc.consistency, r.icc3, 1e-6, 'ICC(3,1)');
      const lin = concordance(x, y, r.level)!;
      estimate(lin, r.ccc, 1e-6, 'CCC');
      expectClose(lin.accuracy, r.cb);
      expectClose(lin.r, r.r);
    }
  });
});

describe('scatter that grows', () => {
  const options = { coverage: 0.95, level: 0.95 };
  it('is recognised, and gets bootstrap intervals', () => {
    const own = regressionLimits(middle(trend.x, trend.y), minus(trend.x, trend.y), trend.slope.at, { ...options, spread: 'auto' })!;
    expect(own.varying).toBe(true);
    // Against 20,000 samples in R: within a tenth of the width of the interval.
    own.at.forEach((at, i) => {
      const [low, high] = [trend.bootstrap[0]![i]!, trend.bootstrap[1]![i]!];
      expect(Math.abs(at.upper.low - low) / (high - low)).toBeLessThan(0.1);
      expect(Math.abs(at.upper.high - high) / (high - low)).toBeLessThan(0.1);
    });
    expect(regressionLimits(middle(big.x, big.y), minus(big.x, big.y), [50], { ...options, spread: 'auto' })!.varying).toBe(false);
  });

  it('is not defined when all sizes are the same', () => {
    expect(regressionLimits([5, 5, 5, 5, 5], [1, 2, 3, 2, 1], [5], { ...options, spread: 'auto' })).toBeNull();
  });
});

describe('the example of Bland and Altman (1986)', () => {
  it('gives the published numbers for peak flow', () => {
    const limits = differenceLimits(minus(peakFlow.x, peakFlow.y), { coverage: 0.95, level: 0.95, exact: true });
    expect(limits.bias.value.toFixed(1)).toBe('-2.1');
    expect(limits.sd.toFixed(1)).toBe('38.8');
  });

  it('and with two measurements by each meter', () => {
    const groups = (v: number[]) => Array.from({ length: 17 }, (_, i) => v.slice(2 * i, 2 * i + 2));
    const limits = constantLimits(groups(peakFlowTwice.x), groups(peakFlowTwice.y), { coverage: 0.95, level: 0.95 })!;
    expect(limits.sdOfMeans.toFixed(1)).toBe('33.2');
    expect(limits.sd.toFixed(1)).toBe('37.7');
  });
});

describe.each([['balanced', peakFlowTwice], ['unbalanced', unbalanced]] as const)('repeated measurements, %s', (_, study) => {
  const options = { coverage: 0.95, level: 0.95 };
  const groups = (v: readonly number[]) => {
    const out = new Map<number, number[]>();
    study.id.forEach((id, i) => out.set(id, [...(out.get(id) ?? []), v[i]!]));
    return [...out.values()];
  };

  it('takes a changing true value into account', () => {
    const own: Limits & { within: number; between: number } = varyingLimits(groups(minus(study.x, study.y)), options)!;
    const r = study.varying;
    estimate(own.bias, [r.bias, ...r.biasCi]);
    expectClose(own.within, r.within);
    expectClose(own.between, Math.max(0, r.between));
    expectClose(own.sd, r.sd);
    estimate(own.lower, [r.lower, ...r.lowerCi]);
    estimate(own.upper, [r.upper, ...r.upperCi]);
  });

  it('takes a constant true value into account', () => {
    const own = constantLimits(groups(study.x), groups(study.y), options)!;
    const r = study.constant;
    expectClose(own.bias.value, r.bias);
    expectClose(own.sdOfMeans, r.sdMeans);
    expectClose(own.withinA.variance, r.withinX);
    expectClose(own.withinB.variance, r.withinY);
    expectClose(own.sd, r.sd);
    estimate(own.lower, [r.lower, ...r.lowerCi]);
    estimate(own.upper, [r.upper, ...r.upperCi]);
  });
});

describe('repeatability', () => {
  it('is 1.96 √2 times the SD within subjects', () => {
    const within = withinSubjects([[10, 12], [20, 19], [31, 35, 33]]);
    expectClose(within.variance, (2 + 0.5 + 8) / 4);
    const r = repeatability(within, { coverage: 0.95, level: 0.95 });
    expectClose(r.value, 1.959963984540054 * Math.SQRT2 * Math.sqrt(2.625));
    expect(r.low).toBeLessThan(r.value);
    expect(r.high).toBeGreaterThan(r.value);
  });

  it('needs repeated measurements', () => {
    expect(repeatability(withinSubjects([[1], [2]]), { coverage: 0.95, level: 0.95 }).value).toBeNaN();
    expect(varyingLimits([[1], [2], [4]], { coverage: 0.95, level: 0.95 })).toBeNull();
    expect(constantLimits([[1], [2]], [[1], [3]], { coverage: 0.95, level: 0.95 })).toBeNull();
  });
});

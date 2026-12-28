import { describe, expect, it } from 'vitest';
import { testAccuracy } from '@core/stats/diagnostic';
import {
  areaInterval, aucCovariance, automaticDirection, binormalArea, binormalPartialArea, binormalPoints, binormalSensitivity, chooseCutoff, correctedPartialArea,
  type Direction, fitBinormal, hanleyMcNeilSe, partialArea, type Roc, rocCurve, sensitivityAt, testAllEqual, testDifference, testIndependent
} from '@core/stats/roc';
import {
  affordableReplicates, bootstrapBand, bootstrapCovariance, bootstrapInterval, bootstrapRocs, type RocBootstrapOptions
} from '@core/stats/rocBootstrap';
import reference from '../reference/roc.json';
import { expectClose } from './close';

type Row = (typeof reference.sah)[number];
const sah = reference.sah;
const curveOf = (rows: readonly Row[], key: 's100b' | 'ndka' | 'wfns', direction: Direction = 'higher'): Roc =>
  rocCurve(rows.filter((r) => r.outcome === 1).map((r) => r[key]), rows.filter((r) => r.outcome === 0).map((r) => r[key]), direction)!;
const { x, y } = reference.smallData;
const small = rocCurve(x.filter((_, i) => y[i] === 1), x.filter((_, i) => y[i] === 0), 'lower')!;

const cases = [
  { name: 's100b', roc: curveOf(sah, 's100b'), r: reference.s100b },
  { name: 'ndka', roc: curveOf(sah, 'ndka'), r: reference.ndka },
  { name: 'wfns', roc: curveOf(sah, 'wfns'), r: reference.wfns },
  { name: 'small, lower in disease', roc: small, r: reference.small }
];

describe.each(cases)('ROC curve of $name', ({ roc, r }) => {
  it('has the points and area of pROC', () => {
    // pROC starts where everybody tests positive.
    const own = [...roc.points].reverse();
    expect(own).toHaveLength(r.se_all.length);
    own.forEach((p, i) => {
      expectClose(p.sensitivity, r.se_all[i]!, 1e-12);
      expectClose(p.specificity, r.sp_all[i]!, 1e-12);
    });
    expectClose(roc.auc, r.auc, 1e-12);
  });

  it('has the standard errors, intervals and P values', () => {
    const se = Math.sqrt(aucCovariance([roc])[0]![0]!);
    expectClose(se, r.se);
    expectClose(hanleyMcNeilSe(roc.auc, roc.cases, roc.controls), r.hanleySe);
    for (const [level, expected] of [[0.9, r.delong90], [0.95, r.delong95]] as const) {
      const own = areaInterval(roc.auc, se, level);
      expectClose(own.low, expected[0]!);
      expectClose(own.high, expected[1]!);
      expectClose(own.p, r.p);
    }
    const logit = areaInterval(roc.auc, se, 0.95, true);
    expectClose(logit.low, r.logit95[0]!);
    expectClose(logit.high, r.logit95[1]!);
    expectClose(logit.p, r.pLogit);
  });

  it('has the partial areas and the sensitivities between points', () => {
    for (const p of r.partial) {
      const range = { axis: p.axis as 'specificity' | 'sensitivity', from: p.from, to: p.to };
      const area = partialArea(roc.points, range);
      expectClose(area, p.raw);
      expectClose(correctedPartialArea(area, range), p.corrected);
    }
    for (const { sp, se } of r.atSpecificity) expectClose(sensitivityAt(roc.points, sp), se, 1e-9, `at ${sp}`);
  });

  it('has the best cut-offs, on the same side of every patient', () => {
    for (const [method, expected] of [['youden', r.youden], ['topleft', r.topleft]] as const) {
      const own = chooseCutoff(roc, { method })!;
      const found = expected.find((e) => e.tp === own.tp && e.fp === own.fp);
      expect(found, `${method}: ${JSON.stringify(own)}`).toBeDefined();
      expect(own.ties).toHaveLength(expected.length - 1);
      // pROC names the midpoint between two observed values.
      const next = roc.points[roc.points.findIndex((p) => p.value === own.value) + 1]?.value ?? NaN;
      expectClose((own.value + next) / 2, found!.threshold, 1e-9);
    }
  });
});

describe('smooth curves', () => {
  it('match smooth(method = "binormal")', () => {
    for (const { roc, r } of cases.slice(0, 3)) {
      const fit = fitBinormal(roc)!;
      expectClose(fit.intercept, r.smooth.intercept);
      expectClose(fit.slope, r.smooth.slope);
      expectClose(binormalArea(fit), r.smooth.auc);
      // pROC reads these off 512 points of the curve; this uses the curve itself.
      for (const { sp, se } of r.smooth.at) expectClose(binormalSensitivity(fit, sp), se, 1e-3);
      const range = { axis: 'specificity', from: 0.8, to: 1 } as const;
      expectClose(correctedPartialArea(binormalPartialArea(fit, range), range), r.smooth.partial!, 1e-3);
    }
  });
  it('are refused when the fitted curve does not rise', () => {
    expect(Math.abs(reference.small.smooth.slope)).toBeLessThan(1e-9);
    expect(fitBinormal(small)).toBeNull();
  });
  it('are drawn from corner to corner without gaps', () => {
    const points = binormalPoints(fitBinormal(cases[2]!.roc)!);
    expect(points[0]).toEqual({ sensitivity: 0, specificity: 1 });
    expect(points.at(-1)).toEqual({ sensitivity: 1, specificity: 0 });
    for (let i = 1; i < points.length; i += 1) {
      expect(points[i]!.sensitivity).toBeGreaterThanOrEqual(points[i - 1]!.sensitivity);
      expect(points[i]!.sensitivity - points[i - 1]!.sensitivity).toBeLessThan(0.05);
    }
  });
});

describe('comparing curves', () => {
  const rocs = cases.slice(0, 3).map((c) => c.roc);
  const v = aucCovariance(rocs);
  it('has the covariances of pROC', () => {
    v.forEach((row, i) => row.forEach((value, j) => expectClose(value, reference.covariance[i]![j]!)));
  });
  it('matches the paired DeLong test', () => {
    for (const p of reference.pairs) {
      const own = testDifference(rocs[p.a]!.auc - rocs[p.b]!.auc, Math.sqrt(v[p.a]![p.a]! + v[p.b]![p.b]! - 2 * v[p.a]![p.b]!), 0.95);
      expectClose(own.statistic, p.z);
      expectClose(own.p, p.p);
      expectClose(own.low, p.ci[0]!);
      expectClose(own.high, p.ci[1]!);
    }
  });
  it('matches the unpaired DeLong test', () => {
    const [w, m] = [1, 0].map((sex) => {
      const roc = curveOf(sah.filter((r) => r.female === sex), 's100b');
      return { auc: roc.auc, variance: aucCovariance([roc])[0]![0]!, n: roc.cases + roc.controls };
    });
    const own = testIndependent(w!, m!, 0.95);
    expectClose(own.statistic, reference.unpaired.t);
    expectClose(own.df, reference.unpaired.df);
    expectClose(own.p, reference.unpaired.p);
  });
  it('tests three or more curves at once', () => {
    const paired = testAllEqual(rocs.map((r) => r.auc), v)!;
    expectClose(paired.chi2, reference.overall.chi2);
    expect(paired.df).toBe(2);
    expectClose(paired.p, reference.overall.p);
    // As R's cut(1:113, 3).
    const thirds = [sah.slice(0, 38), sah.slice(38, 75), sah.slice(75)].map((rows) => curveOf(rows, 's100b'));
    const independent = thirds.map((a, i) => thirds.map((_, j) => (i === j ? aucCovariance([a])[0]![0]! : 0)));
    expectClose(testAllEqual(thirds.map((r) => r.auc), independent)!.chi2, reference.groups.chi2);
  });
  it('counts a marker that is there twice only once', () => {
    const twice = [rocs[0]!, rocs[1]!, rocs[1]!];
    const own = testAllEqual(twice.map((r) => r.auc), aucCovariance(twice))!;
    expect(own.df).toBe(1);
    expectClose(own.p, reference.pairs[0]!.p);
    expect(testAllEqual([0.7, 0.7], aucCovariance([rocs[0]!, rocs[0]!]))).toBeNull();
    expect(testDifference(0, 0, 0.95).p).toBe(1);
  });
});

describe('bootstrap', () => {
  const options: RocBootstrapOptions = { replicates: 10000, seed: 7, smooth: false, partial: null, specificities: [] };
  const near = (own: number, expected: number, within: number) => expect(Math.abs(own - expected)).toBeLessThan(within);
  it('gives the band of ci.se', () => {
    const { band, bandLower } = reference.boot;
    const own = bootstrapBand(bootstrapRocs([cases[0]!.roc], { ...options, specificities: band.sp }), 0, 0.95);
    // Sensitivities move in steps of 1/41, so a percentile can land one step away.
    own.forEach((b, i) => { near(b.low, band.low[i]!, 0.025); near(b.high, band.high[i]!, 0.025); });
    const lower = rocCurve(sah.filter((r) => r.outcome === 1).map((r) => -r.ndka), sah.filter((r) => r.outcome === 0).map((r) => -r.ndka), 'lower')!;
    bootstrapBand(bootstrapRocs([lower], { ...options, specificities: bandLower.sp }), 0, 0.95)
      .forEach((b, i) => { near(b.low, bandLower.low[i]!, 0.025); near(b.high, bandLower.high[i]!, 0.025); });
  });
  it('gives the intervals of partial and smoothed areas', () => {
    const partial = { axis: 'specificity', from: 0.8, to: 1, corrected: true } as const;
    const a = bootstrapInterval(bootstrapRocs([cases[0]!.roc], { ...options, partial }), 0, 0.95);
    near(a.low, reference.boot.partial[0]!, 0.006);
    near(a.high, reference.boot.partial[1]!, 0.006);
    const b = bootstrapInterval(bootstrapRocs([cases[0]!.roc], { ...options, smooth: true }), 0, 0.95);
    near(b.low, reference.boot.smooth[0]!, 0.008);
    near(b.high, reference.boot.smooth[1]!, 0.008);
  });
  it('compares partial areas as roc.test(method = "bootstrap")', () => {
    const partial = { axis: 'specificity', from: 0.8, to: 1, corrected: false } as const;
    const v = bootstrapCovariance(bootstrapRocs([cases[0]!.roc, cases[1]!.roc], { ...options, partial }));
    const areas = [cases[0]!, cases[1]!].map((c) => partialArea(c.roc.points, partial));
    near(testDifference(areas[0]! - areas[1]!, Math.sqrt(v[0]![0]! + v[1]![1]! - 2 * v[0]![1]!), 0.95).statistic, reference.boot.test.z, 0.04);
  });
  it('agrees with the formula for the whole area and never changes from run to run', () => {
    const rocs = cases.slice(0, 3).map((c) => c.roc);
    const a = bootstrapRocs(rocs, options);
    const v = bootstrapCovariance(a);
    aucCovariance(rocs).forEach((row, i) => row.forEach((value, j) => near(v[i]![j]!, value, 0.0002)));
    expect(bootstrapRocs(rocs, options).areas).toEqual(a.areas);
  });
  it('keeps within its budget for large data', () => {
    expect(affordableReplicates(2000, 200, 3)).toBe(2000);
    expect(affordableReplicates(2000, 2000, 8)).toBe(600);
    expect(affordableReplicates(2000, 50000, 8)).toBe(500);
  });
});

describe('cut-offs by other rules', () => {
  const { roc } = cases[0]!;
  it('reach a wanted sensitivity or specificity at the least cost', () => {
    const a = chooseCutoff(roc, { method: 'sensitivity', target: 0.9 })!;
    expect(a.sensitivity).toBeGreaterThanOrEqual(0.9);
    for (const p of roc.points) if (p.sensitivity >= 0.9) expect(p.specificity).toBeLessThanOrEqual(a.specificity);
    const b = chooseCutoff(roc, { method: 'specificity', target: 0.95 })!;
    expect(b.specificity).toBeGreaterThanOrEqual(0.95);
    for (const p of roc.points) if (p.specificity >= 0.95) expect(p.sensitivity).toBeLessThanOrEqual(b.sensitivity);
  });
  it('count a typed value as positive', () => {
    const typed = chooseCutoff(roc, { method: 'value', value: 0.205 })!;
    expect([typed.tp, typed.fp, typed.value]).toEqual([26, 14, 0.205]);
    expect(chooseCutoff(small, { method: 'value', value: 5 })!.tp).toBe(4);
    expect(chooseCutoff(roc, { method: 'value', value: 99 })!.tp).toBe(0);
  });
});

describe('accuracy at a cut-off', () => {
  it('matches the published formulas', () => {
    for (const r of reference.accuracy) {
      const own = testAccuracy(r, { level: r.level, interval: 'wilson' });
      const exact = testAccuracy(r, { level: r.level, interval: 'exact' });
      for (const key of ['sensitivity', 'specificity', 'ppv', 'npv', 'accuracy'] as const) {
        expectClose(own[key].value, r[key].value, 1e-9, key);
        expectClose(own[key].low, r[key].wilson[0]!, 1e-6, key);
        expectClose(own[key].high, r[key].wilson[1]!, 1e-6, key);
        expectClose(exact[key].low, r[key].exact[0]!, 1e-6, key);
        expectClose(exact[key].high, r[key].exact[1]!, 1e-6, key);
      }
      for (const key of ['lrPositive', 'lrNegative', 'oddsRatio'] as const) {
        expectClose(own[key].value, r[key].value, 1e-9, key);
        expectClose(own[key].low, r[key].ci[0]!, 1e-6, key);
        expectClose(own[key].high, r[key].ci[1]!, 1e-6, key);
      }
      const at = testAccuracy(r, { level: r.level, interval: 'wilson', prevalence: r.prevalence });
      for (const [key, e] of [['ppv', r.ppvAt], ['npv', r.npvAt]] as const) {
        expectClose(at[key].value, e.value, 1e-9, key);
        expectClose(at[key].low, e.ci[0]!, 1e-6, key);
        expectClose(at[key].high, e.ci[1]!, 1e-6, key);
      }
    }
  });
  it('leaves out intervals that are not defined', () => {
    const a = testAccuracy({ tp: 10, fp: 0, fn: 2, tn: 12 }, { level: 0.95, interval: 'wilson' });
    expect(a.lrPositive.value).toBe(Infinity);
    expect(a.lrPositive.low).toBeNaN();
    expect(a.oddsRatio.low).toBeNaN();
    expect(testAccuracy({ tp: 10, fp: 0, fn: 2, tn: 12 }, { level: 0.95, interval: 'wilson', prevalence: 0.2 }).ppv.value).toBe(1);
    const none = testAccuracy({ tp: 0, fp: 0, fn: 5, tn: 5 }, { level: 0.95, interval: 'exact' });
    expect(none.ppv.value).toBeNaN();
    expect(none.lrPositive.value).toBeNaN();
  });
});

it('takes the direction from the medians', () => {
  expect(automaticDirection([3, 4, 5], [1, 2, 9])).toBe('higher');
  expect(automaticDirection([1, 1, 2], [2, 3])).toBe('lower');
  expect(automaticDirection([1, 2], [1, 2])).toBe('higher');
  expect(rocCurve([], [1], 'higher')).toBeNull();
});

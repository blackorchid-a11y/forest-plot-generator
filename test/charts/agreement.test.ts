import { describe, expect, it } from 'vitest';
import { agreementCompute, type AgreementResult } from '@charts/agreement/compute';
import { agreementDescribe } from '@charts/agreement/describe';
import { agreementGallery } from '@charts/agreement/samples';
import { agreementSpec } from '@charts/agreement/spec';
import { axisTitles, equation, lineNames } from '@charts/agreement/text';
import { type Dataset, viewTable } from '@core/data/dataset';
import { DEFAULT_NUMBER_FORMAT } from '@core/format/numbers';
import { LEGEND_POSITIONS } from '@core/legend';
import type { SceneNode } from '@core/scene/types';
import { DEFAULT_STYLE } from '@core/style';
import { plainText } from '@core/text/rich';
import reference from '../reference/agreement.json';
import { type Cells, drawChart, expectClean, makeData, random, tableOf } from '../support/figures';

const { peakFlow, trend, peakFlowTwice, unbalanced } = reference;
const spec = (patch: object = {}) => agreementSpec.read({ ...agreementSpec.default(), ...patch });
const zip = (...columns: (readonly (number | string)[])[]): Cells => columns[0]!.map((_, i) => columns.map((c) => c[i]!));
const allText = (nodes: readonly SceneNode[]): string[] => nodes.flatMap((n) => (n.kind === 'text' ? [plainText(n.text).replaceAll('\u00A0', ' ')] : n.kind === 'group' ? allText(n.children) : []));
const messages = (r: AgreementResult) => r.issues.map((i) => i.message).join('\n');
const XY = ['x', 'y'];
const flow = zip(peakFlow.x, peakFlow.y);

describe('what is worked out', () => {
  it('gives the bias and limits, in either direction', () => {
    const r = agreementCompute(tableOf(XY, flow), spec());
    expect(r.limits!.bias.value).toBeCloseTo(peakFlow.plain.bias, 10);
    expect(r.limits!.upper.low).toBeCloseTo(peakFlow.plain.upperExact[0]!, 6);
    expect(r).toMatchObject({ pairs: 17, subjects: 17, missing: 0, repeats: null, method: 'constant' });
    const back = agreementCompute(tableOf(XY, flow), spec({ order: 'bMinusA' }));
    expect(back.limits!.bias.value).toBeCloseTo(-peakFlow.plain.bias, 10);
    expect(back.limits!.upper.value).toBeCloseTo(-r.limits!.lower.value, 10);
    expect(messages(r)).toContain('only 17 pairs');
  });

  it('does not claim intervals of centiles that cannot be worked out', () => {
    const s = spec({ limits: 'percentile', acceptHigh: 500 });
    const r = agreementCompute(tableOf(XY, Array.from({ length: 37 }, (_, i) => [100 + i * 3, 100 + i * 3 + ((i * 7) % 11) - 5])), s);
    expect(r.acceptance!.verdict).toBe('unknown');
    const d = agreementDescribe(r, s, { style: DEFAULT_STYLE });
    expect(d.methods).toContain('without confidence intervals');
    expect(JSON.stringify(d.tables)).not.toContain('do not: more');
  });

  it('gives percentages of the mean or of a method, and ratios', () => {
    const percent = agreementCompute(tableOf(XY, flow), spec({ difference: 'percent' }));
    expect(percent.limits!.lower.value).toBeCloseTo(peakFlow.percent.lower, 8);
    const ofA = agreementCompute(tableOf(XY, flow), spec({ difference: 'percent', against: 'a' }));
    expect(ofA.limits!.upper.value).toBeCloseTo(peakFlow.percentOfA.upper, 8);
    expect(ofA.points[0]!.x).toBe(peakFlow.x[0]);
    const ratio = agreementCompute(tableOf(XY, flow), spec({ difference: 'ratio' }));
    expect(ratio.limits!.bias.value).toBeCloseTo(Math.exp(peakFlow.ratio.bias), 10);
    expect(ratio.limits!.upper.high).toBeCloseTo(Math.exp(peakFlow.ratio.upperExact[1]!), 6);
    expect(ratio.points[0]!.difference).toBeCloseTo(peakFlow.x[0]! / peakFlow.y[0]!, 12);
  });

  it('uses the methods for repeated measurements when subjects return', () => {
    const roles = ['id', 'x', 'y'];
    const rows = zip(unbalanced.id, unbalanced.x, unbalanced.y);
    const varying = agreementCompute(tableOf(roles, rows), spec());
    expect(varying).toMatchObject({ repeats: 'varying', subjects: 14, pairs: 52 });
    expect(varying.limits!.upper.value).toBeCloseTo(unbalanced.varying.upper, 8);
    expect(varying.points).toHaveLength(52);
    const constant = agreementCompute(tableOf(roles, rows), spec({ repeats: 'constant' }));
    expect(constant.limits!.lower.low).toBeCloseTo(unbalanced.constant.lowerCi[0]!, 6);
    expect(constant.points).toHaveLength(14);
    expect(constant.repeatability!.a.value).toBeCloseTo(1.959963984540054 * Math.sqrt(2 * unbalanced.constant.withinX), 6);
    const back = agreementCompute(tableOf(roles, rows), spec({ repeats: 'constant', order: 'bMinusA' }));
    expect(back.limits!.upper.high).toBeCloseTo(-unbalanced.constant.lowerCi[0]!, 6);
    // One row for each subject is the ordinary case.
    expect(agreementCompute(tableOf(roles, flow.map((r, i) => [i, ...r])), spec()).repeats).toBeNull();
  });

  it('keeps unpaired repeats when the true value is constant', () => {
    const { id, x, y } = peakFlowTwice;
    const rows = zip(id, x, y).map((r, i) => (i === 4 ? [r[0]!, r[1]!, ''] : [...r]));
    const constant = agreementCompute(tableOf(['id', 'x', 'y'], rows), spec({ repeats: 'constant' }));
    expect(constant.missing).toBe(0);
    expect(constant.pairs).toBe(34);
    const varying = agreementCompute(tableOf(['id', 'x', 'y'], rows), spec());
    expect(varying.missing).toBe(1);
    expect(varying.pairs).toBe(33);
  });

  it('says which rows it leaves out', () => {
    const r = agreementCompute(tableOf(XY, [...flow, [400, ''], ['', 410], ['abc', 420]]), spec());
    expect(r).toMatchObject({ pairs: 17, missing: 3 });
    expect(messages(r)).toContain('Row 18 has only one of the two measurements');
    expect(messages(r)).toContain('“abc” is not a number');
    expect(r.issues.find((i) => i.message.startsWith('Row 18'))).toMatchObject({ role: 'y' });
    const ratio = agreementCompute(tableOf(XY, [...flow, [0, 5]]), spec({ difference: 'ratio' }));
    expect(ratio.pairs).toBe(17);
    expect(messages(ratio)).toContain('a ratio needs values above 0');
  });

  it('hints at limits that suit the data better', () => {
    const r = agreementCompute(tableOf(XY, zip(trend.x, trend.y)), spec());
    expect(messages(r)).toContain('changes with the size of the measurement');
    const sloping = agreementCompute(tableOf(XY, zip(trend.x, trend.y)), spec({ limits: 'regression' }));
    expect(sloping.curve!.length).toBeGreaterThan(20);
    expect(sloping.trend!.varying).toBe(true);
    expect(sloping.limits).toBeNull();
    // With sloping limits it is the residuals that have to be normal, on the scale of their own scatter.
    expect(sloping.normality!.p).toBeCloseTo(trend.slope.shapiroScaled, 6);
    const even = agreementCompute(tableOf(XY, zip(trend.x, trend.y)), spec({ limits: 'regression', spread: 'constant' }));
    expect(even.normality!.p).toBeCloseTo(trend.slope.shapiro, 6);
    expect(messages(sloping)).toBe('');
    const rng = random(12);
    const skewed = Array.from({ length: 60 }, (_, i) => [50 + i, 50 + i + Math.log(rng.next())]);
    expect(messages(agreementCompute(tableOf(XY, skewed), spec()))).toContain('normally distributed');
  });

  it('judges the acceptable difference', () => {
    const judge = (patch: object) => agreementCompute(tableOf(XY, flow), spec(patch)).acceptance;
    expect(judge({ acceptHigh: 150 })).toMatchObject({ low: -150, high: 150, verdict: 'good', within: 1 });
    expect(judge({ acceptHigh: 80 })).toMatchObject({ verdict: 'limits' });
    expect(judge({ acceptLow: -20, acceptHigh: 40 })).toMatchObject({ low: -20, high: 40, verdict: 'outside' });
    expect(judge({ acceptHigh: 1.25, difference: 'ratio' })!.low).toBeCloseTo(0.8, 12);
    expect(judge({ acceptHigh: 0 })).toBeNull();
    expect(judge({ acceptHigh: -3, difference: 'ratio' })).toBeNull();
    expect(judge({})).toBeNull();
  });

  it('leaves hidden groups out of the limits', () => {
    const rows = flow.map((r, i) => [...r, i < 8 ? 'Ward' : 'Clinic']);
    const roles = [...XY, 'group'];
    const all = agreementCompute(tableOf(roles, rows), spec());
    expect(all.byGroup.map((g) => g.pairs)).toEqual([8, 9]);
    const one = agreementCompute(tableOf(roles, rows), spec({ groups: { styles: { Ward: { hidden: true } } } }));
    expect(one.pairs).toBe(9);
    expect(one.names).toEqual(['Ward', 'Clinic']);
  });

  it('copes with too little data and with no variation', () => {
    expect(agreementCompute(tableOf(XY, []), spec()).empty).toContain('one row per patient');
    expect(agreementCompute(tableOf(['x'], [[1]]), spec()).empty).toContain('two columns');
    expect(agreementCompute(tableOf(XY, [[1, 2], [2, 3]]), spec()).empty).toContain('at least 3 pairs');
    const same = Array.from({ length: 8 }, (_, i) => [i, i]);
    const { scene, result } = drawChart<AgreementResult>('agreement', {}, XY, same);
    expect(result.limits).toMatchObject({ sd: 0, bias: { value: 0 } });
    expectClean(scene);
    expect(allText(scene.nodes).join(' ')).not.toMatch(/NaN/);
  });

  it('is quick enough for two thousand pairs', () => {
    const rng = random(4);
    const table = tableOf(['x', 'y', 'group'], Array.from({ length: 2000 }, (_, i) => { const t = 100 + 20 * rng.normal(); return [(t + 4 * rng.normal()).toFixed(1), (t + 4 * rng.normal()).toFixed(1), `G${i % 3}`]; }));
    agreementCompute(table, spec());
    // The fastest run: the others also measure what else the machine is doing.
    const times = Array.from({ length: 8 }, () => {
      const start = performance.now();
      agreementCompute(table, spec());
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(60);
  });
});

describe('what the figure says', () => {
  const draw = (patch: object = {}, rows: Cells = flow, roles = XY, options = {}) => drawChart<AgreementResult>('agreement', patch, roles, rows, options);

  it('writes the values at the ends of the lines', () => {
    const words = allText(draw().scene.nodes);
    expect(words).toEqual(expect.arrayContaining(['Upper limit', '73.9', 'Mean', '−2.1', 'Lower limit', '−78.1']));
    expect(allText(draw({ labels: 'sd', labelInterval: true }).scene.nodes)).toEqual(expect.arrayContaining(['+1.96 SD', '−1.96 SD', '(48.9–119.9)', '(−124.2 to −53.1)']));
    expect(allText(draw({ labels: 'none' }).scene.nodes)).not.toContain('73.9');
    expect(allText(draw({ limits: 'percentile', labels: 'sd', coverage: 0.9 }).scene.nodes)).toEqual(expect.arrayContaining(['95th centile', '5th centile', 'Median']));
  });

  it('names the methods, and takes a shared unit out of the headings', () => {
    const { dataset, mapping } = makeData(XY, flow);
    const named: Dataset = { ...dataset, columns: dataset.columns.map((c, i) => ({ ...c, name: ['Large meter (L/min)', 'Mini meter (L/min)'][i]! })) };
    const r = agreementCompute(viewTable(named, mapping), spec());
    expect(r).toMatchObject({ a: 'Large meter', b: 'Mini meter', unit: 'L/min' });
    expect(axisTitles(r, spec())).toEqual({ x: 'Mean of Large meter and Mini meter (L/min)', y: 'Difference, Large meter − Mini meter (L/min)' });
    expect(axisTitles(r, spec({ difference: 'percent', order: 'bMinusA' })).y).toBe('Difference, Mini meter − Large meter (% of mean)');
    expect(axisTitles(r, spec({ difference: 'ratio', against: 'b' }))).toEqual({ x: 'Mini meter (L/min)', y: 'Ratio, Large meter / Mini meter' });
  });

  it('writes centiles and equations properly', () => {
    const names = (coverage: number) => lineNames({ method: 'percentile' }, spec({ coverage, labels: 'sd' }), DEFAULT_NUMBER_FORMAT);
    expect(names(0.95)).toEqual({ upper: '97.5th centile', bias: 'Median', lower: '2.5th centile' });
    expect(names(0.99).lower).toBe('0.5th centile');
    expect(plainText(equation(-2.84, 0.0975, 1, DEFAULT_NUMBER_FORMAT))).toBe('0.098\u2009x − 2.8');
  });

  it('gives every point its row, and draws a subject once when the true value is constant', () => {
    const count = (nodes: readonly SceneNode[]): number => nodes.reduce((n, node) => n + (node.target?.startsWith('row:') ? 1 : 0) + (node.kind === 'group' ? count(node.children) : 0), 0);
    expect(count(draw().scene.nodes)).toBe(17);
    const rows = zip(peakFlowTwice.id, peakFlowTwice.x, peakFlowTwice.y);
    expect(count(draw({}, rows, ['id', 'x', 'y']).scene.nodes)).toBe(34);
    expect(count(draw({ repeats: 'constant' }, rows, ['id', 'x', 'y']).scene.nodes)).toBe(17);
  });

  it('tells everything in the results', () => {
    const rows = zip(trend.x, trend.y);
    const cases: [object, RegExp][] = [
      [{ acceptHigh: 10 }, /exact 95% confidence intervals.*paired t test.*Shapiro/s],
      [{ interval: 'approximate', difference: 'percent' }, /percentage of their mean.*approximate/s],
      [{ limits: 'regression' }, /straight line on the size.*bootstrap samples/s],
      [{ limits: 'regression', spread: 'constant', difference: 'ratio' }, /log scale.*noncentral t/s],
      [{ limits: 'percentile' }, /centiles between which 95%/]
    ];
    for (const [patch, methods] of cases) {
      const chosen = spec(patch);
      const told = agreementDescribe(agreementCompute(tableOf(XY, rows), chosen), chosen, { style: DEFAULT_STYLE });
      expect(told.methods).toMatch(methods);
      expect(JSON.stringify(told)).not.toMatch(/NaN|undefined|\*|Infinity/);
      for (const table of told.tables) for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
      expect(told.tables.map((t) => t.title)).toEqual(expect.arrayContaining(['Checks of the assumptions', 'Reliability']));
    }
    const chosen = spec({ repeats: 'constant' });
    const repeated = agreementDescribe(agreementCompute(tableOf(['id', 'x', 'y'], zip(unbalanced.id, unbalanced.x, unbalanced.y)), chosen), chosen, { style: DEFAULT_STYLE });
    expect(repeated.methods).toMatch(/stays constant within a subject.*Zou/s);
    expect(JSON.stringify(repeated.tables)).toContain('Repeatability coefficient of x 1');
  });

  it('draws its own examples without a warning', () => {
    const [plain, repeated] = agreementGallery.map(({ sample }) => {
      const roles = sample.columns.map((c) => c.role);
      const { scene, result, warnings } = drawChart<AgreementResult>('agreement', sample.spec ?? {}, roles, sample.rows);
      expect(result.issues).toEqual([]);
      expect(warnings).toEqual([]);
      expectClean(scene);
      return result;
    });
    expect(plain).toMatchObject({ pairs: 84, repeats: null });
    expect(repeated).toMatchObject({ pairs: 96, subjects: 32, repeats: 'varying', acceptance: { verdict: 'good' } });
  });
});

describe('any figure', () => {
  it('stays clean whatever the data and settings', () => {
    const rng = random(77);
    for (let i = 0; i < 260; i += 1) {
      const n = rng.int(3, 70);
      const magnitude = 10 ** rng.int(-5, 6);
      const grouped = rng.next() < 0.3;
      const repeated = rng.next() < 0.3;
      const noise = 10 ** (-3 * rng.next());
      const rows = Array.from({ length: n }, (_, r) => {
        const truth = 5 + rng.next() * 10;
        const value = () => (rng.next() < 0.03 ? '' : Number(((truth + noise * rng.normal() * truth) * magnitude).toPrecision(5)));
        return [value(), value(), ...(grouped ? [rng.pick(['Ward', 'Clinic', 'Intensive care unit of the hospital'])] : []), ...(repeated ? [`S${r % Math.ceil(n / 3)}`] : [])];
      });
      const roles = [...XY, ...(grouped ? ['group'] : []), ...(repeated ? ['id'] : [])];
      const acceptance = rng.next() < 0.3 ? rng.next() * 3 : null;
      const chosen = {
        nameA: rng.next() < 0.6 ? rng.label(6) : '', nameB: rng.next() < 0.6 ? rng.label(4) : '', unit: rng.pick(['', 'mmHg', 'mL/min/1.73 m^2^']), order: rng.pick(['aMinusB', 'bMinusA']),
        difference: rng.pick(['absolute', 'percent', 'ratio']), against: rng.pick(['mean', 'a', 'b']), repeats: rng.pick(['varying', 'constant']),
        limits: rng.pick(['constant', 'constant', 'regression', 'percentile']), spread: rng.pick(['auto', 'constant', 'varying']), coverage: rng.pick([0.9, 0.95, 0.99]), interval: rng.pick(['exact', 'approximate']),
        acceptHigh: acceptance, bands: rng.next() < 0.8, zero: rng.next() < 0.8, trend: rng.next() < 0.3, labels: rng.pick(['words', 'sd', 'value', 'none']), labelInterval: rng.next() < 0.4,
        points: rng.pick(['filled', 'open']), legend: rng.pick(LEGEND_POSITIONS.map((p) => p.value)), decimals: rng.pick([null, null, 0, 5]), box: rng.next() < 0.3,
        x: { scale: rng.next() < 0.2 ? 'log' : 'linear', grid: rng.next() < 0.2, title: rng.next() < 0.1 ? rng.label(9) : '' }, y: { min: rng.next() < 0.1 ? 0.5 : null }
      };
      const { scene, result } = drawChart<AgreementResult>('agreement', chosen, roles, rows, {
        widthMm: rng.pick([40, 60, 84, 120, 174, 260]), heightMm: rng.pick([null, null, null, 50, 120]), style: { fontSize: rng.pick([6, 8, 8, 10]), font: rng.pick(['arimo', 'tinos'] as const) }
      });
      expectClean(scene, `figure ${i}: ${JSON.stringify(chosen)} ${messages(result)}`);
      expect(allText(scene.nodes).join(' ')).not.toMatch(/NaN|undefined|Infinity/);
    }
  }, 120_000);
});

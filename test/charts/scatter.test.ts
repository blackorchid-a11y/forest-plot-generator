import { describe, expect, it } from 'vitest';
import { scatter } from '@charts/scatter';
import { readList, type ScatterResult, scatterCompute } from '@charts/scatter/compute';
import { keySizes } from '@charts/scatter/points';
import type { ScatterSpec } from '@charts/scatter/spec';
import { equation, statLines } from '@charts/scatter/text';
import { DEFAULT_NUMBER_FORMAT } from '@core/format/numbers';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE } from '@core/style';
import { plainText } from '@core/text/rich';
import reference from '../reference/regression.json';
import { expectClose } from '../stats/close';
import { drawChart, expectClean, random, tableOf } from '../support/figures';

const spec = (changes: object = {}): ScatterSpec => scatter.spec.read({ ...scatter.spec.default(), ...changes });
const { data } = reference;
const rows = data.x.map((x, i) => [x, data.y[i]!, data.g[i]!, data.w[i]!]);
const table = () => tableOf(['x', 'y', 'group', 'size'], rows);
const line = (r: ScatterResult, s: object = {}) => statLines(r, spec(s), (g) => g, DEFAULT_NUMBER_FORMAT).map(plainText);

describe('scatter: analysis', () => {
  it('has nothing to test in a flat line', () => {
    const p = scatterCompute(tableOf(['x', 'y'], [1, 2, 3, 4, 5, 6, 7, 8].map((x) => [x, 0.1])), spec()).sets[0]!.curve!.polynomial!;
    expect([p.f, p.p, p.r2]).toEqual([NaN, NaN, NaN]);
  });

  it('moves a legend that would cover points', () => {
    const cells = Array.from({ length: 961 }, (_, i) => [i % 31, Math.floor(i / 31), i % 2 ? 'a' : 'b']);
    const { warnings } = drawChart('scatter', { legend: 'inside-top-left', fit: 'none' }, ['x', 'y', 'group'], cells);
    expect(warnings.join()).toContain('stands above the graph');
    const free = drawChart('scatter', { legend: 'inside-top-left', fit: 'none' }, ['x', 'y', 'group'], [[0, 0, 'a'], [10, 1, 'b'], [10, 10, 'a']]);
    expect(free.warnings).toEqual([]);
  });

  it('points out groups that run against the whole', () => {
    const cells = [1, 2, 3, 4].flatMap((i) => [[i, 5 - i, 'a'], [i + 10, 25 - i, 'b']]);
    expect(scatterCompute(tableOf(['x', 'y', 'group'], cells), spec()).issues.map((i) => i.message).join()).toContain('runs the other way');
  });

  it('fits each group or all points together, as lm does', () => {
    const all = scatterCompute(tableOf(['x', 'y'], rows), spec());
    const fit = all.sets[0]!.curve!.polynomial!;
    reference.poly[0]!.coef.forEach((c, i) => expectClose(fit.coefficients[i]!.value, c));
    expect(all.overall).toBeNull();

    const groups = scatterCompute(tableOf(['x', 'y', 'group'], rows), spec());
    expect(groups.sets.map((s) => s.group)).toEqual(['a', 'b', 'c']);
    expectClose(groups.comparison!.slopes.p, reference.ancova.plain.slopes.p);
    expectClose(groups.overall!.curve!.polynomial!.coefficients[1]!.value, reference.poly[0]!.coef[1]!);
    expect(line(groups).at(-1)).toMatch(/^Equal slopes: P /);
    expect(scatterCompute(tableOf(['x', 'y', 'group'], rows), spec({ perGroup: false })).sets.map((s) => s.group)).toEqual([null]);
  });

  it('weights the line by the size column when asked', () => {
    const r = scatterCompute(table(), spec({ weighted: true, perGroup: false }));
    expect(r.weighted).toBe(true);
    expectClose(r.sets[0]!.curve!.polynomial!.coefficients[1]!.value, reference.weighted[0]!.coef[1]!);
    expect(scatterCompute(table(), spec({ weighted: true, fit: 'loess' })).weighted).toBe(false);
  });

  it('works on logarithms where the axis is logarithmic, and leaves out what that axis cannot show', () => {
    const points = [1, 10, 100, 1000].map((x) => [x, 5 * x ** 2]);
    const r = scatterCompute(tableOf(['x', 'y'], [...points, [0, 4], [-1, 5]]), spec({ x: { scale: 'log' }, y: { scale: 'log' } }));
    const { coefficients } = r.sets[0]!.curve!.polynomial!;
    expect(coefficients[1]!.value).toBeCloseTo(2, 10);
    expect(coefficients[0]!.value).toBeCloseTo(Math.log10(5), 10);
    expect(r.issues.map((i) => i.message)).toEqual(['2 rows are left out because a logarithmic axis cannot show values of 0 or below.']);
    expect(plainText(equation(r.sets[0]!.curve!, r, DEFAULT_NUMBER_FORMAT)!).replace(/\u00A0/g, ' ')).toBe('log10 y = 0.699 + 2.00 × log10 x');
  });

  it('leaves hidden groups out of the analysis', () => {
    const r = scatterCompute(tableOf(['x', 'y', 'group'], rows), spec({ groups: { order: [], styles: { a: { label: '', color: null, hidden: true } } } }));
    expect(r.sets.map((s) => s.group)).toEqual(['b', 'c']);
    expect(r.overall!.n).toBe(data.g.filter((g) => g !== 'a').length);
    expect(r.groups).toEqual(['a', 'b', 'c']);
  });

  it('reports bad cells and says what to do with an empty table', () => {
    const r = scatterCompute(tableOf(['x', 'y'], [[1, 2], ['?', 3], [4, ''], [2, 3], [3, 5]]), spec());
    expect(r.issues.map((i) => i.message)).toEqual(['Row 2: “?” is not a number.', '2 rows are left out because x or y is missing.']);
    expect(scatterCompute(tableOf(['x', 'y'], []), spec()).empty).toMatch(/one point per row/);
    expect(scatterCompute(tableOf(['x', 'y'], [[1, '']]), spec()).empty).toMatch(/both an x and a y/);
    expect(scatterCompute(tableOf(['x', 'y'], [[0, 1]]), spec({ x: { scale: 'log' } })).empty).toMatch(/linear scale/);
  });

  it('gives no line, and no error, for too few points', () => {
    for (const fit of ['linear', 'quadratic', 'cubic', 'loess', 'deming', 'passing']) {
      for (const few of [[[1, 1]], [[1, 1], [2, 2]], [[1, 1], [1, 2], [1, 3], [1, 4], [1, 9]]]) {
        const { scene, result } = drawChart<ScatterResult>('scatter', { fit }, ['x', 'y'], few);
        expect(result.empty).toBeUndefined();
        expectClean(scene, fit);
      }
    }
  });

  it('adjusts for other columns', () => {
    const r = scatterCompute(tableOf(['x', 'y', 'covariate'], rows.map((row) => [row[0], row[1], row[3]])), spec());
    expect(r.partial!.names).toHaveLength(1);
    expect(line(r).some((l) => l.startsWith('Adjusted r = '))).toBe(true);
  });
});

describe('scatter: text and description', () => {
  it('writes signs and powers properly', () => {
    const r = scatterCompute(tableOf(['x', 'y'], [-2, -1, 0, 1, 2, 3].map((x) => [x, -1 - 2 * x + 0.5 * x * x + (x % 2) * 0.01])), spec({ fit: 'quadratic' }));
    expect(plainText(equation(r.sets[0]!.curve!, r, DEFAULT_NUMBER_FORMAT)!).replace(/[\u2009\u00A0]/g, ' ')).toMatch(/^y = −1\.\d+ − [12]\.\d+ x \+ 0\.\d+ x2$/);
    expect(readList('6.5 7,5; 10')).toEqual([6.5, 7.5, 10]);
    expect(keySizes(940, 20)).toEqual([20, 100, 500]);
  });

  it('describes every kind of line without gaps', () => {
    for (const fit of ['none', 'linear', 'quadratic', 'cubic', 'loess', 'deming', 'passing']) {
      for (const correlation of ['pearson', 'spearman', 'kendall', 'none']) {
        const s = spec({ fit, correlation, band: 'both', identity: true });
        const d = scatter.describe(scatterCompute(tableOf(['x', 'y', 'group'], rows), s), s, { style: DEFAULT_STYLE });
        for (const t of d.tables) for (const row of t.rows) expect(row, t.title).toHaveLength(t.columns.length);
        expect(`${JSON.stringify(d.tables)}${d.methods}${d.legend}${d.alt}`).not.toMatch(/undefined|NaN|\*/);
      }
    }
  });
});

describe('scatter: drawing', () => {
  it('draws thousands of points quickly, and a very large number as few shapes', () => {
    const r = random(3);
    const cloud = (n: number) => Array.from({ length: n }, () => { const x = r.normal(); return [x, x + r.normal()]; });
    for (const [n, limit] of [[2000, 60], [10000, 250]] as const) {
      const points = cloud(n);
      drawChart('scatter', {}, ['x', 'y'], points);
      const started = performance.now();
      const { scene } = drawChart('scatter', { markerScale: 1.1 }, ['x', 'y'], points);
      // The shared test machine is slow; the point is that nothing grows with the square of n.
      expect(performance.now() - started).toBeLessThan(limit * 4);
      const count = (nodes: typeof scene.nodes): number => nodes.reduce((s, node) => s + (node.kind === 'group' ? count(node.children) : 1), 0);
      if (n === 10000) expect(count(scene.nodes)).toBeLessThan(200);
    }
  });

  it('keeps both axes the same when asked', () => {
    const { scene } = drawChart('scatter', { equal: true }, ['x', 'y'], [[1, 20], [5, 24], [9, 31], [12, 38]]);
    const labels = (target: string) => collectText(scene.nodes, 'arimo').filter((t) => t.node.target === target && /^\d+$/.test(t.node.text)).map((t) => t.node.text);
    expect(labels('axis.x')).toEqual(labels('axis.y'));
  });

  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const r = random(seed);
      const count = r.pick([1, 3, 6, 20, 60, 400]);
      const groups = r.pick([0, 0, 2, 3, 8]);
      const scale = r.pick([1, 1, 1e-4, 1e5]);
      const long = r.next() < 0.3;
      const points = Array.from({ length: count }, (_, i) => {
        const x = Math.abs(r.normal()) * scale + scale * 0.01;
        return [x, x * r.pick([1, 2]) + Math.abs(r.normal()) * scale * 0.4, groups ? `Group ${i % groups} ${long ? 'with a much longer name than usual' : ''}` : '', r.label(4), r.int(1, 5000)];
      });
      const roles = ['x', 'y', 'group', ...(r.next() < 0.4 ? ['label'] : ['extra']), ...(r.next() < 0.3 ? ['size'] : ['other'])];
      const axis = () => ({ title: r.pick(['', 'A very long axis title that explains the measurement in great detail']), scale: r.pick(['linear', 'linear', 'log']), grid: r.next() < 0.3 });
      const settings = {
        fit: r.pick(['none', 'linear', 'linear', 'quadratic', 'cubic', 'loess', 'deming', 'passing']), correlation: r.pick(['pearson', 'spearman', 'kendall', 'none']),
        band: r.pick(['none', 'confidence', 'both']), perGroup: r.next() < 0.6, x: axis(), y: axis(), equal: r.next() < 0.2, identity: r.next() < 0.3, extend: r.next() < 0.3, rug: r.next() < 0.2,
        text: { r: true, p: true, ci: r.next() < 0.5, equation: r.next() < 0.5, r2: r.next() < 0.5, n: r.next() < 0.5, slopes: true },
        textPlace: r.pick(['auto', 'auto', 'top-left', 'bottom-right', 'above']), legend: r.pick(['top', 'bottom', 'right', 'inside-top-left', 'inside-bottom-right', 'none'])
      };
      const options = {
        ...r.pick([{ widthMm: 40 }, { widthMm: 60 }, { widthMm: 84 }, { widthMm: 174 }, { widthMm: 260 }, { widthMm: 130, heightMm: 100 }]),
        style: { font: r.pick(['arimo', 'tinos', 'carlito', 'sourcesans3'] as const), fontSize: r.pick([6, 8, 8, 10]), palette: r.pick(['clinical', 'grey'] as const) }
      };
      const drawn = drawChart<ScatterResult>('scatter', settings, roles, points, options);
      expectClean(drawn.scene, `seed ${seed} ${JSON.stringify({ ...settings, ...options, roles, count, groups, scale, long })}`);
    }
  });
});

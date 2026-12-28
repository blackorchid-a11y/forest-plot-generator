import { describe, expect, it } from 'vitest';
import { forest } from '@charts/forest';
import { forestColumns } from '@charts/forest/columns';
import { type ForestResult, forestCompute } from '@charts/forest/compute';
import { MEASURES_FOR } from '@charts/forest/spec';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE } from '@core/style';
import { drawChart, expectClean, random, tableOf } from '../support/figures';

const spec = (changes: object = {}) => forest.spec.read({ ...forest.spec.default(), ...changes });
const ESTIMATES = ['label', 'estimate', 'low', 'high'];
const COUNTS = ['label', 'e1', 'n1', 'e2', 'n2'];

describe('forest: reading rows', () => {
  it('keeps unusable rows in the figure and says what is wrong', () => {
    const r = forestCompute(tableOf(ESTIMATES, [
      ['A', 1.2, 1, 1.5], ['B', 'abc', 1, 2], ['C', 2, 3, 4], ['D', -1, 0.5, 2], ['E', 1.1, '', ''], ['F', '', '', '']
    ]), spec());
    expect(r.sections[0]!.rows.map((x) => x.interval !== null)).toEqual([true, false, false, false, false, false]);
    expect(r.issues.map((i) => i.message)).toEqual([
      'B: “abc” is not a number.', 'B: needs an estimate and both ends of the interval.',
      'C: the estimate has to lie between the lower and upper limit.',
      'D: a ratio and its interval have to be above 0.', 'E: needs an estimate and both ends of the interval.'
    ]);
  });

  it('allows negative values for differences', () => {
    const r = forestCompute(tableOf(ESTIMATES, [['A', -2, -4, 0.5]]), spec({ measure: 'MD' }));
    expect(r.issues).toEqual([]);
    expect(r.nullValue).toBe(0);
  });

  it('shows as many decimals as were typed', () => {
    expect(forestCompute(tableOf(ESTIMATES, [['A', '1.2', '1.0', '1.523']]), spec({ measure: 'MD' })).decimals).toBe(3);
    // Ratios have two, unless their intervals need more.
    expect(forestCompute(tableOf(ESTIMATES, [['A', '1.234', '1.0', '1.523']]), spec()).decimals).toBe(2);
    expect(forestCompute(tableOf(ESTIMATES, [['A', '0.998', '0.996', '1.000']]), spec()).decimals).toBe(3);
    expect(forestCompute(tableOf(ESTIMATES, [['A', '1.2', '1.0', '1.5']]), spec()).decimals).toBe(1);
    expect(forestCompute(tableOf(ESTIMATES, [['A', '1.2', '1.0', '1.5']]), spec({ decimals: 2 })).decimals).toBe(2);
  });

  it('knows a reference group', () => {
    const rows = [['Never', '1.00 (ref)', '', ''], ['Former', '1.4', '1.1', '1.8'], ['Current', '1', '', ''], ['Pipe', 'Reference', '', '']];
    const r = forestCompute(tableOf(ESTIMATES, rows), spec());
    expect(r.issues).toEqual([]);
    expect(r.sections[0]!.rows.map((x) => x.reference)).toEqual([true, false, true, true]);
    const { scene } = drawChart('forest', {}, ESTIMATES, rows);
    expect(collectText(scene.nodes, 'arimo').map((t) => t.node.text)).toContain('1.0 (reference)');
  });

  it('points out an interval that is probably mistyped', () => {
    const messages = (row: (string | number)[]) => forestCompute(tableOf(ESTIMATES, [row]), spec()).issues.map((i) => i.message);
    expect(messages(['A', '0.72', '0.50', '10.40'])[0]).toMatch(/Check for a typing error/);
    for (const fine of [['A', '0.72', '0.50', '1.04'], ['A', '0.02', '0.01', '0.09'], ['A', '0.97', '0.95', '0.99'], ['A', '1.0', '0.9', '1.0'], ['A', '3', '1', '9']]) expect(messages(fine)).toEqual([]);
  });

  it('converts typed intervals to another level', () => {
    const table = tableOf(ESTIMATES, [['A', 0.65, 0.5, 0.845], ['B', 0.7, 0.55, 0.89]]);
    const at = (changes: object) => forestCompute(table, spec({ analysis: 'pool', method: 'fixed', ...changes }));
    const [usual, wide] = [at({}), at({ level: 0.99 })];
    expect(wide.overall!.pooled.y).toBeCloseTo(usual.overall!.pooled.y, 12);
    expect(wide.overall!.pooled.se).toBeCloseTo(usual.overall!.pooled.se, 12);
    expect(usual.sections[0]!.rows[0]!.interval).toEqual({ value: 0.65, low: 0.5, high: 0.845 });
    expect(wide.sections[0]!.rows[0]!.interval!.low).toBeCloseTo(Math.exp(Math.log(0.65) - (2.5758 * Math.log(0.845 / 0.5)) / (2 * 1.95996)), 4);
    expect(forest.describe(wide, spec({ level: 0.99, analysis: 'pool', method: 'fixed' }), { style: DEFAULT_STYLE }).methods).toContain('The published 95% confidence intervals were converted to 99%');
  });

  it('draws the first rows of a table that is far too long', () => {
    const { warnings, scene } = drawChart('forest', { analysis: 'pool' }, ESTIMATES, Array.from({ length: 3000 }, (_, i) => [`S${i}`, 1.5, 1.2, 1.9]));
    expect(warnings.join()).toContain('Only the first 500 of 3000 rows');
    expect(collectText(scene.nodes, 'arimo').length).toBeLessThan(2100);
  });

  it('refuses impossible counts', () => {
    const r = forestCompute(tableOf(COUNTS, [['A', 5, 4, 1, 10], ['B', 1.5, 10, 2, 10], ['C', 0, 10, 0, 10], ['D', 3, 10, 5, 10]]), spec({ input: 'counts' }));
    expect(r.issues.map((i) => i.message)).toEqual([
      'A: has more events than participants.', 'B: needs whole numbers, with totals above 0.',
      'C: has no events in either group, so it gives no estimate and does not count in a pooled result.'
    ]);
    expect(r.studyCount).toBe(1);
  });
});

describe('forest: pooling', () => {
  const rows = [['A', 12, 100, 20, 100], ['B', 8, 90, 15, 95], ['C', 30, 200, 41, 198], ['D', 4, 50, 9, 52]];
  it('gives an I² that goes with the test of heterogeneity', () => {
    const table = tableOf(ESTIMATES, [['A', '0.65', '0.60', '0.70'], ['B', '0.40', '0.27', '0.59'], ['C', '0.67', '0.62', '0.72']]);
    expect(forestCompute(table, spec({ analysis: 'pool', measure: 'HR' })).overall!.pooled.heterogeneity!.i2).toBeCloseTo(0.69, 2);
  });

  it('says what happened to studies with empty cells', () => {
    const table = tableOf(COUNTS, [['A', 5, 50, 9, 50], ['B', 0, 40, 0, 40], ['C', 9, 80, 15, 80], ['D', 12, 90, 20, 92]]);
    const s = spec({ input: 'counts', analysis: 'pool' });
    const { methods } = forest.describe(forestCompute(table, s), s, { style: DEFAULT_STYLE });
    expect(methods).not.toContain('continuity');
    expect(methods).toContain('1 study without events, or with events in everybody, gives no estimate and was not pooled.');
  });

  it('weights add up to 100 and a summary row is never pooled', () => {
    const table = tableOf(COUNTS, rows);
    table.rows[3]!.format.summary = true;
    const r = forestCompute(table, spec({ input: 'counts', analysis: 'pool' }));
    expect(r.overall!.pooled.k).toBe(3);
    const weights = r.sections[0]!.rows.map((x) => x.weight);
    expect(weights[3]).toBeNull();
    expect(weights.slice(0, 3).reduce((a, w) => a! + w!, 0)).toBeCloseTo(100, 10);
    expect(r.overall!.counts).toEqual({ e1: 50, n1: 390, e2: 76, n2: 393 });
  });

  it('leave-one-out drops each study in turn and cumulative ends at the overall estimate', () => {
    const table = tableOf(COUNTS, rows);
    const all = forestCompute(table, spec({ input: 'counts', analysis: 'pool' })).overall!.interval;
    const cumulative = forestCompute(table, spec({ input: 'counts', analysis: 'cumulative' }));
    expect(cumulative.sections[0]!.rows.at(-1)!.interval).toEqual(all);
    const loo = forestCompute(table, spec({ input: 'counts', analysis: 'leaveOneOut' }));
    const without = forestCompute(tableOf(COUNTS, rows.slice(1)), spec({ input: 'counts', analysis: 'pool' })).overall!.interval;
    expect(loo.sections[0]!.rows[0]!.interval).toEqual(without);
  });

  it('calculates P for interaction but prefers one that was typed', () => {
    const roles = [...ESTIMATES, 'subgroup', 'pInteraction'];
    const r = forestCompute(tableOf(roles, [
      ['Men', 0.6, 0.45, 0.8, 'Sex', ''], ['Women', 0.95, 0.7, 1.29, 'Sex', ''], ['<65', 0.7, 0.5, 0.98, 'Age', '0.77'], ['65+', 0.8, 0.6, 1.07, 'Age', '']
    ]), spec({ interaction: true, measure: 'HR' }));
    expect(r.sections[0]!.interaction!.p).toBeCloseTo(0.0316, 3);
    expect(r.sections[1]!.interaction).toEqual({ p: 0.77, test: null });
  });
});

describe('forest: columns', () => {
  it('keeps the usual order until the user changes it', () => {
    const { result } = drawChart<ForestResult>('forest', { input: 'counts', analysis: 'pool' }, COUNTS, [['A', 1, 10, 2, 10], ['B', 3, 10, 2, 10]]);
    const s = spec({ input: 'counts', analysis: 'pool' });
    expect(forestColumns(s, result).filter((c) => c.show).map((c) => c.key)).toEqual(['label', 'events1', 'events2', 'estimate', 'weight']);
    const moved = { ...s, columns: [{ key: 'weight', side: 'left' as const, title: 'W', show: true }] };
    const weight = forestColumns(moved, result).find((c) => c.key === 'weight')!;
    expect([weight.side, weight.title]).toEqual(['left', 'W']);
  });
  it('applies a heading typed in the figure', () => {
    expect(forest.editText!(spec(), 'column.estimate', 'OR').columns).toEqual([{ key: 'estimate', side: 'right', title: 'OR', show: true }]);
  });
});

describe('forest: description', () => {
  it('reports what was done', () => {
    const s = spec({ input: 'counts', analysis: 'pool', measure: 'RR', hartungKnapp: true });
    const r = forestCompute(tableOf(COUNTS, [['A', 12, 100, 20, 100], ['B', 8, 90, 15, 95], ['C', 30, 200, 41, 198]]), s);
    const d = forest.describe(r, s, { style: DEFAULT_STYLE });
    expect(d.methods).toContain('restricted maximum likelihood');
    expect(d.methods).toContain('Hartung–Knapp');
    expect(d.legend).toContain('RR, risk ratio');
    expect(d.alt).toMatch(/3 studies/);
    expect(d.tables.map((t) => t.title)).toEqual(['Pooled estimates', 'Heterogeneity', 'Rows']);
    for (const t of d.tables) for (const row of t.rows) expect(row).toHaveLength(t.columns.length);
  });
});

describe('forest: drawing', () => {
  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 260; seed += 1) {
      const r = random(seed);
      const input = r.pick(['estimates', 'counts', 'means'] as const);
      const measure = r.pick(MEASURES_FOR[input]);
      const count = r.pick([1, 2, 5, 12, 40, 100]);
      const sections = r.pick([0, 0, 1, 3, 6]);
      const ratio = !['RD', 'MD', 'SMD', 'BETA', 'CUSTOM_DIFF'].includes(measure);
      const spread = r.pick([0.1, 0.5, 3]);
      const rows = Array.from({ length: count }, (_, i) => {
        const tail = [sections ? `Section ${(i % sections) + 1} ${r.pick(['', 'with a much longer name than usual'])}` : '', r.pick(['', 'text', 'Some longer text here'])];
        if (input === 'counts') {
          const n1 = r.int(5, 3000);
          const n2 = r.int(5, 3000);
          return [r.label(7), r.int(0, n1), n1, r.int(0, n2), n2, ...tail];
        }
        if (input === 'means') {
          const m = r.pick([1, 100, 10000]);
          return [r.label(7), (r.next() * m).toFixed(1), (0.1 + r.next() * m).toFixed(1), r.int(2, 900), (r.next() * m).toFixed(1), (0.1 + r.next() * m).toFixed(1), r.int(2, 900), ...tail];
        }
        const y = r.normal() * spread;
        const half = r.next() * spread * 2 + 0.01;
        const f = ratio ? Math.exp : (x: number) => x * r.pick([1, 1, 50]);
        const [a, b, c] = [f(y - half), f(y), f(y + half)].sort((p, q) => p - q);
        return [r.label(7), b!.toFixed(3), a!.toFixed(3), c!.toFixed(3), ...tail];
      });
      const base = input === 'counts' ? COUNTS : input === 'means' ? ['label', 'm1', 'sd1', 'n1', 'm2', 'sd2', 'n2'] : ESTIMATES;
      const settings = {
        input, measure, analysis: r.pick(['none', 'pool', 'pool', 'cumulative', 'leaveOneOut']), interaction: r.next() < 0.3,
        prediction: r.next() < 0.5, showOverallTest: r.next() < 0.5, caps: r.next() < 0.3, stripes: r.next() < 0.3,
        favoursLeft: r.pick(['', 'Favours treatment', 'Favours a remarkably long intervention name']), favoursRight: r.pick(['', 'Favours control']),
        axis: { title: r.pick(['', 'A very long axis title that explains the outcome in great detail (95% CI)']), scale: r.pick(['log', 'linear']), min: null, max: null, ticks: [], grid: r.next() < 0.3 },
        arm1: r.pick(['Treatment', 'Intensive glucose-lowering treatment'])
      };
      const options = {
        widthMm: r.pick([84, 120, 174, 260]), heightMm: r.pick([null, null, 40, 230]),
        style: { font: r.pick(['arimo', 'tinos', 'carlito', 'sourcesans3'] as const), fontSize: r.pick([6, 8, 8, 11]) }
      };
      const drawn = drawChart<ForestResult>('forest', settings, [...base, 'subgroup', 'extra'], rows, options);
      expectClean(drawn.scene, `seed ${seed} ${JSON.stringify({ ...settings, ...options, count, sections })}`);
      const minimum = Math.min(...collectText(drawn.scene.nodes, drawn.scene.family).map((t) => t.node.size));
      expect(minimum).toBeGreaterThan(options.style.fontSize * 0.5);
    }
  });

  it('marks intervals that run past the axis with an arrow and keeps everything inside', () => {
    const { scene } = drawChart('forest', { axis: { title: '', scale: 'log', min: 0.5, max: 2, ticks: [], grid: false } }, ESTIMATES,
      [['Wide', 1.4, 0.1, 19], ['Outside', 9, 7, 12], ['Fine', 1, 0.8, 1.25]]);
    expectClean(scene);
  });
});

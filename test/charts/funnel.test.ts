import { describe, expect, it } from 'vitest';
import { forest } from '@charts/forest';
import { funnel } from '@charts/funnel';
import { type FunnelResult, funnelCompute } from '@charts/funnel/compute';
import type { FunnelSpec } from '@charts/funnel/spec';
import type { Panel } from '@core/chart/contract';
import { MEASURES_FOR, STUDY_INPUTS } from '@core/meta/studies';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE } from '@core/style';
import reference from '../reference/bias.json';
import { expectClose } from '../stats/close';
import { drawChart, expectClean, random, tableOf } from '../support/figures';

const spec = (changes: object = {}): FunnelSpec => funnel.spec.read({ ...funnel.spec.default(), ...changes });
const COUNTS = ['label', 'e1', 'n1', 'e2', 'n2'];
const SE = ['label', 'estimate', 'se'];
const bcg = reference.counts.bcg.map((t, i) => [`Study ${i + 1}`, t.e1, t.n1, t.e2, t.n2]);

describe('funnel: numbers', () => {
  it('match metafor and meta from raw counts to the test', () => {
    const table = tableOf(COUNTS, bcg);
    const r = funnelCompute(table, spec({ input: 'counts' }));
    expect(r.chosen).toBe('harbord');
    expect(r.test!.kind === 'regression' && r.test!.result.p).toBeTruthy();
    if (r.test!.kind === 'regression') expectClose(r.test!.result.p, reference.tests.bcg.harbord.p);
    const egger = funnelCompute(table, spec({ input: 'counts', test: 'egger' })).test!;
    if (egger.kind === 'regression') expectClose(egger.result.p, reference.tests.bcg.egger.p);
    const begg = funnelCompute(table, spec({ input: 'counts', test: 'begg' })).test!;
    if (begg.kind === 'rank') expectClose(begg.p, reference.tests.bcg.begg.p);
  });

  it('gives the trim-and-fill estimate, and centres the funnel on it', () => {
    const rows = reference.effects.magnesium.map((e, i) => [`S${i}`, e.y, Math.sqrt(e.v)]);
    const r = funnelCompute(tableOf(SE, rows), spec({ input: 'se', logged: true, trimFill: true }));
    const expected = reference.fills.magnesium.find((f) => f.method === 'reml' && f.estimator === 'L0' && f.side === 'auto')!;
    expect([r.fill!.k0, r.fill!.side]).toEqual([expected.k0, expected.chosen]);
    expectClose(r.fill!.adjusted.y, expected.y, 1e-4);
    expect(r.centre).toBe(r.fill!.k0 ? r.fill!.adjusted.y : r.pooled!.y);
  });

  it('reads ratios with standard errors as typed or as logarithms', () => {
    const typed = funnelCompute(tableOf(SE, [['A', 2, 0.1], ['B', 0, 0.2], ['C', 1, 0]]), spec({ input: 'se' }));
    expect(typed.studies.map((s) => s.effect.y)).toEqual([Math.log(2)]);
    expect(typed.issues.filter((i) => i.rowId).map((i) => i.message)).toEqual(['B: a ratio has to be above 0.', 'C: a standard error has to be above 0.']);
    expect(funnelCompute(tableOf(SE, [['A', -0.4, 0.1]]), spec({ input: 'se', logged: true })).studies[0]!.x).toBeCloseTo(Math.exp(-0.4), 12);
  });

  it('warns below 10 studies, and leaves summary rows and hidden groups out of everything', () => {
    const table = tableOf([...COUNTS, 'subgroup'], bcg.map((r, i) => [...r, i % 2 ? 'Odd' : 'Even']));
    table.rows[0]!.format.summary = true;
    const all = funnelCompute(table, spec({ input: 'counts' }));
    expect(all.studies).toHaveLength(12);
    expect(all.issues.some((i) => /fewer than 10/.test(i.message))).toBe(false);
    const r = funnelCompute(table, spec({ input: 'counts', groups: { order: [], styles: { Odd: { label: '', color: null, hidden: true } } } }));
    expect(r.studies).toHaveLength(6);
    expect(r.pooled!.k).toBe(6);
    expect(r.issues.some((i) => /fewer than 10 studies \(here 6\)/.test(i.message))).toBe(true);
  });

  it('says what to do when there is nothing to draw', () => {
    expect(funnelCompute(tableOf(SE, []), spec()).empty).toMatch(/one study per row/);
    expect(funnelCompute(tableOf(SE, [['A', '', '']]), spec({ input: 'se' })).empty).toMatch(/No row has the numbers/);
    expect(funnelCompute(tableOf(SE, [['A', 1, 0.2]]), spec({ input: 'se', yShows: 'n' })).empty).toMatch(/number of participants/);
  });

  it('counts the studies outside the funnel', () => {
    const rows = [['Low', 0.3, 0.1], ...Array.from({ length: 12 }, (_, i) => [`S${i}`, 1 + (i % 3) * 0.02, 0.1])];
    const r = funnelCompute(tableOf(SE, rows), spec({ input: 'se', method: 'fixed' }));
    expect(r.studies.filter((s) => s.outside).map((s) => s.label)).toEqual(['Low']);
    expect(funnelCompute(tableOf(SE, rows), spec({ input: 'se', limitsTau: true })).extra).toBeGreaterThan(0);
  });
});

describe('funnel: figure and description', () => {
  it('takes measure, input and names over from a forest plot, and back', () => {
    const from = { type: 'forest', spec: forest.spec.read({ input: 'counts', measure: 'RR', method: 'mh', arm1: 'Drug', analysis: 'pool' }) } as Panel;
    const adopted = funnel.spec.read({ ...funnel.spec.default(), ...funnel.adopt!(from) });
    expect(adopted).toMatchObject({ input: 'counts', measure: 'RR', method: 'mh', arm1: 'Drug' });
    const back = forest.spec.read({ ...forest.spec.default(), ...forest.adopt!({ ...from, type: 'funnel', spec: spec({ input: 'se', measure: 'HR' }) }) });
    expect(back).toMatchObject({ input: 'estimates', measure: 'HR' });
    expect(funnel.adopt!({ ...from, spec: null })).toEqual({});
  });

  it('puts small standard errors at the top and names only the studies outside', () => {
    const rows = [['Outlier', 0.3, 0.1], ...Array.from({ length: 12 }, (_, i) => [`S${i}`, 1 + (i % 3) * 0.02, 0.1 + i / 100])];
    const { scene } = drawChart<FunnelResult>('funnel', { input: 'se', labels: 'outside', method: 'fixed' }, SE, rows);
    const texts = collectText(scene.nodes, 'arimo');
    const y = (value: string) => texts.find((t) => t.node.text === value)!.box.y;
    expect(y('0.00')).toBeLessThan(y('0.20'));
    expect(texts.filter((t) => t.node.target === 'funnel.labels').map((t) => t.node.text)).toEqual(['Outlier']);
  });

  it('describes the test, the model and the additions', () => {
    const s = spec({ input: 'counts', trimFill: true, petPeese: true, contours: true });
    const r = funnelCompute(tableOf(COUNTS, bcg), s);
    const d = funnel.describe(r, s, { style: DEFAULT_STYLE });
    expect(d.tables.map((t) => t.title)).toEqual(['Pooled estimate', 'Test for asymmetry', 'Estimate for a study of unlimited size', 'Studies']);
    for (const t of d.tables) for (const row of t.rows) expect(row).toHaveLength(t.columns.length);
    expect(d.methods).toMatch(/Harbord’s test.*trim-and-fill.*PET/s);
    expect(d.legend).toContain('OR, odds ratio');
    expect(d.alt).toContain('13 studies');
    expect(`${d.methods}${d.legend}${d.alt}`).not.toMatch(/undefined|NaN|\*/);
  });

  it('never overlaps or cuts off text, over many generated figures', () => {
    for (let seed = 1; seed <= 260; seed += 1) {
      const r = random(seed);
      const input = r.pick(STUDY_INPUTS);
      const measure = r.pick(MEASURES_FOR[input]);
      const ratio = !['RD', 'MD', 'SMD', 'BETA', 'CUSTOM_DIFF'].includes(measure);
      const count = r.pick([1, 2, 3, 8, 15, 40, 150]);
      const groups = r.pick([0, 0, 1, 2, 4, 9]);
      const spread = r.pick([0.05, 0.5, 2]);
      const scale = ratio ? 1 : r.pick([1, 1, 0.001, 5000]);
      const f = ratio ? Math.exp : (x: number) => x * scale;
      const rows = Array.from({ length: count }, (_, i) => {
        const tail = [groups ? r.pick(['', `Group ${(i % groups) + 1} ${r.pick(['', 'with a much longer name than usual'])}`]) : ''];
        const n1 = r.int(5, 3000);
        const n2 = r.int(5, 3000);
        if (input === 'counts') return [r.label(5), r.int(0, n1), n1, r.int(0, n2), n2, ...tail];
        if (input === 'means') return [r.label(5), r.normal() * 5, 1 + r.next() * 9, n1, r.normal() * 5, 1 + r.next() * 9, n2, ...tail];
        const y = r.normal() * spread;
        const se = 0.02 + r.next() * spread;
        if (input === 'se') return [r.label(5), f(y), ratio ? se : se * scale, r.pick(['', n1]), ...tail];
        return [r.label(5), f(y), f(y - 2 * se), f(y + 2 * se), r.pick(['', n1]), ...tail];
      });
      const base = { counts: COUNTS, means: ['label', 'm1', 'sd1', 'n1', 'm2', 'sd2', 'n2'], se: [...SE, 'n'], estimates: ['label', 'estimate', 'low', 'high', 'n'] }[input];
      const settings = {
        input, measure, yShows: r.pick(['se', 'se', 'precision', 'n']), contours: r.next() < 0.4, limitsTau: r.next() < 0.3, trimFill: r.next() < 0.5,
        test: r.pick(['auto', 'mixed', 'begg', 'none']), showEstimate: r.next() < 0.5, labels: r.pick(['none', 'outside', 'all']),
        textPlace: r.pick(['auto', 'auto', 'top-left', 'top-right', 'bottom-left', 'bottom-right', 'above']),
        legend: r.pick(['top', 'bottom', 'right', 'inside-top-right', 'inside-bottom-left', 'none']),
        method: r.pick(['reml', 'dl', 'fixed', 'mh']), measureLabel: r.pick(['', '', 'Hedges’ *g*, adjusted for baseline']),
        x: { title: r.pick(['', 'A very long axis title that explains the outcome in great detail']), scale: r.pick(['log', 'log', 'linear']), min: null, max: null, ticks: [], grid: r.next() < 0.3 }
      };
      const options = {
        ...r.pick([{ widthMm: 40 }, { widthMm: 60 }, { widthMm: 84 }, { widthMm: 174 }, { widthMm: 260 }, { widthMm: 120, heightMm: 75 }, { widthMm: 84, heightMm: 200 }]),
        style: { font: r.pick(['arimo', 'tinos', 'carlito', 'sourcesans3'] as const), fontSize: r.pick([6, 8, 8, 11]), palette: r.pick(['clinical', 'grey'] as const) }
      };
      const drawn = drawChart<FunnelResult>('funnel', settings, [...base, 'subgroup'], rows, options);
      expectClean(drawn.scene, `seed ${seed} ${JSON.stringify({ ...settings, ...options, count, groups })}`);
    }
  });
});

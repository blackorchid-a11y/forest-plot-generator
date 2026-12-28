import { describe, expect, it } from 'vitest';
import { chartFor, isKnownChart, panelFromGallery, allGalleryEntries } from '@charts/registry';
import type { ForestResult } from '@charts/forest/compute';
import type { ChartType } from '@core/chart/contract';
import { viewTable } from '@core/data/dataset';
import { DEFAULT_PAGE, type Project } from '@core/figure/types';
import { readProject, writeProject } from '@core/project/format';
import { DEFAULT_STYLE } from '@core/style';

const lookup = (type: ChartType) => (isKnownChart(type) ? chartFor(type) : null);
const open = (value: unknown) => readProject(JSON.stringify(value), lookup);

const examples = (): Project => {
  const made = allGalleryEntries().map((entry) => panelFromGallery(entry, { example: true }));
  return {
    datasets: made.map((m) => m.dataset),
    figures: made.map((m, i) => ({ id: `f${i}`, name: `Figure ${i + 1}`, title: '', page: DEFAULT_PAGE, style: DEFAULT_STYLE, panels: [m.panel] }))
  };
};

describe('project files', () => {
  it('open exactly as they were saved', () => {
    const project = examples();
    const again = readProject(writeProject(project), lookup);
    expect(again.notes).toEqual([]);
    expect(again.project).toEqual(JSON.parse(JSON.stringify(project)));
  });
  it('are refused with a reason when they are something else', () => {
    expect(() => readProject('{oops', lookup)).toThrow(/damaged/);
    expect(() => readProject('[]', lookup)).toThrow(/does not contain/);
    expect(() => open({ hello: 1 })).toThrow(/not a project/);
    expect(() => open({ format: 'medfig', version: 1, figures: [] })).toThrow(/no figures/);
  });
  it('open with whatever can be used when parts are damaged', () => {
    const raw = JSON.parse(writeProject(examples()));
    raw.figures[0].panels[0].spec = { analysis: 'nonsense', rowSpacing: 'wide', columns: 5, axis: null };
    raw.figures[0].style = { fontSize: -3, palette: 'rainbow', ink: 'javascript:1' };
    raw.figures[0].page = 'x';
    raw.figures[1].panels[0].type = 'pie';
    raw.datasets[0].rows[0].cells = 7;
    raw.datasets[0].rows[1].id = raw.datasets[0].rows[2].id;
    raw.datasets[0].rows.push(null);
    const { project, notes } = open(raw);
    const [first, second] = project.figures;
    expect(first!.style.palette).toBe(DEFAULT_STYLE.palette);
    expect(first!.style.ink).toBe(DEFAULT_STYLE.ink);
    expect(first!.style.fontSize).toBeGreaterThan(0);
    expect(second!.panels).toHaveLength(0);
    expect(notes.join()).toMatch(/could not be read/);
    expect(new Set(project.datasets[0]!.rows.map((r) => r.id)).size).toBe(project.datasets[0]!.rows.length);
  });
  it('do not keep tables that no graph uses', () => {
    const project = examples();
    project.figures.pop();
    expect(JSON.parse(writeProject(project)).datasets).toHaveLength(project.datasets.length - 1);
  });
});

describe('projects from versions 2 and 3', () => {
  const row = (id: number, variable: string, or: unknown, low: unknown, high: unknown, rest = {}) =>
    ({ id, variable, or, lowerCI: low, upperCI: high, pValue: 0.04, sampleSize: 100, group: 'Ungrouped', color: 'auto', ...rest });
  const old = (settings = {}, data: unknown[] = [row(1, 'A', 1.5, 1.1, 2.0), row(2, 'B', 0.8, 0.5, 1.3), row(3, 'C', 2.1, 1.2, 3.7)]) => ({
    version: '3.2', plots: [{ id: 1, title: 'Plot one', data, settings: { title: 'Risk of stroke', scale: 'log', ...settings } }],
    globalSettings: { mainTitle: 'My review', layout: 'vertical' }
  });

  it('keep data, titles and colours', () => {
    const { project, converted, notes } = open(old({ footnote: 'Adjusted for age.' }, [row(1, 'A', 1.5, 1.1, 2, { color: '#ff0000' }), row(2, 'B', null, 0.5, 1.3)]));
    expect(converted).toBe(true);
    expect(notes[0]).toMatch(/earlier version/);
    const panel = project.figures[0]!.panels[0]!;
    expect(project.figures[0]!.title).toBe('My review');
    expect(panel).toMatchObject({ type: 'forest', title: 'Risk of stroke', note: 'Adjusted for age.' });
    const rows = project.datasets[0]!.rows;
    expect(rows[0]!.format).toEqual({ color: '#FF0000' });
    expect(rows[1]!.cells[panel.mapping.estimate![0]!]).toBeUndefined();
  });
  it('keep the order given by position, sections included', () => {
    const { project } = open(old({}, [
      row(1, 'late', 1, 0.5, 2, { group: 'Second', position: 9 }), row(2, 'b', 1, 0.5, 2, { group: 'First', position: 3 }), row(3, 'a', 1, 0.5, 2, { group: 'First', position: 2 })
    ]));
    const { mapping } = project.figures[0]!.panels[0]!;
    expect(project.datasets[0]!.rows.map((r) => r.cells[mapping.label![0]!])).toEqual(['a', 'b', 'late']);
  });
  it.each([['fixed', 1.31], ['random', 1.34]])('pool to the same %s-effect estimate as before', (model) => {
    const { project } = open(old({ metaAnalysis: true, poolingModel: model }));
    const panel = project.figures[0]!.panels[0]!;
    const chart = chartFor('forest');
    const result = chart.compute(viewTable(project.datasets[0]!, panel.mapping), panel.spec) as ForestResult;
    // What version 3.2 computes, worked out here the way its code did.
    const rows = [[1.5, 1.1, 2.0], [0.8, 0.5, 1.3], [2.1, 1.2, 3.7]].map(([v, l, h]) => ({ y: Math.log(v!), se: (Math.log(h!) - Math.log(l!)) / (2 * 1.96) }));
    const fixed = rows.map((r) => 1 / r.se ** 2);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    const mean = (w: number[]) => sum(w.map((x, i) => x * rows[i]!.y)) / sum(w);
    const q = sum(fixed.map((w, i) => w * (rows[i]!.y - mean(fixed)) ** 2));
    const tau2 = Math.max(0, (q - 2) / (sum(fixed) - sum(fixed.map((w) => w * w)) / sum(fixed)));
    const w = model === 'random' ? rows.map((r) => 1 / (r.se ** 2 + tau2)) : fixed;
    expect(result.overall!.interval.value).toBeCloseTo(Math.exp(mean(w)), 3);
    expect(result.overall!.interval.low).toBeCloseTo(Math.exp(mean(w) - 1.96 / Math.sqrt(sum(w))), 3);
  });
  it('open single-plot files from version 2, and refuse broken ones with a location', () => {
    expect(open({ data: [row(1, 'A', 1.5, 1.1, 2)], settings: { title: 'Old' } }).project.figures[0]!.panels).toHaveLength(1);
    expect(() => open({ plots: [{ title: 'x', data: [7] }] })).toThrow(/Plot 1, row 1/);
    expect(() => open({ plots: [{ title: 'x' }] })).toThrow(/missing its data/);
    expect(() => open({ plots: [] })).toThrow(/no plots/);
  });
});

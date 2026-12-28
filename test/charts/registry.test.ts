import { describe, expect, it } from 'vitest';
import { allCharts, allGalleryEntries, chartFor, panelFromGallery } from '@charts/registry';
import { inspectors } from '@charts/inspectors';
import { CHART_TYPES } from '@core/chart/contract';
import { composeFigure } from '@core/figure/compose';
import { DEFAULT_PAGE, type Figure } from '@core/figure/types';
import { collectText } from '@core/scene/bounds';
import { DEFAULT_STYLE } from '@core/style';

const figureOf = (panels: Figure['panels'], columns = 1): Figure => ({
  id: 'f', name: 'test', title: '', page: { ...DEFAULT_PAGE, widthMm: 174, columns }, style: DEFAULT_STYLE, panels
});

describe('all graphs together', () => {
  it('has every type, each with examples and settings', () => {
    expect(allCharts().map((c) => c.type)).toEqual([...CHART_TYPES]);
    for (const { type, gallery } of allCharts()) {
      expect(gallery.length, type).toBeGreaterThan(0);
      expect(inspectors[type], type).toBeDefined();
    }
    const ids = allGalleryEntries().map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(allGalleryEntries().map((e) => [e.id, e] as const))('%s: an empty table keeps nothing of the example', (_, entry) => {
    const { panel, dataset } = panelFromGallery(entry, { example: false });
    expect(dataset.rows).toHaveLength(0);
    const names = dataset.columns.map((c) => c.name);
    expect(new Set(names).size, names.join()).toBe(names.length);
    const composed = composeFigure(figureOf([panel]), [dataset], chartFor);
    const said = JSON.stringify([names, collectText(composed.scene.nodes, DEFAULT_STYLE.font).map((t) => t.node.text)]);
    expect(said).not.toMatch(/undefined|NaN/);
    for (const word of [/\bdrug\b/i, /placebo/i, /exercise/i, /blood pressure/i, /troponin/i, /glucose/i, /fatigue/i, /grip/i, /monitor/i]) expect(said).not.toMatch(word);
  });

  it('draws all examples in one figure, and several graphs of one table', () => {
    const made = allGalleryEntries().map((e) => panelFromGallery(e, { example: true }));
    const composed = composeFigure(figureOf(made.map((m) => m.panel), 3), made.map((m) => m.dataset), chartFor);
    expect(composed.results.size).toBe(made.length);
    const box = made.find((m) => m.panel.type === 'groups')!;
    const twice = composeFigure(figureOf([box.panel, { ...box.panel, id: 'again' }], 2), [box.dataset], chartFor);
    expect(twice.results.size).toBe(2);
  });
});

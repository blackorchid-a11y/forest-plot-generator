import { expect } from 'vitest';
import { chartFor } from '@charts/registry';
import type { BaseResult, ChartType, Panel } from '@core/chart/contract';
import { datasetFromRoles, type TableView, viewTable } from '@core/data/dataset';
import { composeFigure } from '@core/figure/compose';
import { DEFAULT_PAGE, type Figure } from '@core/figure/types';
import { checkScene } from '@core/scene/check';
import type { Scene } from '@core/scene/types';
import { DEFAULT_STYLE, type FigureStyle } from '@core/style';

// Helpers for testing a graph type without the app around it.

export type Cells = readonly (readonly (string | number | null | undefined)[])[];

/** A table whose columns play the given roles; repeat a role for several columns. */
export function tableOf(roles: readonly string[], rows: Cells): TableView {
  const { dataset, mapping } = makeData(roles, rows);
  return viewTable(dataset, mapping);
}

export const makeData = (roles: readonly string[], rows: Cells) =>
  datasetFromRoles('test', roles.map((role, i) => ({ role, name: `${role} ${i}` })), rows.map((r) => r.map((v) => (v == null ? '' : String(v)))));

export interface DrawOptions {
  widthMm?: number;
  heightMm?: number | null;
  style?: Partial<FigureStyle>;
}

/** Computes and draws one graph as a figure on its own. */
export function drawChart<R extends BaseResult>(
  type: ChartType, spec: object, roles: readonly string[], rows: Cells, { widthMm = 174, heightMm = null, style = {} }: DrawOptions = {}
): { scene: Scene; result: R; warnings: string[]; spec: unknown } {
  const chart = chartFor(type);
  const { dataset, mapping } = makeData(roles, rows);
  const panel: Panel = {
    id: 'p', type, title: '', note: '', datasetId: dataset.id, mapping, span: 1, heightMm,
    spec: chart.spec.read({ ...(chart.spec.default() as object), ...spec })
  };
  const figure: Figure = {
    id: 'f', name: 'test', title: '', page: { ...DEFAULT_PAGE, widthMm }, style: { ...DEFAULT_STYLE, ...style }, panels: [panel]
  };
  const composed = composeFigure(figure, [dataset], chartFor);
  return { scene: composed.scene, result: composed.results.get('p') as R, warnings: composed.warnings.get('p') ?? [], spec: panel.spec };
}

/** Fails if any text overlaps or is cut off, listing every case. */
export function expectClean(scene: Scene, context = ''): void {
  const problems = checkScene(scene).map((p) => `${p.kind}: ${p.message}`);
  expect(problems, context).toEqual([]);
}

/** Repeatable pseudo-random numbers for generated test figures. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const words = ['Age', 'baseline', 'Kidney', 'disease', 'Randomised', 'of', 'cardiovascular', 'per 10 mg', 'and', 'glomerulonephritis',
    'treatment', 'II', 'München', 'hypercholesterolaemia', 'β-blocker', '≥65', 'years', 'follow-up'];
  const label = (max = 5) => Array.from({ length: int(1, max) }, () => pick(words)).join(' ');
  return { next, int, pick, normal, label };
}

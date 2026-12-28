import { useMemo } from 'react';
import { chartFor } from '@charts/registry';
import type { ChartType, Issue } from '@core/chart/contract';
import { composeFigure, type ComposedFigure } from '@core/figure/compose';
import { findPreset } from '@core/figure/journals';
import type { Figure } from '@core/figure/types';
import { checkScene } from '@core/scene/check';
import { collectText } from '@core/scene/bounds';
import { toMm } from '@core/scene/types';
import { currentFigure, useEditor } from './editor';

export const lookup = (type: ChartType) => chartFor(type);

/** The figure on screen, laid out. Recalculated only when something it uses changes. */
export function useComposed(): ComposedFigure | null {
  const figure = useEditor(currentFigure);
  const datasets = useEditor((s) => s.project?.datasets);
  return useMemo(() => (figure && datasets ? composeFigure(figure, datasets, lookup) : null), [figure, datasets]);
}

export interface Notice {
  severity: Issue['severity'];
  message: string;
  panelId?: string;
  rowId?: string;
  role?: string;
}

/** Everything worth telling the user about a figure, most serious first. */
export function notices(figure: Figure, composed: ComposedFigure): Notice[] {
  const out: Notice[] = [];
  for (const panel of figure.panels) {
    const result = composed.results.get(panel.id);
    // The same remark about many rows is one remark.
    const groups = new Map<string, Issue[]>();
    for (const issue of result?.issues ?? []) {
      const key = issue.rowId ? `${issue.role}|${issue.message.replace(/^[^:]*: /, '').replace(/“[^”]*”/, '')}` : issue.message;
      groups.set(key, [...groups.get(key) ?? [], issue]);
    }
    for (const alike of groups.values()) {
      if (alike.length < 4) for (const issue of alike) out.push({ ...issue, panelId: panel.id });
      else out.push({ ...alike[0]!, panelId: panel.id, message: `${alike[0]!.message} The same goes for ${alike.length - 1} more rows.` });
    }
    for (const message of composed.warnings.get(panel.id) ?? []) out.push({ severity: 'warning', message, panelId: panel.id });
  }
  const order = { error: 0, warning: 1, info: 2 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Checks against the chosen journal and against what prints well. */
export function exportChecks(figure: Figure, composed: ComposedFigure): Notice[] {
  const out: Notice[] = [];
  const preset = findPreset(figure.page.preset);
  const { scene } = composed;
  const sizes = collectText(scene.nodes, scene.family).map((t) => t.node.size);
  const smallest = Math.min(...sizes);
  const largest = Math.max(...sizes);
  const journal = preset?.journal;
  const least = journal?.minTextPt ?? 5;
  if (sizes.length && smallest < least - 0.05) {
    out.push({
      severity: 'warning',
      message: journal?.minTextPt
        ? `The smallest text is ${smallest.toFixed(1)} pt; ${journal.name} asks for at least ${least} pt.`
        : `The smallest text is ${smallest.toFixed(1)} pt, which is hard to read in print.`
    });
  }
  if (journal?.maxTextPt && largest > journal.maxTextPt * 1.5) {
    out.push({ severity: 'info', message: `The largest text is ${largest.toFixed(1)} pt; ${journal.name} suggests at most ${journal.maxTextPt} pt.` });
  }
  if (preset && Math.abs(preset.size.widthMm - figure.page.widthMm) > 0.5) {
    out.push({ severity: 'info', message: `The page is ${figure.page.widthMm} mm wide, not the ${preset.size.widthMm} mm of ${preset.journal.name}.` });
  }
  const height = toMm(scene.height);
  if (journal?.maxHeightMm && height > journal.maxHeightMm) {
    out.push({ severity: 'warning', message: `The figure is ${Math.round(height)} mm high; ${journal.name} allows ${journal.maxHeightMm} mm, legend included.` });
  }
  if (!journal?.maxHeightMm && height > 235) {
    out.push({ severity: 'warning', message: `The figure is ${Math.round(height)} mm high, and most journal pages hold about 235 mm. Bring its rows closer together, or divide it over two figures.` });
  }
  if (figure.style.axisWidth < 0.25 || figure.style.dataWidth < 0.25) out.push({ severity: 'warning', message: 'Lines thinner than 0.25 pt can disappear in print.' });
  figure.panels.forEach((p, i) => {
    if (composed.results.get(p.id)?.empty) out.push({ severity: 'warning', message: `“${p.title || `Graph ${i + 1}`}” has no data and will be a blank space.` });
  });
  const problems = checkScene(scene);
  for (const p of problems.slice(0, 3)) out.push({ severity: 'warning', message: p.message });
  if (problems.length > 3) out.push({ severity: 'warning', message: `…and ${problems.length - 3} more places where text overlaps or is cut off.` });
  return out;
}

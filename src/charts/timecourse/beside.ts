import { spreadLabels } from '@core/chart/spread';
import type { Scale } from '@core/axis/scale';
import type { LayoutContext } from '@core/chart/contract';
import type { BelowPlot } from '@core/chart/frame';
import { type Series, seriesTarget } from '@core/chart/series';
import { formatCount } from '@core/format/numbers';
import { line, text } from '@core/scene/build';
import type { Rect, SceneNode } from '@core/scene/types';
import { contrast } from '@core/style';
import { centreShift, lineHeight, measureText, wrapText } from '@core/text/measure';
import type { TimeResult } from './compute';

// Texts around the plot: names at the ends of the lines, names of shaded
// periods above it, and the number measured below it.

export interface EndLabel {
  text: string;
  color: string;
  edit?: string;
  target: string;
}

export interface EndPlan {
  lines: string[][];
  width: number;
  size: number;
}

/** Wraps the names that stand beside the plot. */
export function measureEnds(labels: readonly EndLabel[], ctx: LayoutContext): EndPlan {
  const size = ctx.sizes.body;
  const font = { family: ctx.style.font, size };
  // Long words are only broken when they would take the plot's place.
  const word = Math.max(0, ...labels.flatMap((l) => l.text.split(' ')).map((w) => measureText(w, font)));
  const most = Math.max(ctx.width * 0.26, Math.min(word + 0.5, ctx.width * 0.38));
  const lines = labels.map((l) => wrapText(l.text, font, most));
  return { lines, size, width: Math.max(0, ...lines.flat().map((l) => measureText(l, font))) };
}

const lineStep = (size: number): number => lineHeight(size) * 0.98;

/** Heights of the names, each as near its line as the others allow, or null when they do not fit above one another. */
export function placeEnds(plan: EndPlan, wanted: readonly number[], plot: Rect): { at: number[]; moved: boolean } | null {
  const step = lineStep(plan.size);
  const at = spreadLabels(wanted.map((at, i) => ({ at, height: plan.lines[i]!.length * step })), plot.y - plan.size * 0.3, plot.y + plot.height + plan.size * 0.3);
  return at && { at, moved: at.some((y, i) => Math.abs(y - wanted[i]!) > step * 0.55) };
}

/** Names at the ends of the lines, starting at `left`. */
export function drawEnds(labels: readonly EndLabel[], plan: EndPlan, at: readonly number[], ends: readonly { x: number; y: number; early: boolean; outside: boolean }[], left: number, ctx: LayoutContext): SceneNode[] {
  const { size } = plan;
  const step = lineStep(size);
  const shift = centreShift({ family: ctx.style.font, size });
  return labels.flatMap((label, i) => {
    const lines = plan.lines[i]!;
    const nodes: SceneNode[] = [];
    const { x, y, early, outside } = ends[i]!;
    // A fine line leads from a line that ends early, or whose name had to move.
    if (!outside && (early || Math.abs(at[i]! - y) > step * 0.55)) {
      nodes.push(line(x + size * 0.25, y, left - size * 0.25, at[i]!, { stroke: label.color, strokeWidth: ctx.style.axisWidth * 0.7, target: label.target }));
    }
    lines.forEach((value, k) => nodes.push(text(left, at[i]! + (k - (lines.length - 1) / 2) * step + shift, value, size, {
      color: readable(label.color), target: label.target, edit: lines.length === 1 ? label.edit : undefined
    })));
    return nodes;
  });
}

/** The colour for text of a group, or the usual ink when it is too pale to read. */
export const readable = (color: string): string | undefined => (contrast(color, '#FFFFFF') >= 3 ? color : undefined);

/** Names of shaded periods, in as many rows as they need. */
export function periodNames(periods: readonly { from: number; to: number; label: string }[], plot: Rect, ctx: LayoutContext): { height: number; draw: (bottom: number) => SceneNode[] } {
  const size = ctx.sizes.small;
  const font = { family: ctx.style.font, size };
  const step = lineHeight(size);
  const taken: { from: number; to: number; row: number }[] = [];
  const names = periods.filter((p) => p.label).map((p) => {
    const lines = wrapText(p.label, font, Math.max(plot.width * 0.6, Math.min(p.to - p.from, plot.width)));
    const width = Math.max(...lines.map((l) => measureText(l, font)));
    const x = Math.max(plot.x + width / 2, Math.min(plot.x + plot.width - width / 2, (p.from + p.to) / 2));
    const box = { from: x - width / 2 - size * 0.4, to: x + width / 2 + size * 0.4 };
    let row = 0;
    while (taken.some((t) => t.from < box.to && t.to > box.from && t.row < row + lines.length && t.row >= row)) row += 1;
    lines.forEach((_, k) => taken.push({ ...box, row: row + k }));
    return { lines, x, row };
  });
  const rows = Math.max(0, ...taken.map((t) => t.row + 1));
  return {
    height: rows ? rows * step + 2 : 0,
    draw: (bottom) => names.flatMap(({ lines, x, row }) => lines.map((value, k) =>
      text(x, bottom - 2 - (row + lines.length - 1 - k) * step - size * 0.12, value, size, { anchor: 'middle', target: 'time.periods' })))
  };
}

/** Which of many things side by side can be shown: both ends, then what fits from the left. */
export function fitting(at: readonly number[], widths: readonly number[], gap: number): number[] {
  const free = (a: number, b: number) => at[b]! - at[a]! >= (widths[a]! + widths[b]!) / 2 + gap;
  const last = at.length - 1;
  if (last < 1) return at.map((_, i) => i);
  const kept = [0];
  for (let i = 1; i < last; i += 1) if (free(kept.at(-1)!, i) && free(i, last)) kept.push(i);
  return free(kept.at(-1)!, last) ? [...kept, last] : kept;
}

/** A table under the axis with the number measured at each time. */
export function countTable(result: TimeResult, series: readonly Series[], xOf: (plot: Rect, axis: Scale | null, time: number) => number, first: number, ctx: LayoutContext): BelowPlot & { missing: () => number } {
  const { style, sizes } = ctx;
  const font = { family: style.font, size: sizes.small };
  const step = lineHeight(sizes.small);
  const alone = series.length === 1 && !series[0]!.label;
  const names = series.map((s) => (alone ? ['*n*'] : wrapText(s.label, font, ctx.width * 0.24)));
  const counts = result.cells.map((row) => row.map((c) => (Number.isNaN(c.n) || !c.n ? (c.moments ? '?' : '0') : formatCount(c.n))));
  const wide = result.places.map((_, t) => Math.max(...counts.map((row) => measureText(row[t]!, font))));
  const nameWidth = Math.max(...names.flat().map((n) => measureText(n, font)));
  const gap = sizes.small * 0.5;
  const top = sizes.small * 0.6;
  const heading = alone ? 0 : step * 1.05;
  let missing = 0;
  return {
    missing: () => missing,
    height: top + heading + names.reduce((a, n) => a + n.length * step, 0) + 1,
    left: Math.max(0, nameWidth + gap * 1.4 + (wide[0] ?? 0) / 2 - first),
    draw: (plot, start, axis) => {
      const at = result.places.map((_, t) => xOf(plot, axis, t));
      const nodes: SceneNode[] = [];
      let y = start + top;
      if (heading) {
        nodes.push(text(0, y + step * 0.78, 'Number measured', sizes.small, { bold: true, target: 'time.counts' }));
        y += heading;
      }
      const inside = result.places.map((_, t) => t).filter((t) => at[t]! >= plot.x - 0.5 && at[t]! <= plot.x + plot.width + 0.5);
      const shown = fitting(inside.map((t) => at[t]!), inside.map((t) => wide[t]!), gap).map((i) => inside[i]!);
      missing = inside.length - shown.length;
      series.forEach((s, g) => {
        names[g]!.forEach((value, k) => nodes.push(text(0, y + step * (k + 0.78), value, sizes.small, {
          target: alone ? 'time.counts' : seriesTarget(s.name), edit: !alone && names[g]!.length === 1 ? seriesTarget(s.name) : undefined
        })));
        for (const t of shown) nodes.push(text(at[t]!, y + step * 0.78, counts[g]![t]!, sizes.small, { anchor: 'middle', target: 'time.counts' }));
        y += names[g]!.length * step;
      });
      return nodes;
    }
  };
}

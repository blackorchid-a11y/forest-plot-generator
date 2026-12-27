import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import type { Frame } from '@core/chart/frame';
import { formatPlain } from '@core/format/numbers';
import { group, line, path, type Point, polyline, steps } from '@core/scene/build';
import type { Rect, SceneNode } from '@core/scene/types';
import type { SurvivalResult } from './compute';
import { type Canvas, censorMarks, type Curve, curvesOf, highestValue, intervalShapes, outline, shownCauses, shownGroups } from './curves';
import { drawLabels, type LineLabel } from './lineLabels';
import { atCorner, findPlace, occupancy, type Occupancy, type Placed } from './placement';
import { legendArea, planFrame } from './plan';
import type { Corner, SurvivalSpec } from './spec';
import { blockNotes, isEmpty, measureBlock, type MeasuredBlock, statsBlock, usedTimes } from './statsBlock';
import { medianName } from './wording';

const QUIET = '#6B747D';

export function survivalLayout(result: SurvivalResult, spec: SurvivalSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes } = ctx;
  const groups = shownGroups(result, spec, ctx);
  const causes = shownCauses(result, spec, ctx);
  const curves = curvesOf(result, spec, groups, causes, ctx);
  const full = spec.percent ? 100 : 1;
  const rising = spec.kind === 'competing' || spec.direction === 'events';
  const shown = (p: number): number => (spec.kind === 'survival' && rising ? 1 - p : p) * full;
  const intervals = spec.ci === 'auto' ? (curves.length <= 3 ? 'band' : 'none') : spec.ci;
  const markSize = spec.marks === 'none' ? 0 : sizes.small * 0.62 * spec.markScale;

  const top = highestValue(curves, spec, shown, full, intervals !== 'none');
  const plan = planFrame(result, spec, { groups, causes, curves }, { top, full }, ctx);
  const warnings: string[] = [];

  // The results go where they cover nothing, or else under the graph.
  let { frame } = plan;
  const map = occupied({ x: frame.x, y: frame.y, shown }, frame, curves, intervals !== 'none', markSize, ctx);
  for (const node of referenceLines(result, spec, frame, shown, ctx, [])) if (node.kind === 'line') map.mark(around([node.x1, node.y1], [node.x2, node.y2], 1), true);
  const legend = legendArea(frame, ctx);
  if (legend && spec.legend.startsWith('inside')) {
    if (map.taken(legend).solid > 0) warnings.push('The legend covers part of a curve. Choose another place for it.');
    map.mark(legend, true);
  }
  const block = statsBlock(result, spec, groups, causes, style.numbers);
  const measured = measureBlock(block, frame.plot.width * 0.72, ctx);
  const place = measured && placeBlock(measured, spec.position, frame.plot, map.taken, rising, sizes.small * 1.1);
  if (place?.covers) warnings.push('The results cover part of a curve. Choose another corner, “Automatic” or “Under the graph”.');
  if (!place && !isEmpty(block)) {
    const noted = plan.withNotes(blockNotes(block));
    if (ctx.height === null || noted.plot.height >= plan.least) frame = noted;
    else warnings.push('There is no room for the results. Make the graph taller, or show fewer of them.');
  }

  const { plot, x, y } = frame;
  const canvas: Canvas = { x, y, shown };
  const lines = curves.map((c) => path(polyline(steps(outline(c, 'value', canvas))), { stroke: c.color, strokeWidth: style.dataWidth, dash: c.dash, target: c.target }));
  const data = [
    ...(intervals === 'none' ? [] : curves.flatMap((c) => intervalShapes(c, intervals, canvas, ctx))),
    ...referenceLines(result, spec, frame, shown, ctx, warnings),
    ...(spec.marks === 'none' ? [] : curves.flatMap((c) => censorMarks(c, spec.marks as 'tick' | 'plus', markSize, canvas, ctx))),
    ...lines
  ];

  // The plotting area ends in the middle of a line that runs along its edge,
  // so the clip leaves room for it wherever the axis itself does not cut.
  const spill = Math.max(markSize / 2, style.dataWidth) + 0.5;
  const above = y.max < full - 1e-9 ? 0 : spill;
  const below = y.min > 1e-9 ? 0 : spill;
  const beyond = curves.some((c) => c.end > x.max + 1e-9) ? 0 : spill;
  const clip: Rect = { x: plot.x, y: plot.y - above, width: plot.width + beyond, height: plot.height + above + below };

  const over: SceneNode[] = [];
  if (place) over.push(...measured!.draw(place.x, place.y, place.side));
  if (plan.direct) over.push(...drawLabels(curves.map((c) => lineEnd(c, canvas, plot)), plot, plan.direct, ctx));
  if (plan.direct && frame.insets.right < plan.direct.width - 0.5) warnings.push('The names of the curves do not fit at this width.');
  const broken = y.min > 1e-9 ? axisBreak(plot, ctx) : [];
  if (broken.length) {
    warnings.push(`The vertical axis starts at ${formatPlain(y.min, style.numbers)}${spec.percent ? '%' : ''}, not at 0, which makes differences look larger. The figure marks this with a break.`);
  }
  if (y.problem) warnings.push(y.problem);
  return {
    width: frame.width, height: frame.height, insets: frame.insets, plot, warnings: [...new Set([...plan.warnings(), ...warnings])],
    nodes: [...frame.back, group(data, { clip }), ...over, ...frame.front, ...broken]
  };
}

function placeBlock(block: MeasuredBlock, position: SurvivalSpec['position'], plot: Rect, taken: Occupancy['taken'], rising: boolean, pad: number): Placed | null {
  if (position === 'below') return null;
  if (position === 'auto') {
    const order: Corner[] = rising ? ['top-left', 'bottom-right', 'top-right', 'bottom-left'] : ['top-right', 'bottom-left', 'top-left', 'bottom-right'];
    return findPlace(plot, block, taken, order, pad);
  }
  const area = atCorner(position, plot, block, pad);
  if (area.y < plot.y || area.y + area.height > plot.y + plot.height || area.x < plot.x) return null;
  return { ...area, side: position.endsWith('left') ? 'left' : 'right', covers: taken(area).solid > 0 };
}

/** Where a curve ends, or leaves the plot if that comes first: its name goes there. */
function lineEnd(curve: Curve, canvas: Canvas, plot: Rect): LineLabel {
  const points = outline(curve, 'value', canvas);
  const right = plot.x + plot.width;
  const [x, y] = points.findLast(([px]) => px <= right + 0.01) ?? points[0]!;
  return {
    label: curve.label, color: curve.color, target: curve.target, edit: curve.edit,
    x: points.at(-1)![0] > right ? right : x, y: Math.min(Math.max(y, plot.y), plot.y + plot.height),
    gone: y < plot.y - 0.5 || y > plot.y + plot.height + 0.5
  };
}

/** Dashed lines at the median and at the chosen times. */
function referenceLines(
  result: SurvivalResult, spec: SurvivalSpec, { plot, x, y }: Frame, shown: Canvas['shown'], { style }: LayoutContext, warnings: string[]
): SceneNode[] {
  const out: SceneNode[] = [];
  const look = { stroke: QUIET, strokeWidth: style.axisWidth, dash: [2.4, 2] };
  if (spec.medianLines && spec.kind === 'survival') {
    const value = shown(1 - spec.quantile / 100);
    const name = medianName(spec.quantile).toLowerCase();
    const reached = result.groups.map((g) => g.quantile!.value).filter((t, i) => t <= result.groups[i]!.end && x.contains(t));
    if (!y.contains(value)) warnings.push(`The line for the ${name} lies outside the vertical axis.`);
    else if (!reached.length) warnings.push(`No group reached the ${name}, so there is no line for it.`);
    else {
      out.push(line(plot.x, y.at(value), x.at(Math.max(...reached)), y.at(value), { ...look, target: 'survival.median' }));
      for (const t of reached) out.push(line(x.at(t), y.at(value), x.at(t), plot.y + plot.height, { ...look, target: 'survival.median' }));
    }
  }
  if (spec.timeLines) {
    for (const t of usedTimes(spec)) if (t > x.min && t <= x.max) out.push(line(x.at(t), plot.y, x.at(t), plot.y + plot.height, { ...look, target: 'survival.times' }));
  }
  return out;
}

const around = (a: Point, b: Point, by: number): Rect => ({
  x: Math.min(a[0], b[0]) - by, y: Math.min(a[1], b[1]) - by, width: Math.abs(a[0] - b[0]) + by * 2, height: Math.abs(a[1] - b[1]) + by * 2
});

/** What the printed results must not cover. */
function occupied(canvas: Canvas, { plot }: Frame, curves: readonly Curve[], withIntervals: boolean, markSize: number, { style }: LayoutContext): Occupancy {
  const { x, y, shown } = canvas;
  const map = occupancy(plot);
  const by = style.dataWidth / 2 + markSize / 2;
  for (const curve of curves) {
    const points = steps(outline(curve, 'value', canvas));
    points.forEach((p, i) => { if (i > 0) map.mark(around(points[i - 1]!, p, by), true); });
    if (withIntervals) curve.points.forEach((p, i) => {
      const { low, high, time } = curve.points[i - 1] ?? p;
      if (p.time <= curve.end && low <= high) map.mark(around([x.at(time), y.at(shown(low))], [x.at(p.time), y.at(shown(high))], 0), false);
    });
  }
  return map;
}

/** Two short strokes across the axis line: part of the scale is missing. */
function axisBreak(plot: Rect, { style, sizes }: LayoutContext): SceneNode[] {
  const h = sizes.small * 0.34;
  const half = sizes.small * 0.38;
  const middle = plot.y + plot.height - sizes.small * 0.75;
  const stroke = (y: number, look: object) => line(plot.x - half, y + h * 0.5, plot.x + half, y - h * 0.5, { target: 'axis.y', ...look });
  return [
    stroke(middle, { stroke: '#FFFFFF', strokeWidth: h }),
    ...[-0.5, 0.5].map((side) => stroke(middle + side * h, { stroke: style.ink, strokeWidth: style.axisWidth }))
  ];
}

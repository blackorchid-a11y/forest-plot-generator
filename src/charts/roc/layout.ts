import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type Frame, layoutFrame } from '@core/chart/frame';
import { resolveSeries, seriesTarget } from '@core/chart/series';
import { band as bandPath, circle, line, marker, path, type Point, polyline, text } from '@core/scene/build';
import type { Rect, SceneNode } from '@core/scene/types';
import { binormalPoints, binormalSensitivity, sensitivityAt } from '@core/stats/roc';
import { lineHeight, measureText } from '@core/text/measure';
import type { RocCurveResult, RocResult } from './compute';
import { crossing, interrupted, placeLabels } from './labels';
import { pairsLeftOut, placeLegend, type RocLegend, rocLegend } from './legend';
import { partialRange } from './resample';
import type { RocSpec } from './spec';
import { cutoffLabel } from './text';

/** Side of the plot when the page gives more width than a curve needs: about 100 mm. */
const MAX_SIDE = 285;
const GAP = 6;
/** Below this a curve can no longer be read. */
const MIN_SIDE = 56;
const GUIDE = '#8F8F8F';
const NO_LEGEND: RocLegend = { width: 0, height: 0, nodes: [] };

interface Fraction {
  sensitivity: number;
  specificity: number;
}

export const axisTitles = (spec: RocSpec): { x: string; y: string } => ({
  x: spec.axis === 'specificity' ? (spec.percent ? 'Specificity (%)' : 'Specificity')
    : spec.percent ? '100 − specificity (%)' : '1 − specificity',
  y: spec.percent ? 'Sensitivity (%)' : 'Sensitivity'
});

/** Points of a staircase that matter: those where it turns. */
export function corners(points: readonly Point[]): Point[] {
  return points.filter((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    if (!a || !b) return true;
    return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9;
  });
}

export function rocLayout(result: RocResult, spec: RocSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes, width } = ctx;
  const warnings: string[] = [];
  const series = resolveSeries(result.names, spec.groups, style);
  const titles = axisTitles(spec);
  const k = spec.percent ? 100 : 1;
  const reversed = spec.axis === 'specificity';

  // ------------------------------------------------------- frame and legend
  const frameFor = (position: RocSpec['legend'], legend: RocLegend): Frame => {
    // A little air inside the axes keeps a good curve off the axis line.
    const request = (axis: RocSpec['x']) => ({ values: [0, k], options: { ...axis, scale: 'linear' as const }, padding: 0.02, toTicks: false });
    const count = (side: number) => (side > 120 ? 5.3 : side > 60 ? 2.1 : 1.1);
    const side = Math.min(MAX_SIDE, width * 0.8, (ctx.height ?? Infinity) * 0.8);
    const drawn = legend.height > 0;
    return layoutFrame({
      x: {
        kind: 'number', request: request(spec.x), title: spec.x.title.trim() || titles.x, grid: spec.x.grid, count: count(side), edit: 'spec.x.title', reversed
      },
      y: { kind: 'number', request: request(spec.y), title: spec.y.title.trim() || titles.y, grid: spec.y.grid, count: count(side), edit: 'spec.y.title' },
      square: true, maxSide: MAX_SIDE, boxed: spec.box,
      headroom: position === 'top' && drawn ? legend.height + GAP + sizes.small * 0.6 : undefined,
      marginRight: position === 'right' && drawn ? legend.width + GAP * 2 + sizes.small * 0.4 : undefined,
      below: position === 'bottom' && drawn ? {
        height: legend.height + GAP,
        draw: (plot, top) => [placeLegend(legend, Math.max(0, Math.min(plot.x + (plot.width - legend.width) / 2, width - legend.width)), top + GAP)]
      } : undefined
    }, ctx);
  };
  const buildLegend = (room: number, withTests = true) => rocLegend(result, series, spec, ctx, room, withTests);

  let position = spec.legend;
  let legend: RocLegend = NO_LEGEND;
  let frame = frameFor(position, legend);
  /** Above or below the plot. Where the height is fixed, the curves come first. */
  const stack = (where: 'top' | 'bottom') => {
    position = where;
    legend = buildLegend(width);
    frame = frameFor(where, legend);
    const cramped = () => ctx.height !== null && legend.height > 0 && frame.plot.height < MIN_SIDE;
    if (!cramped()) return;
    legend = buildLegend(width, false);
    frame = frameFor(where, legend);
    if (cramped()) {
      legend = NO_LEGEND;
      frame = frameFor(where, legend);
    }
    warnings.push(`The figure is too low for ${legend.height ? 'the P values' : 'its legend'}. Make it higher, or let the height adjust itself.`);
  };
  if (position === 'top' || position === 'bottom') stack(position);
  if (position === 'right') {
    legend = buildLegend(width * 0.42);
    frame = frameFor(position, legend);
    if (legend.width > width * 0.5 || legend.height > frame.plot.height + sizes.body) {
      warnings.push('The legend is too large to stand beside the plot, so it is below it.');
      stack('bottom');
    }
  }
  let legendBox: Rect | null = null;
  const px = (specificity: number) => frame.x.at((reversed ? specificity : 1 - specificity) * k);
  const at = (p: Fraction): Point => [px(p.specificity), frame.y.at(p.sensitivity * k)];
  const pointsOf = (curve: RocCurveResult): Point[] => (curve.fit ? binormalPoints(curve.fit) : curve.roc.points).map(at);

  if (position.startsWith('inside')) {
    const { plot } = frame;
    const pad = sizes.body * 0.65;
    // Wide and low fits best under most curves; a narrower one stays clear of a poor test's.
    for (const share of [1, 0.7, 0.5]) {
      legend = buildLegend(plot.width * share - pad * 2);
      const box = {
        x: position.endsWith('left') ? plot.x + pad : plot.x + plot.width - legend.width - pad,
        y: position.includes('top') ? plot.y + pad * 0.6 : plot.y + plot.height - legend.height - pad * 0.7,
        width: legend.width, height: legend.height
      };
      const roomy = { x: box.x - 3, y: box.y - 2, width: box.width + 6, height: box.height + 4 };
      if (box.width > plot.width - pad * 2 || box.height > plot.height * 0.5 || result.curves.some((c) => crossing(pointsOf(c), roomy) > 0)) continue;
      legendBox = box;
      break;
    }
    if (!legendBox && legend.height) {
      warnings.push('There is no room for the legend inside the plot, so it is below it.');
      stack('bottom');
    }
  }
  const { plot, x, y } = frame;

  // ------------------------------------------------- labels of the cut-offs
  const drawn = result.curves.map((curve) => ({ curve, own: series.find((s) => s.name === curve.name)!, points: pointsOf(curve) }));
  const marked = drawn.filter(({ curve: { cutoff } }) => cutoff && x.contains((reversed ? cutoff.specificity : 1 - cutoff.specificity) * k) && y.contains(cutoff.sensitivity * k));
  const size = sizes.body * 0.72;
  const font = { family: style.font, size: sizes.small };
  const step = lineHeight(sizes.small);
  const diagonal: Point[] = [at({ sensitivity: 0, specificity: 1 }), at({ sensitivity: 1, specificity: 0 })];
  const crosshair = (curve: RocCurveResult): Point[][] => {
    const p = at(curve.cutoff!);
    return [[p, [p[0], plot.y + plot.height]], [[plot.x, p[1]], p]];
  };
  const labels = marked.map(({ curve }) => ({ curve, lines: cutoffLabel(curve, spec, style.numbers) })).filter((l) => l.lines.length);
  const places = placeLabels(labels.map(({ curve, lines }) => ({
    at: at(curve.cutoff!), width: Math.max(...lines.map((l) => measureText(l, font))), height: lines.length * step - sizes.small * 0.2
  })), {
    plot, blocked: legendBox ? [legendBox] : [], gap: size * 1.05,
    lines: [
      ...drawn.map((d) => ({ points: d.points, weight: 6 })),
      ...drawn.filter(({ curve }) => curve.fit && spec.showSteps).map(({ curve }) => ({ points: curve.roc.points.map(at), weight: 2.5 })),
      ...drawn.flatMap(({ curve }) => (curve.band ? [bandEdge(curve, 'low'), bandEdge(curve, 'high')].map((points) => ({ points: points.map(at), weight: 1.6 })) : [])),
      ...(spec.diagonal ? [{ points: diagonal, weight: 0.7 }] : []),
      ...(spec.crosshair ? marked.flatMap(({ curve }) => crosshair(curve).map((points) => ({ points, weight: 2 }))) : [])
    ]
  });
  // Guides stop short of any text that stands in their way.
  const words: Rect[] = [...(legendBox && legend.height ? [legendBox] : []), ...places.filter((p) => p !== null)]
    .map((r) => ({ x: r.x - 3, y: r.y - 1.5, width: r.width + 6, height: r.height + 3 }));

  // ------------------------------------------------------------- the curves
  const nodes: SceneNode[] = [];
  const guide = { stroke: GUIDE, strokeWidth: style.axisWidth };
  const guideLine = (a: Point, b: Point, look: Parameters<typeof line>[4]) =>
    interrupted(a, b, words).forEach(([from, to]) => nodes.push(line(...from, ...to, look)));
  const picked = (name: string) => drawn.find((d) => d.curve.name === name) ?? drawn[0]!;
  const partial = partialRange(spec);

  if (spec.shade) {
    const { curve, own } = picked(spec.shadeFor);
    nodes.push(path(polyline(shadedArea(curve, partial).map(at), true), { fill: own.color, fillOpacity: 0.14, target: 'roc.area' }));
  }
  const bands = drawn.filter((d) => d.curve.band);
  for (const { curve, own } of bands) {
    nodes.push(path(bandPath(bandEdge(curve, 'high').map(at), bandEdge(curve, 'low').map(at)),
      { fill: own.color, fillOpacity: bands.length > 2 ? 0.1 : 0.16, target: 'roc.band' }));
  }
  if (spec.diagonal) guideLine(diagonal[0]!, diagonal[1]!, { ...guide, dash: [3, 2.4], target: 'roc.diagonal' });
  if (partial) {
    for (const edge of [partial.from, partial.to]) {
      if (edge <= 0 || edge >= 1) continue;
      const look = { ...guide, dash: [1.2, 1.6], target: 'roc.area' };
      if (partial.axis === 'specificity') guideLine([px(edge), plot.y], [px(edge), plot.y + plot.height], look);
      else guideLine([plot.x, y.at(edge * k)], [plot.x + plot.width, y.at(edge * k)], look);
    }
  }
  if (spec.crosshair) {
    for (const { curve, own } of marked) {
      const look = { stroke: marked.length > 1 ? own.color : GUIDE, strokeWidth: style.axisWidth, dash: [2, 1.8], target: 'roc.cutoff' };
      for (const [a, b] of crosshair(curve)) guideLine(a!, b!, look);
    }
  }
  for (const { curve, own, points } of drawn) {
    const target = seriesTarget(curve.name);
    if (curve.fit && spec.showSteps) {
      nodes.push(path(polyline(corners(curve.roc.points.map(at))), { stroke: own.color, strokeWidth: style.dataWidth * 0.55, opacity: 0.5, join: 'round', target }));
    }
    nodes.push(path(polyline(corners(points)), { stroke: own.color, strokeWidth: style.dataWidth * 1.15, dash: own.dash, join: 'round', target }));
  }

  // ---------------------------------------------------- what goes on top
  const over: SceneNode[] = [];
  places.forEach((place, i) => {
    const { curve, lines } = labels[i]!;
    if (!place) {
      warnings.push(`There is no room for the label of the cut-off on ${series.find((s) => s.name === curve.name)!.label}. It is in the results.`);
      return;
    }
    if (place.leader) {
      const stroke = labels.length > 1 ? series.find((s) => s.name === curve.name)!.color : GUIDE;
      over.push(line(...at(curve.cutoff!), ...place.leader, { stroke, strokeWidth: style.axisWidth * 0.9, target: 'roc.cutoff' }));
    }
    lines.forEach((value, row) => over.push(text(place.x, place.y + step * (row + 0.74), value, sizes.small, { target: 'roc.cutoff' })));
  });
  for (const { curve, own } of marked) {
    const [cx, cy] = at(curve.cutoff!);
    over.push(circle(cx, cy, size / 2 + style.dataWidth * 0.45, { fill: '#FFFFFF', target: 'roc.cutoff' }));
    over.push(marker(own.shape, cx, cy, size, { fill: own.color, target: 'roc.cutoff' }));
  }
  const centred = Math.max(0, Math.min(plot.x + (plot.width - legend.width) / 2, width - legend.width));
  if (legendBox) over.push(placeLegend(legend, legendBox.x, legendBox.y));
  else if (legend.height && position === 'right') over.push(placeLegend(legend, plot.x + plot.width + GAP * 2, plot.y));
  else if (legend.height && position === 'top') over.push(placeLegend(legend, centred, Math.max(0, plot.y - legend.height - GAP)));

  if (pairsLeftOut(result, spec)) warnings.push(`${pairsLeftOut(result, spec)} more pairs of curves are compared in the results.`);
  for (const domain of [x, y]) if (domain.problem) warnings.push(domain.problem);

  const layout = frame.finish(nodes, over);
  return { ...layout, warnings: [...new Set(warnings)] };
}

const bandEdge = (curve: RocCurveResult, side: 'low' | 'high'): Fraction[] =>
  (curve.band ?? []).map((b) => ({ specificity: b.specificity, sensitivity: b[side] }));

/** Outline of the area under a curve, or of the part of it that is measured. */
function shadedArea(curve: RocCurveResult, partial: ReturnType<typeof partialRange>): Fraction[] {
  const points: Fraction[] = curve.fit ? binormalPoints(curve.fit) : curve.roc.points;
  if (!partial) return [...points, { sensitivity: 0, specificity: 0 }];
  if (partial.axis === 'specificity') {
    const edge = (specificity: number): Fraction =>
      ({ specificity, sensitivity: curve.fit ? binormalSensitivity(curve.fit, specificity) : sensitivityAt(curve.roc.points, specificity) });
    const inside = points.filter((p) => p.specificity > partial.from + 1e-9 && p.specificity < partial.to - 1e-9);
    // At the first edge the curve may still have to climb to where it leaves off.
    const start = points.filter((p) => Math.abs(p.specificity - partial.to) < 1e-9);
    return [
      { specificity: partial.to, sensitivity: 0 }, ...(start.length ? [] : [edge(partial.to)]), ...start, ...inside, edge(partial.from), { specificity: partial.from, sensitivity: 0 }
    ];
  }
  const between = (sensitivity: number): Fraction => {
    const i = points.findIndex((p) => p.sensitivity >= sensitivity - 1e-12);
    const b = points[Math.max(0, i)]!;
    const a = points[i - 1];
    if (!a || b.sensitivity === a.sensitivity) return { sensitivity, specificity: b.specificity };
    return { sensitivity, specificity: a.specificity + ((sensitivity - a.sensitivity) / (b.sensitivity - a.sensitivity)) * (b.specificity - a.specificity) };
  };
  return [
    { sensitivity: partial.from, specificity: 0 }, between(partial.from), ...points.filter((p) => p.sensitivity > partial.from && p.sensitivity < partial.to),
    between(partial.to), { sensitivity: partial.to, specificity: 0 }
  ];
}


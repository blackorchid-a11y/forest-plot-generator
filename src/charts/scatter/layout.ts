import type { AxisOptions } from '@core/axis/scale';
import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type BelowPlot, type Frame, type FrameSpec, withClearLegend } from '@core/chart/frame';
import { alongLine, type LabelRequest, placeLabels } from '@core/chart/pointLabels';
import { resolveSeries, type Series, seriesLegend, seriesTarget } from '@core/chart/series';
import { layoutFrameWithText, type Mark } from '@core/chart/statText';
import { formatPlain } from '@core/format/numbers';
import { LEGEND_MOVED, type LegendEntry } from '@core/legend';
import { band, circle, line, MARKER_SHAPES, path, type Point, polyline, text } from '@core/scene/build';
import type { PathCommand, SceneNode } from '@core/scene/types';
import { seriesColor, usesPatterns } from '@core/style';
import { centreShift, lineHeight, measureText } from '@core/text/measure';
import { backward, forward, type PointSet, type ScatterPoint, type ScatterResult } from './compute';
import { type Dot, dotLook, drawBubbles, drawDots, keySizes } from './points';
import type { ScatterSpec } from './spec';
import { FIT_NAMES, statLines } from './text';

const REFERENCE = '#737373';
const IDENTITY_DASH = [4, 2.4];

/** The groups as drawn. A graph without groups has one, in the colour chosen for the points. */
export function scatterSeries(result: ScatterResult, spec: ScatterSpec, ctx: Pick<LayoutContext, 'style'>): Series[] {
  const series = resolveSeries(result.groups, spec.groups, ctx.style);
  if (series.length === 1) return [{ ...series[0]!, color: spec.color ?? seriesColor(ctx.style, 0), dash: [], shape: 'circle', hidden: false }];
  const shapes = !result.names.size && (spec.shapes || usesPatterns(ctx.style));
  return series.map((s) => ({ ...s, shape: shapes ? MARKER_SHAPES[s.slot % 5]! : 'circle' as const }));
}

interface DrawnCurve {
  set: PointSet;
  line: Point[];
  confidence: { upper: Point[]; lower: Point[] } | null;
  prediction: { upper: Point[]; lower: Point[] } | null;
}

export const scatterLayout = (result: ScatterResult, spec: ScatterSpec, ctx: LayoutContext): PanelLayout =>
  withClearLegend(spec, (s) => drawGraph(result, s, ctx));

function drawGraph(result: ScatterResult, spec: ScatterSpec, ctx: LayoutContext): PanelLayout {
  const { style, sizes } = ctx;
  const { points, logX, logY } = result;
  const series = scatterSeries(result, spec, ctx);
  const bySeries = new Map(series.map((s) => [s.name, s]));
  const grouped = result.sets.some((s) => s.group !== null);
  const bubbles = Boolean(result.names.size);
  const largest = points.reduce((a, p) => Math.max(a, p.size ?? 0), 0);
  const look = dotLook(points.length, sizes.body);
  const bubbleMax = Math.min(ctx.width * 0.09, sizes.body * 2.9) * spec.markerScale;
  const diameter = (p: { size: number | null }) => (p.size === null ? look.size * spec.markerScale : Math.max(1.6, bubbleMax * Math.sqrt(p.size / largest)));

  const [fx, fy] = [forward(logX), forward(logY)];
  const [bx, by] = [backward(logX), backward(logY)];
  const bands = { confidence: spec.band === 'confidence' || spec.band === 'both', prediction: spec.band === 'prediction' || spec.band === 'both' };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  // Room for the fitted lines and their bands, unless a wild curve would flatten the data.
  const [yLow, yHigh] = [ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))].map(fy) as [number, number];
  const slack = (yHigh - yLow) * 0.35;
  const ends = result.sets.flatMap(({ curve, from, to }) => (curve && to > from ? [from, to].flatMap((x) => {
    const at = curve.at(x, spec.level);
    return [at.y, ...[bands.confidence && at.confidence, bands.prediction && at.prediction].flatMap((b) => (b ? [b.low, b.high] : []))];
  }) : [])).filter((v) => v > yLow - slack && v < yHigh + slack).map(by);

  const { equal } = spec;
  const both = [...xs, ...ys];
  // The data fill the graph, but an axis of positive values never runs into negative ones.
  const request = (options: AxisOptions, values: readonly number[]) => ({
    values, options, padding: bubbles ? Math.max(0.07, bubbleMax / Math.min(ctx.width, (ctx.height ?? ctx.width) * 0.7)) : 0.035, toTicks: false, bounds: values.every((v) => v >= 0) ? [0, null] as const : undefined
  });
  const count = (length: number, spacing: number) => Math.max(3, Math.min(8, Math.round((length * 0.8) / spacing)));
  const aspect = equal ? 0.9 : 0.75;
  const axisY = equal ? { ...spec.x, title: spec.y.title, grid: spec.y.grid } : spec.y;
  const frameSpec: FrameSpec = {
    x: {
      kind: 'number', title: spec.x.title || result.names.x, grid: spec.x.grid, edit: 'spec.x.title', request: request(spec.x, [...(equal ? both : xs), ...result.refX]),
      count: count(ctx.width, 42)
    },
    y: {
      kind: 'number', title: spec.y.title || result.names.y, grid: spec.y.grid, edit: 'spec.y.title',
      request: request(axisY, equal ? [...both, ...result.refX] : [...ys, ...ends, ...result.refY]), count: equal ? count(ctx.width, 42) : count(ctx.height ?? ctx.width * aspect, 30)
    },
    legend: { entries: legendEntries(result, spec, ctx, series, grouped), position: spec.legend },
    below: bubbles && spec.sizeKey && spec.legend !== 'none' ? sizeKey(result, ctx, (size) => diameter({ size })) : undefined,
    boxed: spec.boxed, square: equal, aspect
  };

  const curvesIn = (frame: Frame): DrawnCurve[] => {
    const { plot, x, y } = frame;
    const pin = (v: number) => Math.max(plot.y - plot.height * 2, Math.min(plot.y + plot.height * 3, y.at(v)));
    return result.sets.flatMap((set): DrawnCurve[] => {
      const { curve } = set;
      if (!curve || !(set.to > set.from)) return [];
      const low = spec.extend ? fx(x.min) : Math.max(set.from, fx(x.min));
      const high = spec.extend ? fx(x.max) : Math.min(set.to, fx(x.max));
      if (!(high > low)) return [];
      const count = curve.loess ? 80 : 48;
      const at = Array.from({ length: count + 1 }, (_, i) => {
        const u = low + ((high - low) * i) / count;
        return { px: x.at(bx(u)), ...curve.at(u, spec.level) };
      });
      const edge = (key: 'confidence' | 'prediction') => (bands[key] && at.every((p) => p[key] && Number.isFinite(p[key].low))
        ? { upper: at.map((p): Point => [p.px, pin(by(p[key]!.high))]), lower: at.map((p): Point => [p.px, pin(by(p[key]!.low))]) } : null);
      return [{ set, line: at.map((p): Point => [p.px, pin(by(p.y))]), confidence: edge('confidence'), prediction: edge('prediction') }];
    });
  };
  const inside = (frame: Frame, p: ScatterPoint) => frame.x.contains(p.x) && frame.y.contains(p.y);
  const marksOf = (frame: Frame): Mark[] => [
    ...result.refX.filter((v) => frame.x.contains(v)).flatMap((v) => alongLine([[frame.x.at(v), frame.plot.y], [frame.x.at(v), frame.plot.y + frame.plot.height]])),
    ...result.refY.filter((v) => frame.y.contains(v)).flatMap((v) => alongLine([[frame.plot.x, frame.y.at(v)], [frame.plot.x + frame.plot.width, frame.y.at(v)]])),
    ...points.filter((p) => inside(frame, p)).map((p) => ({ x: frame.x.at(p.x), y: frame.y.at(p.y), r: diameter(p) / 2 })),
    ...curvesIn(frame).flatMap((c) => [c.line, ...(c.confidence ? [c.confidence.upper, c.confidence.lower] : []), ...(c.prediction ? [c.prediction.upper, c.prediction.lower] : [])].flatMap((l) => alongLine(l)))
  ];

  const { frame, nodes: written, box } = layoutFrameWithText(frameSpec, ctx, {
    lines: statLines(result, spec, (g) => bySeries.get(g)?.label ?? g, style.numbers), place: spec.textPlace, target: 'stats', marks: marksOf
  });
  const { plot, x, y } = frame;
  const bottom = plot.y + plot.height;

  // --------------------------------------------------- lines and their bands
  const under: SceneNode[] = [];
  const lines: SceneNode[] = [];
  for (const { set, line: along, confidence, prediction } of curvesIn(frame)) {
    const own = set.group === null ? null : bySeries.get(set.group)!;
    const color = own?.color ?? (series.length > 1 ? style.ink : series[0]!.color);
    if (confidence) under.push(path(band(confidence.upper, confidence.lower), { fill: color, fillOpacity: 0.16, target: 'fit' }));
    if (prediction) {
      const edge = { stroke: color, strokeWidth: style.dataWidth * 0.55, dash: [2.4, 2], target: 'fit' };
      under.push(path(polyline(prediction.upper), edge), path(polyline(prediction.lower), edge));
    }
    lines.push(path(polyline(along), { stroke: color, strokeWidth: style.dataWidth * 1.35, dash: own?.dash, join: 'round', target: 'fit' }));
  }
  const reference = { stroke: REFERENCE, strokeWidth: style.axisWidth, dash: [3, 2.2], target: 'lines' };
  for (const at of result.refX) if (x.contains(at)) under.push(line(x.at(at), plot.y, x.at(at), bottom, reference));
  for (const at of result.refY) if (y.contains(at)) under.push(line(plot.x, y.at(at), plot.x + plot.width, y.at(at), reference));
  if (spec.identity) {
    const [low, high] = [Math.max(x.min, y.min), Math.min(x.max, y.max)];
    if (high > low) under.push(line(x.at(low), y.at(low), x.at(high), y.at(high), { stroke: REFERENCE, strokeWidth: style.dataWidth * 0.8, dash: IDENTITY_DASH, target: 'lines' }));
  }

  // ----------------------------------------------------------------- points
  const shown = points.filter((p) => inside(frame, p));
  const dots = shown.map((p): Dot => {
    const { color, shape } = bySeries.get(p.group)!;
    return { id: p.id, x: x.at(p.x), y: y.at(p.y), size: diameter(p), color, shape };
  });
  const opacity = spec.opacity ?? (bubbles ? 0.5 : look.opacity);
  const over: SceneNode[] = bubbles ? drawBubbles(dots, opacity) : drawDots(dots, opacity, points.length <= 150);
  if (spec.rug) over.push(...rug(dots, frame, opacity, style.axisWidth));

  // ------------------------------------------------------------------ names
  const warnings: string[] = frame.legendMoved ? [LEGEND_MOVED] : [];
  const named = spec.labels ? shown.flatMap((p, i) => (p.label ? [{ p, dot: dots[i]! }] : [])) : [];
  if (named.length) {
    const requests = named.map(({ p, dot }): LabelRequest => ({ x: dot.x, y: dot.y, r: dot.size / 2, label: p.label }));
    const order = named.map((_, i) => i).sort((a, b) => named[b]!.dot.size - named[a]!.dot.size);
    const { placed, dropped } = placeLabels(order.map((i) => requests[i]!), {
      plot, font: { family: style.font, size: sizes.small }, marks: marksOf(frame), blocked: [box, frame.legendBox].filter((b) => b !== null)
    });
    for (const label of placed) {
      const { p } = named[order[label.index]!]!;
      if (label.leader) over.push(line(...label.leader, { stroke: REFERENCE, strokeWidth: 0.4 }));
      over.push(text(label.x, label.y, p.label, sizes.small, { anchor: label.anchor, target: `row:${p.id}`, edit: `cell.${p.id}.label` }));
    }
    if (dropped) warnings.push(`${dropped} of ${named.length} names do not fit. Make the graph larger, or clear the names that matter less.`);
  }
  const outside = points.length - shown.length;
  if (outside) warnings.push(`${outside} ${outside === 1 ? 'point lies' : 'points lie'} beyond the axis limits you set.`);
  return { ...frame.finish(under, [...over, ...clipTo(lines, frame), ...written]), warnings };
}

/** Fitted lines run over the points, but not over the axes. */
const clipTo = (nodes: SceneNode[], frame: Frame): SceneNode[] => (nodes.length ? [{ kind: 'group', children: nodes, clip: frame.plot }] : []);

/** Short ticks along the axes where the points are. */
function rug(dots: readonly Dot[], { plot }: Frame, opacity: number, width: number): SceneNode[] {
  const bottom = plot.y + plot.height;
  const byColor = new Map<string, PathCommand[]>();
  for (const { x, y, color } of dots) {
    if (!byColor.has(color)) byColor.set(color, []);
    byColor.get(color)!.push(['M', x, bottom - 1.2], ['L', x, bottom - 5.2], ['M', plot.x + 1.2, y], ['L', plot.x + 5.2, y]);
  }
  return [...byColor].map(([color, d]) => path(d, { stroke: color, strokeWidth: width, opacity: Math.max(0.35, opacity * 0.8), target: 'points' }));
}

function legendEntries(result: ScatterResult, spec: ScatterSpec, ctx: LayoutContext, series: readonly Series[], grouped: boolean): LegendEntry[] {
  const entries: LegendEntry[] = [];
  if (series.length > 1) {
    const withLine = grouped && spec.fit !== 'none';
    entries.push(...series.filter((s) => !s.hidden).map((s) => seriesLegend(s, withLine ? 'line-marker' : 'marker', { target: seriesTarget(s.name) })));
  }
  if (spec.identity) {
    const curve = result.sets[0]?.curve;
    if (!grouped && curve) entries.push({ key: 'line', label: FIT_NAMES[curve.shape], color: series.length > 1 ? ctx.style.ink : series[0]!.color, target: 'fit' });
    entries.push({ key: 'line', label: 'Line of identity', color: REFERENCE, dash: IDENTITY_DASH, target: 'lines' });
  }
  return entries;
}

/** A row of circles that shows what their area stands for. */
function sizeKey(result: ScatterResult, ctx: LayoutContext, diameter: (size: number) => number): BelowPlot | undefined {
  const { style, sizes } = ctx;
  const values = result.points.map((p) => p.size!);
  const key = keySizes(values.reduce((a, b) => Math.max(a, b)), values.reduce((a, b) => Math.min(a, b)));
  const font = { family: style.font, size: sizes.small };
  const items = key.map((v) => ({ v, d: diameter(v), label: formatPlain(v, style.numbers) }));
  const tallest = Math.max(lineHeight(sizes.small), ...items.map((i) => i.d));
  const title = `${result.names.size}:`;
  const itemsWidth = items.reduce((s, i) => s + i.d + 3 + measureText(i.label, font) + sizes.body, -sizes.body);
  const titleWidth = measureText(title, font);
  // The name goes on its own line when it does not fit before the circles.
  const oneLine = titleWidth + sizes.body * 0.8 + itemsWidth <= ctx.width * 0.96;
  const height = tallest + 6 + (oneLine ? 0 : lineHeight(sizes.small));
  if (itemsWidth > ctx.width || titleWidth > ctx.width) return undefined;
  return {
    height,
    draw: (plot, top) => {
      const width = oneLine ? titleWidth + sizes.body * 0.8 + itemsWidth : Math.max(titleWidth, itemsWidth);
      const start = Math.max(0, Math.min(plot.x + (plot.width - width) / 2, ctx.width - width));
      const middle = top + height - tallest / 2 - 1;
      const nodes: SceneNode[] = [text(start, oneLine ? middle + centreShift(font) : top + 4 + lineHeight(sizes.small) * 0.76, title, sizes.small, { target: 'points' })];
      let at = oneLine ? start + titleWidth + sizes.body * 0.8 : start;
      for (const { d, label } of items) {
        nodes.push(circle(at + d / 2, middle, d / 2, { stroke: REFERENCE, strokeWidth: 0.6, fill: REFERENCE, fillOpacity: 0.2, target: 'points' }));
        nodes.push(text(at + d + 3, middle + centreShift(font), label, sizes.small, { target: 'points' }));
        at += d + 3 + measureText(label, font) + sizes.body;
      }
      return nodes;
    }
  };
}

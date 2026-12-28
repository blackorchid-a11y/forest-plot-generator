import type { LayoutContext, PanelLayout } from '@core/chart/contract';
import { type Frame, type FrameSpec, layoutFrame } from '@core/chart/frame';
import { resolveSeries, type Series, seriesLegend } from '@core/chart/series';
import { spreadLabels } from '@core/chart/spread';
import { layoutLegend } from '@core/legend';
import { band, line, marker, path, type Point, polyline, rect, text } from '@core/scene/build';
import type { SceneNode } from '@core/scene/types';
import type { Estimate, LimitsAt } from '@core/stats/agreement';
import { seriesColor } from '@core/style';
import { lineHeight, measureText, truncateText } from '@core/text/measure';
import type { AgreementResult } from './compute';
import type { AgreementSpec } from './spec';
import { acceptText, axisTitles, differenceText, equation, intervalText, lineNames } from './text';

const GUIDE = '#8F8F8F';
/** The acceptable difference, apart from anything that was measured. */
const acceptColor = (style: LayoutContext['style']): string => (style.palette === 'grey' ? '#606060' : '#2E7D5B');
const ASPECT = 0.7;
/** Lowest plotting area in points: what a free height is raised to, and below which (or as narrow) parts are dropped. */
const COMFORTABLE = 85;
const CRAMPED = 50;

type LineKey = 'upper' | 'bias' | 'lower';
const KEYS: LineKey[] = ['upper', 'bias', 'lower'];

interface EndLabel {
  /** Value on the y axis where the line ends. */
  value: number;
  lines: string[];
  target: string;
}

/** What is written at the right-hand end of the lines, from full to short. */
function endLabels(result: AgreementResult, spec: AgreementSpec, ctx: LayoutContext, detail: 'all' | 'values' | 'one line'): EndLabel[] {
  if (spec.labels === 'none') return [];
  const { numbers } = ctx.style;
  const names = lineNames(result, spec, numbers);
  const out: EndLabel[] = KEYS.map((key) => {
    const at: Estimate = result.curve ? result.curve.at(-1)![key] : result.limits![key];
    const value = result.curve ? slopeText(result, spec, key, ctx) : differenceText(at.value, result, spec, numbers);
    const interval = spec.labelInterval && detail === 'all' && !result.curve ? intervalText(at.low, at.high, result, numbers) : '';
    const name = spec.labels === 'value' && value ? '' : names[key];
    const lines = detail === 'one line' ? [[name, value].filter(Boolean).join(' ')] : [name, value, interval].filter(Boolean);
    return { value: at.value, lines, target: 'agreement.labels' };
  });
  if (result.acceptance) {
    const { low, high } = result.acceptance;
    for (const value of [high, low]) {
      const words = acceptText(value, result, spec, numbers);
      out.push({ value, lines: spec.labels === 'value' ? [words] : detail === 'one line' ? [`Acceptable ${words}`] : ['Acceptable', words], target: 'agreement.accept' });
    }
  }
  return out;
}

/** A straight line has an equation; a ratio's is only straight on log axes, so that one goes to the results. */
function slopeText(result: AgreementResult, spec: AgreementSpec, key: LineKey, ctx: LayoutContext): string {
  if (spec.difference === 'ratio' || !result.curve) return '';
  const [a, b] = [result.curve[0]!, result.curve.at(-1)!];
  const slope = (b[key].value - a[key].value) / (b.x - a.x);
  return equation(a[key].value - slope * a.x, slope, result.decimals, ctx.style.numbers);
}

export function agreementLayout(result: AgreementResult, spec: AgreementSpec, ctx: LayoutContext, warnings: string[] = []): PanelLayout {
  const { style, sizes, width } = ctx;
  const series = resolveSeries(result.names, spec.groups, style);
  const titles = axisTitles(result, spec, width > 160);
  const ratio = spec.difference === 'ratio';
  const nothing = ratio ? 1 : 0;
  // A logarithmic axis has no place for 0 and below.
  const drawable = (at: number) => spec.x.scale !== 'log' || at > 0;
  const curve: readonly LimitsAt[] | null = result.curve?.filter((l) => drawable(l.x)) ?? null;
  const levels = curve ?? [result.limits!];

  // ------------------------------------------------------------- the frame
  const ends = levels.flatMap((l) => KEYS.flatMap((key) => (spec.bands ? [l[key].value, l[key].low, l[key].high] : [l[key].value]))).filter(Number.isFinite);
  const heights = [...result.points.map((p) => p.difference), ...ends, ...(spec.zero ? [nothing] : []), ...(result.acceptance ? [result.acceptance.low, result.acceptance.high] : [])];
  const small = { family: style.font, size: sizes.small };
  const step = lineHeight(sizes.small);
  const shown = series.filter((s) => !s.hidden && result.points.some((p) => p.group === s.name));
  const tall = ctx.height ?? width * ASPECT;
  const entries = shown.length > 1 ? shown.map((s) => seriesLegend(s, 'marker', spec.points === 'open' ? { fill: 'none' } : {})) : [];
  const frameFor = (margin: number, position: AgreementSpec['legend'], extra = 0): Frame => {
    const frame: FrameSpec = {
      x: { kind: 'number', request: { values: result.points.map((p) => p.x), options: spec.x, padding: 0.05, toTicks: false }, title: spec.x.title.trim() || titles.x, grid: spec.x.grid, edit: 'spec.x.title', count: Math.min(9, Math.max(2.8, (width - margin) / 40)) },
      y: {
        kind: 'number', request: { values: heights, options: { ...spec.y, scale: ratio ? 'log' : 'linear' }, padding: 0.05, toTicks: false, ...(spec.zero ? { reference: nothing } : {}) },
        title: spec.y.title.trim() || titles.y, grid: spec.y.grid, edit: 'spec.y.title', count: Math.min(8, Math.max(4.2, tall / 32))
      },
      legend: { position, entries },
      marginRight: margin || undefined, boxed: spec.box, aspect: ASPECT + extra / width
    };
    const done = layoutFrame(frame, ctx);
    // Long titles and legends must not eat the plot of a narrow figure.
    const missing = Math.max(COMFORTABLE, done.plot.width * 0.6) - done.plot.height;
    return ctx.height === null && extra === 0 && missing > 1 ? frameFor(margin, position, missing) : done;
  };

  // ------------------------------------------- values at the ends of the lines
  const gap = sizes.small * 0.7;
  const details = ['all', 'values', 'one line'] as const;
  let legend = spec.legend;
  if (entries.length && legend === 'right' && spec.labels !== 'none') {
    legend = 'top';
    warnings.push('The values of the lines stand on the right, so the legend is above the plot.');
  }
  const inside = entries.length > 0 && legend.startsWith('inside');
  const key = layoutLegend(entries, width * 0.6, ctx, { column: true });
  if (inside) heights.push(clearOf(heights, (key.height + sizes.body) / frameFor(0, legend).plot.height, legend.includes('top'), ratio));
  let labels: EndLabel[] = [];
  let middles: number[] | null = [];
  let frame = frameFor(0, legend);
  for (const detail of details) {
    labels = endLabels(result, spec, ctx, detail);
    if (!labels.length) break;
    const widest = Math.max(...labels.flatMap((l) => l.lines).map((l) => measureText(l, small)));
    if (widest > width * 0.36 && detail !== 'one line') continue;
    frame = frameFor(widest + gap + 2, legend);
    const { plot, y } = frame;
    labels = labels.filter((l) => y.contains(l.value));
    middles = spreadLabels(labels.map((l) => ({ at: y.at(l.value), height: l.lines.length * step + sizes.small * 0.2 })), Math.max(0, plot.y - step * 0.8), plot.y + plot.height + step * 0.5);
    if (middles && widest <= width * 0.45 && plot.width >= CRAMPED) {
      if (spec.labelInterval && detail !== 'all' && result.limits) warnings.push('There is no room for the confidence intervals beside the lines. They are in the results.');
      break;
    }
    middles = null;
  }
  if (!middles) {
    labels = [];
    frame = frameFor(0, legend);
    warnings.push('There is no room for the values beside the lines. They are in the results.');
  }
  if (entries.length && legend === 'right' && frame.plot.width < CRAMPED) {
    return agreementLayout(result, { ...spec, legend: 'top' }, ctx, ['The legend is too wide to stand beside the plot, so it is above it.']);
  }
  if (inside) {
    const fixed = (legend.includes('top') ? spec.y.max : spec.y.min) !== null;
    if (fixed || key.width + sizes.body > frame.plot.width || key.height > frame.plot.height * 0.5) {
      return agreementLayout(result, { ...spec, legend: 'top' }, ctx, [`There is no room for the legend inside the plot${fixed ? ', whose vertical axis has a set end' : ''}, so it is above it.`]);
    }
  }
  if (frame.plot.height < CRAMPED || frame.plot.width < CRAMPED) {
    const low = frame.plot.height < CRAMPED && entries.length > 0 && legend !== 'none';
    const simpler = low ? { ...spec, legend: 'none' as const } : shorten(spec, titles, frame, ctx);
    if (simpler) return agreementLayout(result, simpler, ctx, [TOO_SMALL]);
  }
  const { plot, x, y } = frame;
  const { x: left } = plot;
  const edge = plot.x + plot.width;

  // ---------------------------------------------------------- bands and lines
  const back: SceneNode[] = [];
  const front: SceneNode[] = [];
  const along = (key: LineKey, side: keyof Estimate): Point[] => (curve
    ? curve.map((l) => [x.at(l.x), y.at(l[key][side])] as const)
    : [[left, y.at(result.limits![key][side])], [edge, y.at(result.limits![key][side])]]);
  const accept = result.acceptance;
  const green = acceptColor(style);
  if (accept) {
    const [top, bottom] = [Math.max(plot.y, y.at(accept.high)), Math.min(plot.y + plot.height, y.at(accept.low))];
    if (bottom > top) back.push(rect(left, top, plot.width, bottom - top, { fill: green, fillOpacity: 0.09, target: 'agreement.accept' }));
    for (const value of [accept.low, accept.high]) {
      if (y.contains(value)) back.push(line(left, y.at(value), edge, y.at(value), { stroke: green, strokeWidth: style.axisWidth * 1.1, dash: [6, 2, 1.4, 2], target: 'agreement.accept' }));
    }
  }
  if (spec.bands) {
    for (const key of KEYS) {
      if (levels.some((l) => Number.isNaN(l[key].low))) continue;
      back.push(path(band(along(key, 'high'), along(key, 'low')), { fill: style.ink, fillOpacity: 0.1, target: 'agreement.bands' }));
    }
  }
  if (spec.zero && y.contains(nothing)) back.push(line(left, y.at(nothing), edge, y.at(nothing), { stroke: GUIDE, strokeWidth: style.axisWidth, target: 'agreement.zero' }));
  for (const key of KEYS) {
    front.push(path(polyline(along(key, 'value')), {
      stroke: style.ink, strokeWidth: style.dataWidth * (key === 'bias' ? 0.95 : 0.8), dash: key === 'bias' ? undefined : [4, 2.6], target: 'agreement.limits'
    }));
  }
  if (spec.trend && !curve && result.trend) {
    const { intercept, slope } = result.trend.line;
    const all = result.points.map((p) => p.x);
    const [from, to] = [all.reduce((a, b) => Math.min(a, b)), all.reduce((a, b) => Math.max(a, b))];
    // Straight on the scale of the analysis, not always on that of the axes.
    const straight = Array.from({ length: 41 }, (_, i) => from + ((to - from) * i) / 40).filter(drawable)
      .map((v): Point => [x.at(v), y.at(ratio ? Math.exp(intercept + slope * Math.log(v)) : intercept + slope * v)]);
    front.push(path(polyline(straight), { stroke: seriesColor(style, 1), strokeWidth: style.dataWidth * 0.9, target: 'agreement.trend' }));
  }

  const nodes = [...back, ...pointNodes(result, spec, ctx, series, frame), ...front];

  // --------------------------------------------------------------- the words
  const over: SceneNode[] = [];
  labels.forEach((label, i) => {
    const middle = middles![i]!;
    const at = y.at(label.value);
    const height = label.lines.length * step;
    if (Math.abs(middle - at) > height * 0.35) {
      over.push(path(polyline([[edge + 1, at], [edge + gap * 0.45, at], [edge + gap * 0.85, middle]]), { stroke: GUIDE, strokeWidth: style.axisWidth * 0.8, target: label.target }));
    }
    label.lines.forEach((value, row) => over.push(text(edge + gap, middle - height / 2 + step * (row + 0.76), value, sizes.small, { target: label.target })));
  });
  const outside = result.points.filter((p) => !x.contains(p.x) || !y.contains(p.difference)).length;
  if (outside) warnings.push(`${outside} ${outside === 1 ? 'point lies' : 'points lie'} outside the axes.`);
  for (const domain of [x, y]) if (domain.problem) warnings.push(domain.problem);
  if (spec.x.scale === 'log' && result.points.some((p) => p.x <= 0)) warnings.push('Values of 0 or below cannot be shown on a logarithmic axis.');
  return { ...frame.finish(nodes, over), warnings };
}

/** The value that the vertical axis has to reach for a legend inside the plot to stand clear of points and lines. */
function clearOf(values: readonly number[], share: number, above: boolean, ratio: boolean): number {
  const placed = ratio ? values.map(Math.log) : values;
  const [low, high] = [placed.reduce((a, b) => Math.min(a, b)), placed.reduce((a, b) => Math.max(a, b))];
  const span = (high - low) / (1 - Math.min(0.5, share));
  const reach = above ? low + span : high - span;
  return ratio ? Math.exp(reach) : reach;
}

const TOO_SMALL = 'The figure is too small for its legend or its axis titles in full. Make it larger, or let the height adjust itself.';

/** Axis titles of one line each, or null when they already are. */
function shorten(spec: AgreementSpec, titles: { x: string; y: string }, frame: Frame, ctx: LayoutContext): AgreementSpec | null {
  const font = { family: ctx.style.font, size: ctx.sizes.body };
  const x = truncateText(spec.x.title.trim() || titles.x, font, Math.max(frame.plot.width, 60));
  const y = truncateText(spec.y.title.trim() || titles.y, font, Math.max(frame.plot.height, 60));
  return x === spec.x.title && y === spec.y.title ? null : { ...spec, x: { ...spec.x, title: x }, y: { ...spec.y, title: y } };
}

/** Ink per point: many points need to show how they pile up. */
const automaticOpacity = (n: number): number => Math.max(0.25, Math.min(0.85, 1.35 - 0.28 * Math.log10(n)));

function pointNodes(result: AgreementResult, spec: AgreementSpec, ctx: LayoutContext, series: readonly Series[], { x, y, plot }: Frame): SceneNode[] {
  const { style, sizes } = ctx;
  const n = result.points.length;
  const size = sizes.body * (n > 1000 ? 0.38 : n > 300 ? 0.45 : n > 120 ? 0.53 : 0.62) * Math.min(1, Math.max(0.7, plot.width / 260)) * spec.pointSize;
  const opacity = spec.opacity ?? automaticOpacity(n);
  const own = new Map(series.map((s) => [s.name, s]));
  return result.points.filter((p) => x.contains(p.x) && y.contains(p.difference)).map((p) => {
    const s = own.get(p.group);
    const color = s?.color ?? spec.color ?? seriesColor(style, 0);
    const look = spec.points === 'open' ? { fill: color, fillOpacity: 0, stroke: color, strokeWidth: Math.max(0.5, size * 0.14), opacity } : { fill: color, fillOpacity: opacity };
    return marker(s?.shape ?? 'circle', x.at(p.x), y.at(p.difference), size, { ...look, target: `row:${p.rowId}` });
  });
}

